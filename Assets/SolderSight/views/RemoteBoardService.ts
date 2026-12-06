// RemoteBoardService：运行时云端加载板子（任务 22.1，需求 19.1~19.8、20.3~20.5）
//
// 职责：
//   - 用 InternetModule 实现 logic/remoteLoader.ts 的 Fetcher，并在本层实现 8 秒超时（remoteLoader 没有计时器）。
//   - 读取 Remote_Config：优先 require('../config/remote_config.local')，失败（缺失、字段不全）则回退到始终提交的
//     remote_config.example（字段全空 = 未配置）。未配置时 isConfigured() 为 false。
//   - 预览器网络不可用时改用 MockSource（预设短码 DEMK23 → demo-small），并通过 isDemoSourceActive() 提供 "Demo source" 标记。
//   - 短码规范化与校验；非法短码提示 "Invalid code" 且不发请求；失败提示 "Could not load board, using current board"，
//     保留当前板子，不抛出。
//   - 记住最近一次成功加载的短码（持久化键 soldersight.remote.last），并缓存本次会话内加载的云端板子供板子选择器切换。
//   - 加载成功后调用 ActiveBoard.setActiveBoard(board)，各视图据此重建叠加层、重置对齐并按新 Board_Id 恢复进度。
//
// 云端入口可见性（isCloudEntryVisible）：已配置 Remote_Config，或运行在预览器（用 Mock_Source 演示）时为 true；
// 真机未配置时为 false（需求 19.8）。
//
// 对外接口：
//   isConfigured() / isCloudEntryVisible() / isEditorPreview()
//   loadByCode(raw): Promise<boolean>   规范化 → 校验 → 加载；返回是否切换成功，永不 reject
//   reloadLast(): Promise<boolean>      一键重载最近一次成功的短码
//   getLastCode(): string | null
//   getRecent(): RecentBoard | null     本次会话内最近加载的云端板子
//   activateRecent(): boolean           切回该云端板子（不再请求网络）
//   isDemoSourceActive(): boolean       当前板子来自 Mock_Source
//   getStatus(): string                 最近一条提示
//   isLoading(): boolean
//   onStatus: PublicApi<string>         一行提示变化
//   onLoaded: PublicApi<RemoteLoadInfo> 加载并切换成功
//
// 生命周期：onAwake 只绑定事件；配置与存储在首次使用时才读取。所有 catch 均输出日志。
// 不写入任何密钥：配置只从本机不入库的 remote_config.local.ts 读取，日志不输出密钥。

import Event, { PublicApi } from 'InteractionKit.lspkg/Utils/Event';
import { Board } from '../logic/types';
import { KeyValueStore } from '../logic/progressStore';
import {
  Fetcher,
  LIMITS,
  RemoteConfig,
  RemoteResult,
  isValidShortCode,
  loadRemoteBoard,
  normalizeShortCode,
} from '../logic/remoteLoader';
import { createPersistentStore } from './PersistentStore';
import { getActiveBoard, setActiveBoard } from './ActiveBoard';
import { MockSource, MOCK_CONFIG } from './MockSource';

const TAG = '[RemoteBoardService]';

/** 最近成功短码的持久化键 */
export const LAST_CODE_KEY = 'soldersight.remote.last';

/** 界面提示文案（需求 19.4、19.5） */
export const MSG_INVALID = 'Invalid code';
export const MSG_FAILED = 'Could not load board, using current board';

/** 加载成功事件的内容 */
export interface RemoteLoadInfo {
  code: string;
  boardId: string;
  /** 是否来自 Mock_Source */
  mock: boolean;
}

/** 本次会话内最近加载的云端板子 */
export interface RecentBoard {
  code: string;
  board: Board;
  mock: boolean;
}

/** 把任意对象转成可用的 RemoteConfig；字段缺失或 provider 为空视为未配置，返回 null */
export function toUsableConfig(raw: unknown): RemoteConfig | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const provider = r.provider;
  const baseUrl = typeof r.baseUrl === 'string' ? r.baseUrl.trim() : '';
  const anonKey = typeof r.anonKey === 'string' ? r.anonKey.trim() : '';
  const urlTemplate = typeof r.urlTemplate === 'string' ? r.urlTemplate.trim() : '';
  if (provider === 'supabase') {
    if (baseUrl === '' || anonKey === '') return null;
    return { provider: 'supabase', baseUrl, anonKey, urlTemplate };
  }
  if (provider === 'https') {
    if (urlTemplate === '' || urlTemplate.indexOf('{code}') < 0) return null;
    return { provider: 'https', baseUrl, anonKey, urlTemplate };
  }
  return null;
}

@component
export class RemoteBoardService extends BaseScriptComponent {
  @input
  @hint('预览器中 Mock_Source 的模拟延迟（毫秒），用于在录屏中看到加载过程；0 表示不延迟')
  mockDelayMs: number = 600;

  private readonly statusEvent: Event<string> = new Event<string>();
  readonly onStatus: PublicApi<string> = this.statusEvent.publicApi();
  private readonly loadedEvent: Event<RemoteLoadInfo> = new Event<RemoteLoadInfo>();
  readonly onLoaded: PublicApi<RemoteLoadInfo> = this.loadedEvent.publicApi();

  private config: RemoteConfig | null = null;
  private configLoaded: boolean = false;
  private store: KeyValueStore | null = null;
  private storeReady: boolean = false;
  private recent: RecentBoard | null = null;
  private status: string = '';
  private loading: boolean = false;
  /** 最近一次真实网络请求是否因网络错误 / 超时而失败（非 200 不算） */
  private networkFailed: boolean = false;
  private net: InternetModule | null = null;

  onAwake(): void {
    // onAwake 只绑定事件；配置与存储首次使用时再读取
    this.createEvent('OnStartEvent').bind(() => {
      this.ensureConfig();
      print(
        TAG + ' 就绪：云端' + (this.config !== null ? '已配置（' + this.config.provider + '）' : '未配置') +
          '，预览器=' + this.isEditorPreview() + '，入口' + (this.isCloudEntryVisible() ? '显示' : '隐藏'),
      );
    });
  }

  // ---------- 公开接口 ----------

  /** 是否已配置 Remote_Config（本机 remote_config.local.ts 提供了可用的 provider 与字段） */
  isConfigured(): boolean {
    this.ensureConfig();
    return this.config !== null;
  }

  /** 是否运行在 Lens Studio 预览器 */
  isEditorPreview(): boolean {
    try {
      return global.deviceInfoSystem.isEditor() === true;
    } catch (e) {
      print(TAG + ' 警告：读取 isEditor 失败，按真机处理：' + String(e));
      return false;
    }
  }

  /** 云端入口是否应显示：已配置，或在预览器中（用 Mock_Source 演示）；真机未配置时隐藏 */
  isCloudEntryVisible(): boolean {
    return this.isConfigured() || this.isEditorPreview();
  }

  isLoading(): boolean {
    return this.loading;
  }

  getStatus(): string {
    return this.status;
  }

  getRecent(): RecentBoard | null {
    return this.recent;
  }

  /** 当前板子是否来自 Mock_Source（界面据此显示 "Demo source"） */
  isDemoSourceActive(): boolean {
    return this.recent !== null && this.recent.mock === true && getActiveBoard() === this.recent.board;
  }

  /** 最近一次成功加载的短码；没有或记录非法返回 null */
  getLastCode(): string | null {
    const s = this.getStore();
    if (s === null) return null;
    try {
      const v = s.getString(LAST_CODE_KEY);
      return v !== null && isValidShortCode(v) ? v : null;
    } catch (e) {
      print(TAG + ' 错误：读取最近短码失败：' + String(e));
      return null;
    }
  }

  /** 切回本次会话内加载过的云端板子（不请求网络） */
  activateRecent(): boolean {
    if (this.recent === null) return false;
    if (getActiveBoard() === this.recent.board) return true;
    setActiveBoard(this.recent.board);
    this.say(this.recent.mock ? 'Demo source' : 'Board ' + this.recent.code);
    return true;
  }

  /** 一键重载最近一次成功的短码 */
  async reloadLast(): Promise<boolean> {
    const code = this.getLastCode();
    if (code === null) return false;
    return this.loadByCode(code);
  }

  /**
   * 规范化并校验短码后加载。成功时切换当前板子并记住短码，返回 true；
   * 非法短码提示 "Invalid code"（不发请求）；其余失败提示 "Could not load board, using current board"，保留当前板子。永不 reject。
   */
  async loadByCode(raw: string): Promise<boolean> {
    if (this.loading) return false;
    const code = normalizeShortCode(raw);
    if (!isValidShortCode(code)) {
      this.say(MSG_INVALID);
      return false;
    }
    this.loading = true;
    this.say('Loading ' + code + '...');
    try {
      const out = await this.fetchBoard(code);
      const r = out.result;
      if (r.ok !== true) {
        this.say(MSG_FAILED);
        return false;
      }
      const board = (r as { ok: true; board: Board }).board;
      this.recent = { code, board, mock: out.mock };
      this.rememberCode(code);
      setActiveBoard(board);
      this.say(out.mock ? 'Demo source' : 'Loaded ' + code);
      const info: RemoteLoadInfo = {
        code,
        boardId: typeof board.board_id === 'string' ? board.board_id : '',
        mock: out.mock,
      };
      try {
        this.loadedEvent.invoke(info);
      } catch (e) {
        print(TAG + ' 错误：onLoaded 订阅者抛出异常：' + String(e));
      }
      return true;
    } catch (e) {
      print(TAG + ' 错误：加载板子出现未预期异常，保留当前板子：' + String(e));
      this.say(MSG_FAILED);
      return false;
    } finally {
      this.loading = false;
    }
  }

  // ---------- 内部：加载流程 ----------

  /**
   * 选择数据源并加载：
   *  - 已配置且联网：真实网络；仅当预览器中因网络错误 / 超时失败时才改用 Mock_Source。
   *  - 已配置但离线：预览器用 Mock_Source，真机直接失败。
   *  - 未配置：预览器用 Mock_Source，真机直接失败（入口本应隐藏）。
   */
  private async fetchBoard(code: string): Promise<{ result: RemoteResult; mock: boolean }> {
    const editor = this.isEditorPreview();
    const log = (m: string): void => print(TAG + ' ' + m);
    this.ensureConfig();
    const cfg = this.config;

    if (cfg !== null) {
      if (this.isOnline() || !editor) {
        this.networkFailed = false;
        const r = await loadRemoteBoard(cfg, code, this.makeNetFetcher(), log);
        if (r.ok === true || !(editor && this.networkFailed)) return { result: r, mock: false };
        log('预览器网络不可用，改用 Mock_Source');
      }
    } else if (!editor) {
      log('未配置云端且不在预览器，不加载');
      return { result: { ok: false, reason: '未配置云端' }, mock: false };
    }

    const mock = new MockSource(
      this.mockDelayMs > 0 ? (ms: number) => this.delay(Math.min(ms, this.mockDelayMs)) : undefined,
    );
    const rm = await loadRemoteBoard(MOCK_CONFIG, code, mock, log);
    return { result: rm, mock: true };
  }

  private isOnline(): boolean {
    try {
      return global.deviceInfoSystem.isInternetAvailable() === true;
    } catch (e) {
      print(TAG + ' 警告：读取网络状态失败，按离线处理：' + String(e));
      return false;
    }
  }

  /** 用 InternetModule 实现 Fetcher；整个请求（含读取响应体）受 timeoutMs 限制 */
  private makeNetFetcher(): Fetcher {
    return {
      get: async (url: string, headers: Record<string, string>, timeoutMs: number): Promise<{ status: number; body: string }> => {
        try {
          const net = this.getNet();
          const limit = isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : LIMITS.timeoutMs;
          return await this.withTimeout(
            (async () => {
              const resp = await net.fetch(url, { method: 'GET', headers });
              const body = await resp.text();
              return { status: resp.status, body };
            })(),
            limit,
          );
        } catch (e) {
          this.networkFailed = true;
          throw e;
        }
      },
    };
  }

  private getNet(): InternetModule {
    if (this.net === null) {
      this.net = require('LensStudio:InternetModule') as InternetModule;
    }
    return this.net;
  }

  /** 给 Promise 加超时；超时后拒绝，原 Promise 的后续结果被忽略 */
  private withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const ev = this.createEvent('DelayedCallbackEvent');
      ev.bind(() => {
        if (settled) return;
        settled = true;
        reject(new Error('请求超时 ' + ms + ' ms'));
      });
      ev.reset(ms / 1000);
      p.then(
        (v) => {
          if (settled) return;
          settled = true;
          ev.enabled = false;
          resolve(v);
        },
        (e) => {
          if (settled) return;
          settled = true;
          ev.enabled = false;
          reject(e);
        },
      );
    });
  }

  private delay(ms: number): Promise<void> {
    return new Promise<void>((resolve) => {
      const ev = this.createEvent('DelayedCallbackEvent');
      ev.bind(() => resolve());
      ev.reset(ms / 1000);
    });
  }

  // ---------- 内部：配置、存储、提示 ----------

  /**
   * 读取 Remote_Config：先 try { require(local) }，失败或不可用再用始终提交的 example（全空 = 未配置）。
   * require 缺失模块是否可被 catch 的验证结果见任务 22.1 报告。
   */
  private ensureConfig(): void {
    if (this.configLoaded) return;
    this.configLoaded = true;
    // 实测（Lens Studio 预览器）：文件名含多个点的 TS 资源，require / import 都必须带 .ts 扩展名，
    // 否则 "Cannot find module"（TS 的 import 语法不能带 .ts，所以这里用 require）。
    // 模块缺失时 require 抛出可被 catch 的 Error；构建日志另有一行 "Failed to resolve dependency"，不致命。
    let cfg: RemoteConfig | null = null;
    try {
      const mod = require('../config/remote_config.local.ts') as { remoteConfig?: unknown };
      cfg = toUsableConfig(mod.remoteConfig);
    } catch (e) {
      print(TAG + ' 提示：未找到 remote_config.local，改读 example：' + String(e));
    }
    if (cfg === null) {
      try {
        const ex = require('../config/remote_config.example.ts') as { remoteConfig?: unknown };
        cfg = toUsableConfig(ex.remoteConfig);
      } catch (e) {
        print(TAG + ' 提示：未找到 remote_config.example，按未配置处理：' + String(e));
      }
    }
    this.config = cfg;
  }

  private getStore(): KeyValueStore | null {
    if (!this.storeReady) {
      this.storeReady = true;
      this.store = createPersistentStore('RemoteBoardService');
    }
    return this.store;
  }

  private rememberCode(code: string): void {
    const s = this.getStore();
    if (s === null) return;
    try {
      s.putString(LAST_CODE_KEY, code);
    } catch (e) {
      print(TAG + ' 错误：保存最近短码失败，本次会话继续：' + String(e));
    }
  }

  private say(msg: string): void {
    this.status = msg;
    print(TAG + ' 提示：' + msg);
    try {
      this.statusEvent.invoke(msg);
    } catch (e) {
      print(TAG + ' 错误：onStatus 订阅者抛出异常：' + String(e));
    }
  }
}
