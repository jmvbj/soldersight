// DeviceInput：真机角点输入（v2 需求 10.5、10.6）。
// 角点 = 手部捏合射线经 WorldQueryModule 命中真实表面的结果。
//
// API 依据：
//   - specs-world-query/SKILL.md「Setup」「Basic Surface Placement」：
//       const wq = require('LensStudio:WorldQueryModule') as WorldQueryModule
//       session = wq.createHitTestSessionWithOptions(HitTestSessionOptions.create())；必须先 session.start()
//       session.hitTest(rayStart, rayEnd, (result: WorldQueryHitTestResult | null) => ...)
//       result.position / result.normal；射线落在相机视野外或未命中时回调参数为 null；更新约 5 Hz
//     对应 Support/StudioLib.d.ts：WorldQueryModule（行 28066，createHitTestSession* 为 @wearableOnly）、
//       HitTestSession.hitTest / start / stop（行 28136 起）、HitTestSessionOptions.create / filter（行 28183 起）、
//       WorldQueryHitTestResult.position / normal（行 28098 起）。
//   - 手部捏合射线：specs-interaction-recipes/SKILL.md「Free-space gesture」，HandInteractor 的
//     onTriggerStart + startPoint / endPoint（见 InteractorPinchWatcher）。
//   - 手腕位置：同技能「Hand tracking」：HandInputData.getInstance().getHand('left'|'right')，
//     hand.isTracked()、hand.wrist.position（Cache 中 InteractionKit.lspkg 的 BaseHand.wrist: Keypoint）。
//
// 降级：WorldQueryModule 为 @wearableOnly，预览器中 require 可能抛错。所有访问均包在 try/catch 内，
// 不可用时记日志并不产生角点，不影响脚本加载。
// 法线方向：命中法线若与射线同向（背向用户）则取反，保证法线朝向用户一侧（防御性处理，
// 文档未说明 WorldQuery 法线的朝向约定）。【真机验证】

import Event, { PublicApi } from 'InteractionKit.lspkg/Utils/Event';
import { Interactor, InteractorInputType } from 'InteractionKit.lspkg/Core/Interactor/Interactor';
import { HandInputData } from 'InteractionKit.lspkg/Providers/HandInputData/HandInputData';
import { PinchHit } from '../../logic/alignment';
import { InputMode } from '../../logic/inputMode';
import { CornerInputProvider, NO_SURFACE_MESSAGE } from './InputProvider';
import { InteractorPinchWatcher, rayFromInteractor } from './InteractorPinchWatcher';

const TAG = 'DeviceInput';

@component
export class DeviceInput extends BaseScriptComponent implements CornerInputProvider {
  @input
  @hint('对 WorldQuery 命中结果做平滑滤波')
  filterEnabled: boolean = true;

  @input
  @hint('射线最短长度（厘米）；IK 射线较短时延长到该值，0 表示不延长')
  rayLengthCm: number = 300;

  @input
  @hint('仅调试：每次命中 / 未命中都输出日志（默认关）')
  debugLog: boolean = false;

  readonly mode: InputMode = 'device';

  private readonly cornerEvent: Event<PinchHit> = new Event<PinchHit>();
  readonly onCornerPinch: PublicApi<PinchHit> = this.cornerEvent.publicApi();
  private readonly messageEvent: Event<string> = new Event<string>();
  readonly onMessage: PublicApi<string> = this.messageEvent.publicApi();

  private watcher: InteractorPinchWatcher | null = null;
  private session: HitTestSession | null = null;
  private sessionRunning: boolean = false;
  private inputEnabled: boolean = true;
  private started: boolean = false;
  private warnedUnavailable: boolean = false;

  onAwake(): void {
    this.createEvent('OnStartEvent').bind(() => this.onStart());
    this.createEvent('UpdateEvent').bind(() => {
      if (this.started && this.inputEnabled && this.watcher !== null) {
        this.watcher.poll();
      }
    });
    this.createEvent('OnDestroyEvent').bind(() => {
      if (this.watcher !== null) this.watcher.dispose();
      this.stopSession();
    });
  }

  private onStart(): void {
    this.watcher = new InteractorPinchWatcher(
      TAG,
      InteractorInputType.BothHands,
      (interactor) => this.onFreePinch(interactor),
    );
    this.watcher.setEnabled(this.inputEnabled);
    this.session = this.createSession();
    this.started = true;
    if (this.inputEnabled) this.startSession();
  }

  /** 创建 HitTestSession；模块不可用时返回 null 并记日志 */
  private createSession(): HitTestSession | null {
    try {
      const wq = require('LensStudio:WorldQueryModule') as WorldQueryModule;
      const options = HitTestSessionOptions.create();
      options.filter = this.filterEnabled;
      return wq.createHitTestSessionWithOptions(options);
    } catch (e) {
      print('[' + TAG + '] 警告：WorldQueryModule 不可用（预览器中属正常），真机角点命中已禁用：' + String(e));
      return null;
    }
  }

  private startSession(): void {
    if (this.session === null || this.sessionRunning) return;
    try {
      this.session.start(); // 技能文档：必须先 start()，否则没有命中结果
      this.sessionRunning = true;
    } catch (e) {
      print('[' + TAG + '] 错误：启动 HitTestSession 失败：' + String(e));
    }
  }

  private stopSession(): void {
    if (this.session === null || !this.sessionRunning) return;
    try {
      this.session.stop();
    } catch (e) {
      print('[' + TAG + '] 警告：停止 HitTestSession 失败：' + String(e));
    }
    this.sessionRunning = false;
  }

  setEnabled(enabled: boolean): void {
    this.inputEnabled = enabled;
    if (this.watcher !== null) this.watcher.setEnabled(enabled);
    if (!this.started) return;
    if (enabled) this.startSession();
    else this.stopSession();
  }

  private onFreePinch(interactor: Interactor): void {
    if (this.session === null || !this.sessionRunning) {
      if (!this.warnedUnavailable) {
        this.warnedUnavailable = true;
        print('[' + TAG + '] 警告：WorldQuery 会话不可用，忽略捏合');
      }
      return;
    }
    const ray = rayFromInteractor(interactor, this.rayLengthCm);
    if (ray === null) {
      print('[' + TAG + '] 警告：手部射线不可用，忽略本次捏合');
      return;
    }
    const dir = ray.end.sub(ray.start);
    this.session.hitTest(ray.start, ray.end, (result?: WorldQueryHitTestResult | null) => {
      if (!this.inputEnabled) return;
      if (result === null || result === undefined) {
        if (this.debugLog) print('[' + TAG + '] WorldQuery 未命中');
        this.messageEvent.invoke(NO_SURFACE_MESSAGE);
        return;
      }
      const p = result.position;
      let n = result.normal;
      if (!isFinite(p.x + p.y + p.z) || !isFinite(n.x + n.y + n.z) || !(n.length > 1e-6)) {
        print('[' + TAG + '] 警告：WorldQuery 返回非有限数据，已忽略');
        this.messageEvent.invoke(NO_SURFACE_MESSAGE);
        return;
      }
      n = n.normalize();
      if (n.dot(dir) > 0) {
        n = n.uniformScale(-1); // 法线背向用户时取反
      }
      if (this.debugLog) print('[' + TAG + '] WorldQuery 命中 ' + p + ' 法线 ' + n);
      this.cornerEvent.invoke({
        point: { x: p.x, y: p.y, z: p.z },
        normal: { x: n.x, y: n.y, z: n.z },
      });
    });
  }

  /**
   * 指定手的手腕世界位置（厘米）；手未被追踪或读取失败时返回 null。
   * 供任务 16.1 的 Wrist_Card 使用。
   */
  getWristPosition(side: 'left' | 'right'): vec3 | null {
    try {
      const hand = HandInputData.getInstance().getHand(side);
      if (!hand.isTracked()) return null;
      const p = hand.wrist.position;
      return isFinite(p.x + p.y + p.z) ? p : null;
    } catch (e) {
      print('[' + TAG + '] 警告：读取手腕位置失败：' + String(e));
      return null;
    }
  }
}
