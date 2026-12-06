// AnchorService：对齐结果的保存与恢复（v2 需求 9.1~9.6）
//
// API 依据：
//   - demo/agent/skills/specs-spatial-anchors/SKILL.md「Core flow」「Rules」：
//       require('LensStudio:AnchorModule') as AnchorModule；new AnchorModule.AnchorSessionOptions()；
//       await anchorModule.openSession(options)；session.createWorldAnchor(mat4)、saveAnchor、resolveAnchor(id)、deleteAnchor；
//       AnchorComponent.anchor 赋值即开始跟踪，onStateChanged 报告状态；
//       规则 1：只隐藏内容子节点，不要禁用带 AnchorComponent 的节点；规则 3：锚点不可移动，需新建再删旧；
//       规则 4：创建过程中忽略重复请求；Preview 没有锚点服务，只能真机验证。
//   - Support/StudioLib.d.ts：AnchorModule.openSession 行 21140；AnchorComponent 行 21072（anchor 行 21091、state 行 21098、
//       onStateChanged 行 21105）；AnchorTrackingState 行 38209；Anchor.id 行 38284；
//       AnchorSessionOptions.area 行 38313 起；AnchorSession.createWorldAnchor 行 38382、resolveAnchor 行 38389、
//       saveAnchor 行 38396、deleteAnchor 行 38403；GeneralDataStore.getString/putString/remove 行 19402/19502/19602；
//       global.persistentStorageSystem 行 40157；mat4.fromColumns 行 1130、multiplyPoint 行 1269、multiplyDirection 行 1273。
//
// 行为：
//   - 模式（preview / device）与 InputService 同一判别：global.deviceInfoSystem.isEditor() + inputModeOverride。
//   - preview：不调用 AnchorModule；位姿存入持久化存储（无 anchorId），restore() 直接读出并触发 onRestored。
//   - device：对齐成功后 saveAlignment() 创建并保存世界锚点（位姿 = 板面位姿），记录写入存储；
//       restore() 按 Board_Id 取记录、resolveAnchor、等待 Tracking，成功后用锚点节点当前世界位姿作为恢复位姿；
//       超过 restoreTimeoutS（默认 5 秒）仍未 Tracking 则放弃并触发 onRestoreFailed。
//   - AnchorModule 不可用或任何调用抛错：记日志并退化为每次启动重新对齐（不写记录、不恢复），不向界面抛错。
//   - 重新对齐：clear() 删除锚点与存储记录。
//
// 对外接口（AlignmentController / MainController 使用）：
//   onRestored: PublicApi<AlignmentPose>       恢复成功（preview：存储位姿；device：锚点跟踪后的世界位姿）
//   onRestoreFailed: PublicApi<string>         放弃恢复（含无记录、超时、不可用），参数为原因；控制器应回到"等待 1 号角"
//   onTrackingChanged: PublicApi<boolean>      锚点 Tracking 状态变化（true=正在跟踪）；只用于显示/隐藏内容，不要禁用锚点节点
//   restore(boardId: string): void             启动时调用；订阅事件后再调用（preview 分支同步触发事件）
//   saveAlignment(boardId: string, pose: AlignmentPose): Promise<void>   对齐成功后调用；永不 reject
//   clear(boardId: string): Promise<void>      重新对齐时调用；永不 reject
//   getMode(): 'preview' | 'device'
//
// 生命周期：onAwake 只绑定事件；模式解析与存储适配在首次使用时（或 OnStartEvent）完成。

import Event, { PublicApi } from 'InteractionKit.lspkg/Utils/Event';
import { AlignmentPose } from '../logic/alignment';
import { InputMode, resolveInputMode } from '../logic/inputMode';
import { AlignmentRecord, KeyValueStore, clearAlignment, loadAlignment, saveAlignment } from '../logic/progressStore';
import { detectIsEditor, parseModeOverride } from './input/InputService';

const TAG = 'AnchorService';
/** 默认恢复超时（秒），需求 9.3 */
const DEFAULT_RESTORE_TIMEOUT_S = 5;

function logMsg(msg: string): void {
  print('[' + TAG + '] ' + msg);
}

/** 持久化存储适配：GeneralDataStore.getString 无值时返回空串，这里映射为 null */
function createStore(): KeyValueStore | null {
  try {
    const sys = global.persistentStorageSystem;
    if (sys === undefined || sys === null || sys.store === undefined || sys.store === null) {
      logMsg('警告：global.persistentStorageSystem.store 不可用，对齐记录不会被保存');
      return null;
    }
    const s = sys.store;
    return {
      getString(key: string): string | null {
        const v = s.getString(key);
        return typeof v === 'string' && v.length > 0 ? v : null;
      },
      putString(key: string, value: string): void {
        s.putString(key, value);
      },
      remove(key: string): void {
        s.remove(key);
      },
    };
  } catch (e) {
    logMsg('警告：读取持久化存储失败，对齐记录不会被保存：' + String(e));
    return null;
  }
}

/** 板面位姿 → 世界矩阵（列为 x=xAxis、y=normal、z=zAxis，平移为板中心） */
export function poseToMat4(pose: AlignmentPose): mat4 {
  return mat4.fromColumns(
    new vec4(pose.xAxis.x, pose.xAxis.y, pose.xAxis.z, 0),
    new vec4(pose.normal.x, pose.normal.y, pose.normal.z, 0),
    new vec4(pose.zAxis.x, pose.zAxis.y, pose.zAxis.z, 0),
    new vec4(pose.center.x, pose.center.y, pose.center.z, 1),
  );
}

/** 世界矩阵 → 板面位姿（ratio 沿用保存值）；矩阵轴会被归一化 */
export function mat4ToPose(m: mat4, ratio: number): AlignmentPose {
  const c = m.multiplyPoint(new vec3(0, 0, 0));
  const x = m.multiplyDirection(new vec3(1, 0, 0)).normalize();
  const y = m.multiplyDirection(new vec3(0, 1, 0)).normalize();
  const z = m.multiplyDirection(new vec3(0, 0, 1)).normalize();
  return {
    center: { x: c.x, y: c.y, z: c.z },
    xAxis: { x: x.x, y: x.y, z: x.z },
    normal: { x: y.x, y: y.y, z: y.z },
    zAxis: { x: z.x, y: z.y, z: z.z },
    ratio,
  };
}

@component
export class AnchorService extends BaseScriptComponent {
  @input
  @hint('模式覆盖：auto（按 isEditor 判别）/ preview / device；与 InputService 保持一致')
  inputModeOverride: string = 'auto';

  @input
  @hint('锚点区域名；留空表示不使用区域（该 Lens 的全部锚点）')
  area: string = 'soldersight';

  @input
  @hint('锚点恢复超时（秒），超过则放弃恢复，需求 9.3 为 5 秒')
  restoreTimeoutS: number = DEFAULT_RESTORE_TIMEOUT_S;

  private readonly restoredEvent: Event<AlignmentPose> = new Event<AlignmentPose>();
  readonly onRestored: PublicApi<AlignmentPose> = this.restoredEvent.publicApi();
  private readonly restoreFailedEvent: Event<string> = new Event<string>();
  readonly onRestoreFailed: PublicApi<string> = this.restoreFailedEvent.publicApi();
  private readonly trackingEvent: Event<boolean> = new Event<boolean>();
  readonly onTrackingChanged: PublicApi<boolean> = this.trackingEvent.publicApi();

  private initialized: boolean = false;
  private mode: InputMode = 'device';
  private store: KeyValueStore | null = null;

  // device 分支状态
  private anchorModule: AnchorModule | null = null;
  private moduleFailed: boolean = false;
  private sessionPromise: Promise<AnchorModule.AnchorSession> | null = null;
  private anchorRoot: SceneObject | null = null;
  private tracker: AnchorComponent | null = null;
  private currentAnchor: AnchorModule.Anchor | null = null;
  /** 串行化 save / clear，避免重叠创建（技能规则 4） */
  private chain: Promise<void> = Promise.resolve();
  /** 递增序号：新的 save / clear 使更早排队的 save 过期 */
  private opSeq: number = 0;
  /** 恢复令牌：每次 restore / 完成 / 取消都会递增，过期回调直接忽略 */
  private restoreToken: number = 0;
  private restoring: { boardId: string; record: AlignmentRecord } | null = null;
  private restoreTimer: DelayedCallbackEvent | null = null;

  onAwake(): void {
    this.createEvent('OnStartEvent').bind(() => this.ensureInit());
  }

  // ---------- 公开接口 ----------

  getMode(): InputMode {
    this.ensureInit();
    return this.mode;
  }

  /** 启动时按 Board_Id 恢复；结果通过 onRestored / onRestoreFailed 通知（每次调用恰好触发其一） */
  restore(boardId: string): void {
    this.ensureInit();
    this.cancelRestore();
    try {
      if (typeof boardId !== 'string' || boardId.length === 0) {
        this.restoreFailedEvent.invoke('invalid_board_id');
        return;
      }
      if (this.store === null) {
        this.restoreFailedEvent.invoke('no_storage');
        return;
      }
      const rec = loadAlignment(this.store, boardId);
      if (rec === null) {
        logMsg('无与 ' + boardId + ' 对应的对齐记录，等待 1 号角');
        this.restoreFailedEvent.invoke('no_record');
        return;
      }
      if (this.mode === 'preview') {
        // 需求 9.5：preview 不调用 AnchorModule，直接用存储的位姿
        logMsg('preview：直接恢复存储的位姿（不调用 AnchorModule）');
        this.restoredEvent.invoke(rec.pose);
        return;
      }
      if (typeof rec.anchorId !== 'string' || rec.anchorId.length === 0) {
        logMsg('记录中没有锚点标识，放弃恢复');
        this.restoreFailedEvent.invoke('no_anchor_id');
        return;
      }
      this.beginDeviceRestore(boardId, rec, rec.anchorId);
    } catch (e) {
      logMsg('错误：restore 失败，退化为重新对齐：' + String(e));
      this.safeEmitFailed('error');
    }
  }

  /** 对齐成功后保存；preview 只存位姿，device 创建并保存锚点。永不 reject */
  saveAlignment(boardId: string, pose: AlignmentPose): Promise<void> {
    this.ensureInit();
    // 保存新对齐时，进行中的恢复作废
    this.cancelRestore();
    const seq = ++this.opSeq;
    return this.enqueue(async () => {
      if (seq !== this.opSeq) {
        logMsg('保存请求已被更新的请求取代，忽略');
        return;
      }
      await this.doSave(boardId, pose);
    });
  }

  /** 重新对齐：删除锚点与存储记录。永不 reject */
  clear(boardId: string): Promise<void> {
    this.ensureInit();
    this.cancelRestore();
    this.opSeq++;
    return this.enqueue(async () => {
      await this.doClear(boardId);
    });
  }

  // ---------- 内部：初始化与队列 ----------

  private ensureInit(): void {
    if (this.initialized) return;
    this.initialized = true;
    const override = parseModeOverride(this.inputModeOverride);
    this.mode = resolveInputMode(detectIsEditor(), override);
    this.store = createStore();
    logMsg('模式：' + this.mode);
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const next = this.chain.then(task).catch((e) => {
      logMsg('错误：锚点任务失败（已降级，不影响界面）：' + String(e));
    });
    this.chain = next;
    return next;
  }

  private safeEmitFailed(reason: string): void {
    try {
      this.restoreFailedEvent.invoke(reason);
    } catch (e) {
      logMsg('错误：onRestoreFailed 订阅者抛出异常：' + String(e));
    }
  }

  // ---------- 内部：AnchorModule ----------

  /** 取 AnchorModule；不可用时记日志并返回 null（只记一次） */
  private getModule(): AnchorModule | null {
    if (this.anchorModule !== null) return this.anchorModule;
    if (this.moduleFailed) return null;
    try {
      const m = require('LensStudio:AnchorModule') as AnchorModule;
      if (m === undefined || m === null) {
        throw new Error('AnchorModule 为空');
      }
      this.anchorModule = m;
      return m;
    } catch (e) {
      this.moduleFailed = true;
      logMsg('警告：AnchorModule 不可用，退化为每次启动重新对齐：' + String(e));
      return null;
    }
  }

  /** 打开（并缓存）会话；打开失败时清缓存并抛出，由调用方降级 */
  private getSession(): Promise<AnchorModule.AnchorSession> {
    if (this.sessionPromise !== null) return this.sessionPromise;
    const m = this.getModule();
    if (m === null) {
      return Promise.reject(new Error('AnchorModule 不可用'));
    }
    const options = new AnchorModule.AnchorSessionOptions();
    if (typeof this.area === 'string' && this.area.length > 0) {
      options.area = this.area;
    }
    const p = m.openSession(options);
    this.sessionPromise = p;
    p.catch(() => {
      // 失败后允许下次重试，并记为不可用以避免反复报错
      if (this.sessionPromise === p) this.sessionPromise = null;
    });
    return p;
  }

  /** 创建锚点承载节点与 AnchorComponent（只创建一次）；内容应挂在子节点上，不得禁用本节点 */
  private ensureTracker(): AnchorComponent {
    if (this.tracker !== null) return this.tracker;
    const obj = global.scene.createSceneObject('SolderSightAnchor');
    const tracker = obj.createComponent('Component.AnchorComponent') as AnchorComponent;
    tracker.onStateChanged.add((state: AnchorModule.AnchorTrackingState) => this.onTrackerState(state));
    this.anchorRoot = obj;
    this.tracker = tracker;
    return tracker;
  }

  private onTrackerState(state: AnchorModule.AnchorTrackingState): void {
    const tracking = state === AnchorModule.AnchorTrackingState.Tracking;
    try {
      this.trackingEvent.invoke(tracking);
    } catch (e) {
      logMsg('错误：onTrackingChanged 订阅者抛出异常：' + String(e));
    }
    if (tracking) this.tryFinishRestore();
  }

  // ---------- 内部：保存 ----------

  private async doSave(boardId: string, pose: AlignmentPose): Promise<void> {
    if (this.store === null) {
      logMsg('警告：无持久化存储，跳过保存');
      return;
    }
    const store = this.store;
    if (this.mode === 'preview') {
      try {
        saveAlignment(store, { boardId, pose, savedAt: Date.now() });
        logMsg('preview：已保存位姿到持久化存储');
      } catch (e) {
        logMsg('错误：保存位姿失败，本次会话继续：' + String(e));
      }
      return;
    }

    // device：先记住旧锚点，新锚点保存成功后再删除（技能规则 3）
    const oldRec = loadAlignment(store, boardId);
    const oldAnchor = this.currentAnchor;
    const oldId = oldAnchor !== null ? oldAnchor.id : oldRec !== null && typeof oldRec.anchorId === 'string' ? oldRec.anchorId : null;

    let created: AnchorModule.WorldAnchor | null = null;
    let session: AnchorModule.AnchorSession | null = null;
    try {
      session = await this.getSession();
      logMsg('正在创建并保存锚点；请缓慢环顾四周以便建图');
      created = await session.createWorldAnchor(poseToMat4(pose));
      const tracker = this.ensureTracker();
      tracker.anchor = created;
      await session.saveAnchor(created);
      this.currentAnchor = created;
      saveAlignment(store, { boardId, pose, anchorId: created.id, savedAt: Date.now() });
      logMsg('锚点已保存，id=' + created.id);
    } catch (e) {
      logMsg('错误：创建或保存锚点失败，退化为每次启动重新对齐：' + String(e));
      try {
        if (created !== null && session !== null) await session.deleteAnchor(created);
      } catch (e2) {
        logMsg('警告：清理未保存成功的锚点失败：' + String(e2));
      }
      if (this.tracker !== null && this.currentAnchor === null) this.tracker.anchor = null;
      // 旧记录已不对应当前对齐，删除以免下次恢复到错误位置
      try {
        clearAlignment(store, boardId);
      } catch (e3) {
        logMsg('警告：清理旧对齐记录失败：' + String(e3));
      }
      await this.deleteById(oldAnchor, oldId);
      return;
    }
    if (oldId !== null && oldId !== created.id) {
      await this.deleteById(oldAnchor, oldId);
    }
  }

  // ---------- 内部：删除 ----------

  private async doClear(boardId: string): Promise<void> {
    const store = this.store;
    const rec = store !== null ? loadAlignment(store, boardId) : null;
    const anchor = this.currentAnchor;
    const id = anchor !== null ? anchor.id : rec !== null && typeof rec.anchorId === 'string' ? rec.anchorId : null;
    if (this.tracker !== null) this.tracker.anchor = null;
    this.currentAnchor = null;
    if (store !== null) {
      try {
        clearAlignment(store, boardId);
      } catch (e) {
        logMsg('错误：删除对齐记录失败：' + String(e));
      }
    }
    if (this.mode === 'device') {
      await this.deleteById(anchor, id);
    }
    logMsg('已清除对齐记录与锚点');
  }

  /** 尽力删除锚点：有对象直接删，只有 id 时先 resolve；任何失败只记日志 */
  private async deleteById(anchor: AnchorModule.Anchor | null, id: string | null): Promise<void> {
    if (anchor === null && id === null) return;
    if (this.mode !== 'device' || this.getModule() === null) return;
    try {
      const session = await this.getSession();
      let target = anchor;
      if (target === null && id !== null) {
        target = await session.resolveAnchor(id);
      }
      if (target !== null) {
        await session.deleteAnchor(target);
        logMsg('已删除旧锚点');
      }
    } catch (e) {
      logMsg('警告：删除锚点失败（可能已不存在）：' + String(e));
    }
  }

  // ---------- 内部：恢复 ----------

  private cancelRestore(): void {
    this.restoreToken++;
    this.restoring = null;
    if (this.restoreTimer !== null) {
      this.restoreTimer.enabled = false;
      this.restoreTimer = null;
    }
  }

  private beginDeviceRestore(boardId: string, rec: AlignmentRecord, anchorId: string): void {
    if (this.getModule() === null) {
      this.safeEmitFailed('anchor_module_unavailable');
      return;
    }
    const token = ++this.restoreToken;
    this.restoring = { boardId, record: rec };
    const timeoutS = this.restoreTimeoutS > 0 ? this.restoreTimeoutS : DEFAULT_RESTORE_TIMEOUT_S;
    const timer = this.createEvent('DelayedCallbackEvent');
    timer.bind(() => {
      if (token !== this.restoreToken || this.restoring === null) return;
      logMsg('锚点恢复超过 ' + timeoutS + ' 秒，放弃恢复');
      this.cancelRestore();
      if (this.tracker !== null && this.currentAnchor === null) this.tracker.anchor = null;
      this.safeEmitFailed('timeout');
    });
    timer.reset(timeoutS);
    this.restoreTimer = timer;

    this.getSession()
      .then((session) => session.resolveAnchor(anchorId))
      .then((anchor) => {
        if (token !== this.restoreToken || this.restoring === null) return;
        this.currentAnchor = anchor;
        const tracker = this.ensureTracker();
        tracker.anchor = anchor;
        // 可能已经处于 Tracking，状态事件不会再触发
        this.tryFinishRestore();
      })
      .catch((e) => {
        if (token !== this.restoreToken || this.restoring === null) return;
        logMsg('错误：恢复锚点失败，退化为重新对齐：' + String(e));
        this.cancelRestore();
        this.safeEmitFailed('error');
      });
  }

  /** 恢复进行中且锚点处于 Tracking 时，用锚点节点世界位姿完成恢复 */
  private tryFinishRestore(): void {
    const pending = this.restoring;
    if (pending === null || this.tracker === null || this.anchorRoot === null) return;
    if (this.tracker.state !== AnchorModule.AnchorTrackingState.Tracking) return;
    try {
      const pose = mat4ToPose(this.anchorRoot.getTransform().getWorldTransform(), pending.record.pose.ratio);
      this.cancelRestore();
      logMsg('锚点恢复成功');
      this.restoredEvent.invoke(pose);
    } catch (e) {
      logMsg('错误：读取锚点位姿失败，退化为重新对齐：' + String(e));
      this.cancelRestore();
      this.safeEmitFailed('error');
    }
  }
}
