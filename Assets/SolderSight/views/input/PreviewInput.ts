// PreviewInput：预览器角点输入（v2 需求 10.4）。
// 角点 = 交互器射线与"虚拟桌面碰撞体"的交点。
//
// API 依据：
//   - 空间捏合：specs-interaction-recipes/SKILL.md「Free-space gesture」，预览器由 IK 的 MouseInteractor
//     在鼠标按下时触发 Interactor.onTriggerStart，startPoint / endPoint 随光标变化（见 InteractorPinchWatcher）。
//   - 射线检测：Support/StudioLib.d.ts 的 Physics.createGlobalProbe()（行 36662）与
//     Probe.rayCastAll(start, end, cb)（行 24356，命中按由近到远排序）；RayCastHit.position / normal / collider
//     （行 24463 起）。命中后只取 collider 等于 @input tableCollider 的最近一项。
//
// 场景接线属于任务 11.2：把虚拟桌面的 ColliderComponent 连到 tableCollider。
// 未连接时本脚本只输出错误日志，不产生角点。
// 生命周期：onAwake 只创建事件；IK 订阅在 OnStartEvent 之后由 UpdateEvent 中的 poll() 完成。

import Event, { PublicApi } from 'InteractionKit.lspkg/Utils/Event';
import { Interactor, InteractorInputType } from 'InteractionKit.lspkg/Core/Interactor/Interactor';
import { PinchHit } from '../../logic/alignment';
import { InputMode } from '../../logic/inputMode';
import { CornerInputProvider } from './InputProvider';
import { InteractorPinchWatcher, rayFromInteractor } from './InteractorPinchWatcher';

const TAG = 'PreviewInput';

@component
export class PreviewInput extends BaseScriptComponent implements CornerInputProvider {
  @input
  @allowUndefined
  @hint('虚拟桌面的碰撞体；射线与它的交点即为角点（任务 11.2 在场景中连接）')
  tableCollider: ColliderComponent;

  @input
  @hint('射线最短长度（厘米）；IK 射线较短时延长到该值，0 表示不延长')
  rayLengthCm: number = 300;

  @input
  @hint('仅调试：每次命中都输出日志（默认关）')
  debugLog: boolean = false;

  readonly mode: InputMode = 'preview';

  private readonly cornerEvent: Event<PinchHit> = new Event<PinchHit>();
  readonly onCornerPinch: PublicApi<PinchHit> = this.cornerEvent.publicApi();
  private readonly messageEvent: Event<string> = new Event<string>();
  readonly onMessage: PublicApi<string> = this.messageEvent.publicApi();

  private watcher: InteractorPinchWatcher | null = null;
  private probe: Probe | null = null;
  private inputEnabled: boolean = true;
  private started: boolean = false;

  onAwake(): void {
    this.createEvent('OnStartEvent').bind(() => this.onStart());
    this.createEvent('UpdateEvent').bind(() => {
      if (this.started && this.inputEnabled && this.watcher !== null) {
        this.watcher.poll();
      }
    });
    this.createEvent('OnDestroyEvent').bind(() => {
      if (this.watcher !== null) this.watcher.dispose();
    });
  }

  private onStart(): void {
    if (isNull(this.tableCollider)) {
      print('[' + TAG + '] 错误：tableCollider 未连接，预览器无法产生角点');
    }
    try {
      this.probe = Physics.createGlobalProbe();
    } catch (e) {
      print('[' + TAG + '] 错误：创建物理射线探针失败：' + String(e));
      this.probe = null;
    }
    // 预览器：鼠标交互器为主；与真机配对的交互式预览中，手部交互器也走同一条路径
    this.watcher = new InteractorPinchWatcher(
      TAG,
      InteractorInputType.Mouse | InteractorInputType.BothHands,
      (interactor) => this.onFreePinch(interactor),
    );
    this.watcher.setEnabled(this.inputEnabled);
    this.started = true;
  }

  setEnabled(enabled: boolean): void {
    this.inputEnabled = enabled;
    if (this.watcher !== null) this.watcher.setEnabled(enabled);
  }

  private onFreePinch(interactor: Interactor): void {
    if (isNull(this.tableCollider) || this.probe === null) {
      return;
    }
    const ray = rayFromInteractor(interactor, this.rayLengthCm);
    if (ray === null) {
      print('[' + TAG + '] 警告：交互器射线不可用，忽略本次捏合');
      return;
    }
    this.probe.rayCastAll(ray.start, ray.end, (hits: RayCastHit[]) => {
      if (!this.inputEnabled) return;
      for (const hit of hits) {
        if (!hit.collider.isSame(this.tableCollider)) continue;
        const p = hit.position;
        const n = hit.normal;
        if (!isFinite(p.x + p.y + p.z) || !isFinite(n.x + n.y + n.z)) {
          print('[' + TAG + '] 警告：命中数据含非有限数值，已忽略');
          return;
        }
        if (this.debugLog) {
          print('[' + TAG + '] 命中桌面 ' + p + ' 法线 ' + n);
        }
        this.cornerEvent.invoke({
          point: { x: p.x, y: p.y, z: p.z },
          normal: { x: n.x, y: n.y, z: n.z },
        });
        return;
      }
      if (this.debugLog) {
        print('[' + TAG + '] 射线未命中虚拟桌面');
      }
    });
  }
}
