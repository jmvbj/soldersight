// 运行时云端加载逻辑（纯逻辑，不依赖 Lens 运行时 API）
// 网络请求通过可注入的 Fetcher 接口完成；任何失败都返回 ok:false，不抛出。
// 注意：Lens 编译器不能收窄布尔判别联合，本文件内用 `=== true` 判断并显式断言。

import { BoardRepository, DataLoadError } from './repository';
import { Board } from './types';

/** 短码字符集（去除易混淆的 I、O、0、1） */
export const SHORT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** 短码长度 */
export const SHORT_CODE_LENGTH = 6;

/** 短码合法：长度为 6 且每个字符都在字符集内 */
export function isValidShortCode(code: string): boolean {
  if (typeof code !== 'string' || code.length !== SHORT_CODE_LENGTH) return false;
  for (let i = 0; i < code.length; i++) {
    if (SHORT_CODE_ALPHABET.indexOf(code.charAt(i)) < 0) return false;
  }
  return true;
}

/**
 * 规范化用户输入：去除全部空白、仅把 ASCII 小写转为大写。
 * 不使用 toUpperCase，避免 "ß" 之类字符展开后意外变成合法字符。
 */
export function normalizeShortCode(input: string): string {
  if (typeof input !== 'string') return '';
  return input.replace(/\s+/g, '').replace(/[a-z]/g, (c) => c.toUpperCase());
}

/** 云端配置（来自不入库的 remote_config.local.ts） */
export interface RemoteConfig {
  provider: 'supabase' | 'https';
  /** Supabase 项目地址，如 https://xxx.supabase.co */
  baseUrl: string;
  /** Supabase 匿名密钥（仅放本地配置，不得写入仓库） */
  anonKey: string;
  /** HTTPS 模板，含 {code} 占位符 */
  urlTemplate: string;
}

/** 网络请求接口，由视图层用 InternetModule 或 MockSource 实现 */
export interface Fetcher {
  get(
    url: string,
    headers: Record<string, string>,
    timeoutMs: number,
  ): Promise<{ status: number; body: string }>;
}

/** 限制常量 */
export const LIMITS = {
  /** 响应体最大字节数（UTF-8） */
  maxBytes: 2_000_000,
  /** 元件数上限 */
  maxComponents: 500,
  /** 焊盘总数上限 */
  maxPads: 4000,
  /** 请求超时毫秒，传给 Fetcher */
  timeoutMs: 8000,
};

/** 结果类型（与设计文档一致的判别联合） */
export type RemoteResult = { ok: true; board: Board } | { ok: false; reason: string };

function failResult(reason: string): RemoteResult {
  return { ok: false, reason };
}

function okResult(board: Board): RemoteResult {
  return { ok: true, board };
}

function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** 计算字符串的 UTF-8 字节数（不依赖 Buffer / TextEncoder） */
function utf8ByteLength(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) {
      n += 1;
    } else if (c < 0x800) {
      n += 2;
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 4;
        i++;
      } else {
        n += 3;
      }
    } else {
      n += 3;
    }
  }
  return n;
}

/**
 * 构造请求。短码非法或配置不完整时抛出 Error（loadRemoteBoard 会捕获）。
 * - supabase：GET {baseUrl}/rest/v1/boards?code=eq.{code}&select=board_json，带 apikey 与 Bearer 头
 * - https：把 urlTemplate 中的 {code} 替换为短码，不带密钥头
 */
export function buildRequest(
  cfg: RemoteConfig,
  code: string,
): { url: string; headers: Record<string, string> } {
  if (!isValidShortCode(code)) throw new Error('短码非法');
  if (cfg === null || cfg === undefined) throw new Error('未配置云端');

  if (cfg.provider === 'supabase') {
    const base = (cfg.baseUrl || '').trim().replace(/\/+$/, '');
    if (base === '' || !/^https:\/\//i.test(base)) {
      throw new Error('Supabase baseUrl 必须为 https 地址');
    }
    if (!cfg.anonKey) throw new Error('缺少 anonKey');
    return {
      url: `${base}/rest/v1/boards?code=eq.${code}&select=board_json`,
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${cfg.anonKey}`,
      },
    };
  }
  if (cfg.provider === 'https') {
    const tpl = cfg.urlTemplate || '';
    if (tpl.indexOf('{code}') < 0) throw new Error('urlTemplate 缺少 {code} 占位符');
    const url = tpl.split('{code}').join(code);
    if (!/^https:\/\//i.test(url)) throw new Error('urlTemplate 必须为 https 地址');
    return { url, headers: {} };
  }
  throw new Error('未知的 provider');
}

/** 校验已解析对象：数量限制 + Board_Repository 规则 */
function validateBoardObject(data: unknown): RemoteResult {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return failResult('板子数据根节点不是对象');
  }
  const comps = (data as Record<string, unknown>).components;
  if (Array.isArray(comps)) {
    if (comps.length > LIMITS.maxComponents) {
      return failResult(`元件数 ${comps.length} 超过上限 ${LIMITS.maxComponents}`);
    }
    let pads = 0;
    for (const c of comps) {
      if (typeof c === 'object' && c !== null) {
        const p = (c as Record<string, unknown>).pads;
        if (Array.isArray(p)) pads += p.length;
      }
    }
    if (pads > LIMITS.maxPads) {
      return failResult(`焊盘总数 ${pads} 超过上限 ${LIMITS.maxPads}`);
    }
  }
  try {
    const repo = BoardRepository.fromObject('remote', data, { logger: () => undefined });
    return okResult(repo.board);
  } catch (e) {
    if (e instanceof DataLoadError) return failResult(e.reason);
    return failResult(errMessage(e));
  }
}

/** 校验响应体文本（Board_Data 的 JSON）：大小、JSON、元件/焊盘数量、Repository 规则 */
export function validateRemoteBoard(bodyText: string): RemoteResult {
  try {
    if (typeof bodyText !== 'string') return failResult('响应不是文本');
    if (utf8ByteLength(bodyText) > LIMITS.maxBytes) {
      return failResult(`响应超过 ${LIMITS.maxBytes} 字节`);
    }
    let data: unknown;
    try {
      data = JSON.parse(bodyText);
    } catch (e) {
      return failResult(`JSON 解析失败: ${errMessage(e)}`);
    }
    return validateBoardObject(data);
  } catch (e) {
    return failResult(errMessage(e));
  }
}

/** 从 Supabase 响应（数组）中取第一项的 board_json 并校验 */
function validateSupabaseBody(bodyText: string): RemoteResult {
  if (utf8ByteLength(bodyText) > LIMITS.maxBytes) {
    return failResult(`响应超过 ${LIMITS.maxBytes} 字节`);
  }
  let data: unknown;
  try {
    data = JSON.parse(bodyText);
  } catch (e) {
    return failResult(`JSON 解析失败: ${errMessage(e)}`);
  }
  if (!Array.isArray(data) || data.length === 0) return failResult('未找到该短码');
  const first: unknown = data[0];
  if (typeof first !== 'object' || first === null) return failResult('响应行格式非法');
  let bj: unknown = (first as Record<string, unknown>).board_json;
  // board_json 可能被服务端以字符串形式返回
  if (typeof bj === 'string') {
    try {
      bj = JSON.parse(bj);
    } catch (e) {
      return failResult(`board_json 解析失败: ${errMessage(e)}`);
    }
  }
  return validateBoardObject(bj);
}

/**
 * 按短码加载云端板子。任何失败都返回 ok:false，不抛出。
 * 短码须已规范化（调用方先用 normalizeShortCode）；短码非法时不会调用 Fetcher。
 * @param log 可选日志回调，记录失败原因（不包含密钥）
 */
export async function loadRemoteBoard(
  cfg: RemoteConfig | null,
  code: string,
  f: Fetcher,
  log?: (message: string) => void,
): Promise<RemoteResult> {
  const finish = (r: RemoteResult): RemoteResult => {
    if (r.ok === true) return r;
    const reason = (r as { ok: false; reason: string }).reason;
    try {
      if (log) log(`[云端加载失败] ${reason}`);
    } catch (_e) {
      // 日志回调自身出错不应影响返回结果
    }
    return r;
  };

  try {
    if (!isValidShortCode(code)) return finish(failResult('短码非法'));
    if (cfg === null || cfg === undefined) return finish(failResult('未配置云端'));

    let req: { url: string; headers: Record<string, string> };
    try {
      req = buildRequest(cfg, code);
    } catch (e) {
      return finish(failResult(`请求构造失败: ${errMessage(e)}`));
    }

    let resp: { status: number; body: string };
    try {
      resp = await f.get(req.url, req.headers, LIMITS.timeoutMs);
    } catch (e) {
      return finish(failResult(`网络错误: ${errMessage(e)}`));
    }
    if (resp === null || typeof resp !== 'object') return finish(failResult('响应为空'));
    if (resp.status !== 200) return finish(failResult(`HTTP 状态 ${String(resp.status)}`));
    if (typeof resp.body !== 'string') return finish(failResult('响应不是文本'));

    const r = cfg.provider === 'supabase' ? validateSupabaseBody(resp.body) : validateRemoteBoard(resp.body);
    return finish(r);
  } catch (e) {
    return finish(failResult(`未预期错误: ${errMessage(e)}`));
  }
}
