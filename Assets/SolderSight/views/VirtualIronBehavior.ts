// VirtualIronBehavior：可抓取的虚拟烙铁（需求 6.1、6.2、6.7、6.8）
// 视觉与交互以 devpost/design-brief.md 为准：
//   - 鼠标抓住虚拟烙铁并移动，鼠标 = 一只手的捏合；真机上同一套 Interactable 由手部捏合驱动；
//   - 烙铁尖停在当前焊盘约 1.5 秒算完成（停留判定由任务 7.1 的 MainController 调用 tickDwell 完成）；
//   - 停留判定不稳定时的后备：烙铁靠近当前焊盘后，烙铁旁边出现一个大按钮，捏合即发出"确认完成"事件。
//
// 场景要求（VirtualTable 下）：
//   IronRoot（挂本脚本）  烙铁根节点，原点在烙铁几何中心；Interactable、Collider、
//                         InteractableManipulation 在运行时创建在本节点上
//     ├─ Iron_Handle / Iron_Barrel / Iron_TipCone   基础几何体拼成的烙铁（真实比例，总长约 17 厘米）
//     └─ Iron_Tip                                    烙铁尖端点（空节点，供 TipCard 等挂靠）
//   IronConfirmButton（与 IronRoot 同级）  后备确认按钮宿主，UIKit Button 运行时创建，每帧跟随烙铁
//
// 对外接口（供任务 6.6 / 7.1 使用，本脚本不调用 StepController）：
//   getTip()                       最近一帧烙铁尖的板面状态 {u, v, xMm, yMm, heightMm, inside}，不可用时 null
//   distanceToMm(xMm, yMm)         烙铁尖到板面点的三维距离（毫米）；离开板面或不可用时为 Infinity
//   setTargetMm(xMm, yMm) / clearTarget()   告知当前目标焊盘，用于决定后备按钮是否出现
//   setFallbackEnabled(on)         运行时开关后备按钮（初值由 @input enableConfirmButton 决定）
//   onTipUpdate                    每帧事件，载荷为 TipState | null
//   onConfirm                      后备按钮被捏合（确认完成）
//   onGrabStart / onGrabEnd        烙铁被抓起 / 放下
//   isGrabbed()
//   setSnapProvider(fn) / getSnapKey()   预览器吸附（任务 28.1）：候选焊盘由 MainController 提供，
//                                        判定见 logic/ironSnap.ts，退出判定的做法见 onManipulationUpdate 注释
//
// 生命周期：onAwake 只创建组件与绑定事件；订阅 IK 事件、创建按钮、读取其它脚本都在 OnStartEvent 之后。

import { Interactable } from 'InteractionKit.lspkg/Components/Interaction/Interactable/Interactable';
import { InteractableManipulation } from 'InteractionKit.lspkg/Components/Interaction/InteractableManipulation/InteractableManipulation';
import WorldCameraFinderProvider from 'InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider';
import Event, { PublicApi } from 'InteractionKit.lspkg/Utils/Event';
import { Button } from 'UIKit.lspkg/Scripts/Components/Button/Button';
import { addContentToElement } from 'UIKit.lspkg/Scripts/Components/Content/ElementContentFactory';
import { createDwell, tickDwell, DEFAULT_DWELL_THRESHOLD_S } from '../logic/dwellTracker';
import { Dwell } from '../logic/types';
import { decideSnap, SnapCandidate, SnapParams } from '../logic/ironSnap';
import { VirtualTable } from './VirtualTable';
import { DwellIndicator } from './DwellIndicator';

/** 烙铁尖在板面上的状态（毫米坐标原点在贴图左上角，x 向右、y 向下） */
export interface TipState {
  u: number;
  v: number;
  xMm: number;
  yMm: number;
  /** 离板面高度（毫米），在板面上方为正 */
  heightMm: number;
  inside: boolean;
}

/** 烙铁几何总长约 17 厘米，碰撞盒按此取 */
const IRON_LENGTH_CM = 17;
const IRON_COLLIDER_W_CM = 2.6;

/** 烙铁各部分颜色：加色显示下深色会透明，全部取浅色 */
const COLOR_HANDLE = new vec4(0.78, 0.84, 0.95, 1);
const COLOR_BARREL = new vec4(0.92, 0.93, 0.95, 1);
const COLOR_TIP = new vec4(1.0, 0.5, 0.25, 1);
/** 吸附中烙铁头颜色：亮白，与橙色烙铁头及叠加层的黄/青/绿/品红区分 */
const COLOR_TIP_SNAPPED = new vec4(1.0, 1.0, 1.0, 1);

@component
export class VirtualIronBehavior extends BaseScriptComponent {
  @input
  @hint('VirtualTable：提供世界坐标 ↔ 板面坐标换算')
  virtualTable: VirtualTable;

  @input
  @hint('Iron_Tip：烙铁尖端点（空节点）')
  ironTip: SceneObject;

  @input
  @allowUndefined
  @hint('手柄部分的 RenderMeshVisual（运行时克隆材质并上色）')
  handleVisual: RenderMeshVisual;

  @input
  @allowUndefined
  @hint('金属杆部分的 RenderMeshVisual')
  barrelVisual: RenderMeshVisual;

  @input
  @allowUndefined
  @hint('烙铁头部分的 RenderMeshVisual')
  tipVisual: RenderMeshVisual;

  @input
  @allowUndefined
  @hint('后备确认按钮的宿主节点（与 IronRoot 同级），UIKit Button 在运行时挂到它上面')
  confirmHost: SceneObject;

  @input
  @hint('是否启用后备完成方式：靠近目标焊盘后出现大按钮，捏合确认完成')
  enableConfirmButton: boolean = true;

  @input
  @hint('后备按钮出现的距离阈值（毫米）：烙铁尖到目标焊盘的距离小于等于该值时出现')
  confirmShowRadiusMm: number = 8;

  @input
  @hint('后备按钮宽度（厘米）')
  confirmWidthCm: number = 5.5;

  @input
  @hint('后备按钮高度（厘米）')
  confirmHeightCm: number = 2.4;

  @input
  @hint('后备按钮文字')
  confirmText: string = 'Done';

  @input
  @allowUndefined
  @hint('（仅调试用）停留圆环；与 debugDwell 配合时由本脚本驱动其进度')
  dwellIndicator: DwellIndicator;

  @input
  @hint('（仅调试用）开启后用 debugTargetU/V 作为目标焊盘，本脚本自己跑停留计时并驱动圆环；正式流程由 7.1 接管，默认关闭')
  debugDwell: boolean = false;

  @input
  @hint('（仅调试用）调试目标焊盘 U，默认为 R1 焊盘 1')
  debugTargetU: number = 0.8925;

  @input
  @hint('（仅调试用）调试目标焊盘 V')
  debugTargetV: number = 0.562;

  @input
  @hint('（仅调试用）调试停留容差（毫米）')
  debugToleranceMm: number = 2.5;

  @input
  @hint('预览器吸附：烙铁尖靠近候选焊盘时，自动把烙铁平移到烙铁尖落在焊盘中心板面高度（仅 preview 模式生效）')
  enableSnap: boolean = true;

  @input
  @hint('吸附进入：水平距离不超过该值（毫米）')
  snapEnterHorizMm: number = 4;

  @input
  @hint('吸附进入：离板高度不超过该值（毫米）')
  snapEnterHeightMm: number = 40;

  @input
  @hint('吸附退出：水平距离超过该值（毫米）；不小于进入值')
  snapExitHorizMm: number = 6;

  @input
  @hint('吸附退出：离板高度超过该值（毫米）；不小于进入值')
  snapExitHeightMm: number = 60;

  @input
  @hint('吸附过渡速度（每秒）：吸附程度 0→1 所需时间 = 1 / 该值，避免进出吸附时烙铁瞬移')
  snapBlendSpeed: number = 10;

  @input
  @hint('开启后每 0.5 秒输出一次烙铁尖板面坐标，并在启动时输出板角往返校验')
  debugLog: boolean = false;

  private readonly confirmEvent: Event<void> = new Event<void>();
  /** 后备按钮被捏合（确认完成）；任务 7.1 订阅 */
  readonly onConfirm: PublicApi<void> = this.confirmEvent.publicApi();
  private readonly grabStartEvent: Event<void> = new Event<void>();
  readonly onGrabStart: PublicApi<void> = this.grabStartEvent.publicApi();
  private readonly grabEndEvent: Event<void> = new Event<void>();
  readonly onGrabEnd: PublicApi<void> = this.grabEndEvent.publicApi();
  private readonly tipUpdateEvent: Event<TipState | null> = new Event<TipState | null>();
  /** 每帧事件；烙铁离开板面时 inside = false */
  readonly onTipUpdate: PublicApi<TipState | null> = this.tipUpdateEvent.publicApi();

  private interactable: Interactable | null = null;
  private manipulation: InteractableManipulation | null = null;
  private button: Button | null = null;
  private tip: TipState | null = null;
  private grabbed: boolean = false;
  private fallbackOn: boolean = true;
  private targetXmm: number = NaN;
  private targetYmm: number = NaN;
  private confirmVisible: boolean = false;
  private dwell: Dwell = createDwell();
  private logTimer: number = 0;
  private started: boolean = false;
  /** 是否启用（preview 且 enableVirtualIron）；默认 true，真机门控由 MainController 调用 setActive(false) */
  private active: boolean = true;
  /** 吸附候选提供者（MainController 注册）：新手模式只含当前目标，老手模式含全部未完成焊盘 */
  private snapProvider: (() => SnapCandidate[]) | null = null;
  /** 当前吸附的焊盘 key；未吸附为 null（松手后保持，下次抓取沿用） */
  private snapKey: string | null = null;
  /** 最近吸附的焊盘中心（板面毫米）；吸附程度衰减到 0 之前用它做过渡 */
  private snapX: number = NaN;
  private snapY: number = NaN;
  /** 吸附程度 0~1：0 = 完全跟随鼠标，1 = 烙铁尖正好在焊盘中心板面高度 */
  private snapBlend: number = 0;
  private tipMaterial: Material | null = null;
  private tipSnappedShown: boolean = false;

  onAwake(): void {
    // onAwake 只创建本节点上的组件并绑定事件，不访问其它脚本
    this.ensureCollider();
    this.ensureInteraction();
    this.createEvent('OnStartEvent').bind(() => this.onStart());
    this.createEvent('LateUpdateEvent').bind(() => this.onLateUpdate());
  }

  // ---------- 创建 ----------

  private ensureCollider(): void {
    try {
      const obj = this.sceneObject;
      let collider = obj.getComponent('Physics.ColliderComponent') as ColliderComponent;
      if (isNull(collider)) {
        collider = obj.createComponent('Physics.ColliderComponent') as ColliderComponent;
        const shape = Shape.createBoxShape();
        shape.size = new vec3(IRON_COLLIDER_W_CM, IRON_LENGTH_CM, IRON_COLLIDER_W_CM);
        collider.shape = shape;
      }
    } catch (e) {
      print('[VirtualIronBehavior] 错误：创建碰撞体失败：' + String(e));
    }
  }

  private ensureInteraction(): void {
    try {
      const obj = this.sceneObject;
      let it = obj.getComponent(Interactable.getTypeName()) as Interactable;
      if (isNull(it)) {
        it = obj.createComponent(Interactable.getTypeName()) as Interactable;
      }
      // 1 直接触碰、2 射线、3 两者；预览里鼠标走射线
      it.targetingMode = 3;
      // 用于移动的 Interactable 需要即时拖拽，否则只有悬停反馈而不会移动
      it.enableInstantDrag = true;
      this.interactable = it;

      let m = obj.getComponent(InteractableManipulation.getTypeName()) as InteractableManipulation;
      if (isNull(m)) {
        m = obj.createComponent(InteractableManipulation.getTypeName()) as InteractableManipulation;
      }
      // 只平移：保持烙铁的倾角，禁止缩放，避免双手捏合把烙铁拉变形
      m.setCanRotate(false);
      m.setCanScale(false);
      m.enabled = true;
      this.manipulation = m;
    } catch (e) {
      print('[VirtualIronBehavior] 错误：创建交互组件失败：' + String(e));
    }
  }

  private onStart(): void {
    this.started = true;
    this.fallbackOn = this.enableConfirmButton;

    if (isNull(this.virtualTable) || isNull(this.ironTip)) {
      print('[VirtualIronBehavior] 错误：virtualTable 或 ironTip 未连接，烙铁尖坐标不可用');
    }

    this.paint(this.handleVisual, COLOR_HANDLE);
    this.paint(this.barrelVisual, COLOR_BARREL);
    this.tipMaterial = this.paint(this.tipVisual, COLOR_TIP);

    if (this.manipulation !== null) {
      // 订阅顺序：本回调在 onStart 中订阅，早于后来者（如 LEAF 测试替身）；
      // 事件在 InteractableManipulation 写入本帧位置之后触发，所以此处读到的是"未吸附时本应在的位置"
      this.manipulation.onManipulationUpdate.add(() => this.onManipulationUpdate());
      this.manipulation.onManipulationStart.add(() => {
        this.grabbed = true;
        this.grabStartEvent.invoke();
        if (this.debugLog) print('[VirtualIronBehavior] 烙铁被抓起');
      });
      this.manipulation.onManipulationEnd.add(() => {
        this.grabbed = false;
        // 松手保持：已吸附则立即完成过渡，烙铁停在吸附位置
        if (this.snapKey !== null && this.snapBlend < 1) {
          this.snapBlend = 1;
          this.placeBySnap();
        }
        this.grabEndEvent.invoke();
        if (this.debugLog) print('[VirtualIronBehavior] 烙铁已放下');
      });
    } else {
      print('[VirtualIronBehavior] 错误：InteractableManipulation 不可用，烙铁无法被抓取');
    }

    this.createConfirmButton();
    this.setConfirmVisible(false);

    if (this.debugLog) this.selfCheck();
    const dbgSize = !isNull(this.virtualTable) ? this.virtualTable.getBoardSizeMm() : null;
    if (this.debugDwell && dbgSize !== null) {
      this.setTargetMm(this.debugTargetU * dbgSize.widthMm, this.debugTargetV * dbgSize.heightMm);
      if (!isNull(this.dwellIndicator)) {
        this.dwellIndicator.setTargetUv(this.debugTargetU, this.debugTargetV);
      }
    }
    print('[VirtualIronBehavior] 就绪：烙铁可抓取，后备按钮' + (this.fallbackOn ? '启用' : '关闭'));
  }

  /** 克隆材质并设置基础色；材质或视觉缺失时只记日志 */
  private paint(visual: RenderMeshVisual, color: vec4): Material | null {
    try {
      if (isNull(visual) || isNull(visual.mainMaterial)) {
        print('[VirtualIronBehavior] 警告：烙铁部件视觉或材质未连接，跳过上色');
        return null;
      }
      const mat = visual.mainMaterial.clone();
      mat.mainPass.baseColor = color;
      visual.mainMaterial = mat;
      return mat;
    } catch (e) {
      print('[VirtualIronBehavior] 错误：烙铁上色失败：' + String(e));
      return null;
    }
  }

  private createConfirmButton(): void {
    if (isNull(this.confirmHost)) {
      if (this.enableConfirmButton) {
        print('[VirtualIronBehavior] 警告：confirmHost 未连接，后备确认按钮不可用');
      }
      return;
    }
    try {
      const host = this.confirmHost;
      const w = this.confirmWidthCm > 0 ? this.confirmWidthCm : 5.5;
      const h = this.confirmHeightCm > 0 ? this.confirmHeightCm : 2.4;
      const button = host.createComponent(Button.getTypeName()) as Button;
      button.setVariant({ theme: 'System3', shape: 'Rectangle', style: 'Primary' });
      button.size = new vec3(w, h, 1);
      button.initialize();
      addContentToElement(host, { text: this.confirmText, textSize: 56 });
      button.onTriggerUp.add(() => this.fireConfirm());
      this.button = button;
    } catch (e) {
      print('[VirtualIronBehavior] 错误：创建后备确认按钮失败：' + String(e));
      this.button = null;
    }
  }

  private fireConfirm(): void {
    if (!this.confirmVisible) return;
    print('[VirtualIronBehavior] 后备按钮被捏合：确认完成');
    try {
      this.confirmEvent.invoke();
    } catch (e) {
      print('[VirtualIronBehavior] 错误：onConfirm 订阅者抛出异常：' + String(e));
    }
  }

  // ---------- 公开接口 ----------

  isGrabbed(): boolean {
    return this.grabbed;
  }

  /** 最近一帧的烙铁尖板面状态；virtualTable 或 ironTip 不可用时为 null */
  getTip(): TipState | null {
    return this.tip;
  }

  /** 烙铁尖到板面点（毫米坐标）的三维距离；离开板面、不可用或入参非法时为 Infinity */
  distanceToMm(xMm: number, yMm: number): number {
    const t = this.tip;
    if (t === null || !t.inside || !isFinite(xMm + yMm)) {
      return Infinity;
    }
    const dx = t.xMm - xMm;
    const dy = t.yMm - yMm;
    // 烙铁尖陷进板面（高度为负）不额外加距离
    const dh = Math.max(0, t.heightMm);
    return Math.sqrt(dx * dx + dy * dy + dh * dh);
  }

  /** 告知当前目标焊盘（板面毫米坐标），后备按钮据此决定是否出现 */
  setTargetMm(xMm: number, yMm: number): void {
    if (!isFinite(xMm + yMm)) {
      print('[VirtualIronBehavior] 警告：目标坐标非有限数值，已按无目标处理');
      this.clearTarget();
      return;
    }
    this.targetXmm = xMm;
    this.targetYmm = yMm;
  }

  clearTarget(): void {
    this.targetXmm = NaN;
    this.targetYmm = NaN;
  }

  /**
   * 输入模式门控（需求 12.1~12.3）：preview 且 enableVirtualIron 时由 MainController 传入 true；
   * false 时隐藏烙铁节点与后备按钮，坐标置空，停留判定因此不会推进。
   */
  setActive(on: boolean): void {
    this.active = on === true;
    if (!this.active) {
      this.grabbed = false;
      this.tip = null;
      this.clearTarget();
      this.setConfirmVisible(false);
      this.resetSnap();
    }
    this.sceneObject.enabled = this.active;
    print('[VirtualIronBehavior] ' + (this.active ? '启用' : '禁用并隐藏') + '虚拟烙铁');
  }

  isActive(): boolean {
    return this.active;
  }

  setFallbackEnabled(on: boolean): void {
    this.fallbackOn = on;
    if (!on) this.setConfirmVisible(false);
  }

  // ---------- 吸附 ----------

  /** 注册吸附候选提供者；只在烙铁被抓取的帧调用。传 null 取消 */
  setSnapProvider(provider: (() => SnapCandidate[]) | null): void {
    this.snapProvider = provider;
  }

  /** 是否处于"完全吸附"：吸附开启、已吸附到某焊盘且过渡完成（松手后保持在吸附位置时仍为 true；只读） */
  isFullySnapped(): boolean {
    return this.active && this.enableSnap === true && this.snapKey !== null && this.snapBlend >= 1;
  }

  /** 当前吸附的焊盘 key，未吸附为 null（只读，供调试 / 验证） */
  getSnapKey(): string | null {
    return this.snapKey;
  }

  private resetSnap(): void {
    this.snapKey = null;
    this.snapBlend = 0;
    this.snapX = NaN;
    this.snapY = NaN;
    this.setSnapVisual(false);
  }

  /**
   * 每帧（被抓取时）由 InteractableManipulation.onManipulationUpdate 触发，此时它刚把"鼠标射线给出的位置"写入 IronRoot。
   *
   * 退出判定的做法（避免永远退不出）：
   *   InteractableManipulation 每帧都根据交互射线重新算出绝对位置并整体覆盖 IronRoot（与上一帧我们改过的位置无关），
   *   所以在本回调开头，烙铁尖的位置恰好是"未吸附时 manipulation 本应给出的位置"（自然位置）。
   *   进入 / 退出判定一律用这个自然位置，不用吸附后的位置：鼠标拖离时自然位置先远离焊盘，
   *   水平距离 > 6 mm 或高度 > 60 mm 即退出；若用吸附后的位置，烙铁尖永远贴在焊盘上，永远退不出。
   *   判定后再在自然位置上叠加吸附位移：位移 = (焊盘中心板面点 - 自然烙铁尖) × 吸附程度，
   *   吸附程度按 snapBlendSpeed 在 0~1 之间渐变，进出吸附不会瞬移。烙铁整体平移，倾角不变。
   */
  private onManipulationUpdate(): void {
    if (!this.started || !this.active) return;
    if (this.enableSnap !== true || this.snapProvider === null) {
      if (this.snapKey !== null || this.snapBlend > 0) this.resetSnap();
      return;
    }
    try {
      const natural = this.readTip(); // 此刻读到的是自然位置
      let candidates: SnapCandidate[] = [];
      try {
        candidates = this.snapProvider();
      } catch (e) {
        print('[VirtualIronBehavior] 错误：获取吸附候选失败：' + String(e));
      }
      let target: SnapCandidate | null = null;
      if (natural !== null) {
        const params: SnapParams = {
          enterHorizMm: this.snapEnterHorizMm,
          enterHeightMm: this.snapEnterHeightMm,
          exitHorizMm: this.snapExitHorizMm,
          exitHeightMm: this.snapExitHeightMm,
        };
        const r = decideSnap(natural.xMm, natural.yMm, natural.heightMm, candidates, this.snapKey, params);
        target = r.snapped ? r.target : null;
      }

      const prevKey = this.snapKey;
      if (target !== null) {
        this.snapKey = target.key;
        this.snapX = target.xMm;
        this.snapY = target.yMm;
      } else {
        this.snapKey = null;
      }
      if (this.snapKey !== prevKey) {
        print(
          '[VirtualIronBehavior] ' + (this.snapKey !== null ? '吸附到 ' + this.snapKey : '退出吸附（原 ' + String(prevKey) + '）'),
        );
      }

      const speed = this.snapBlendSpeed > 0 ? this.snapBlendSpeed : 10;
      const step = Math.min(0.1, getDeltaTime()) * speed;
      this.snapBlend = this.snapKey !== null ? Math.min(1, this.snapBlend + step) : Math.max(0, this.snapBlend - step);
      this.setSnapVisual(this.snapKey !== null);
      if (this.snapBlend > 0) this.placeBySnap();
    } catch (e) {
      print('[VirtualIronBehavior] 错误：吸附处理失败：' + String(e));
    }
  }

  /** 按当前吸附程度平移 IronRoot，使烙铁尖向焊盘中心板面点靠拢（snapBlend = 1 时恰好重合） */
  private placeBySnap(): void {
    if (isNull(this.virtualTable) || isNull(this.ironTip) || !isFinite(this.snapX + this.snapY)) return;
    const desired = this.virtualTable.boardMmToWorld(this.snapX, this.snapY, 0);
    if (desired === null) return;
    const tipWorld = this.ironTip.getTransform().getWorldPosition();
    const delta = desired.sub(tipWorld).uniformScale(this.snapBlend);
    const root = this.sceneObject.getTransform();
    root.setWorldPosition(root.getWorldPosition().add(delta));
  }

  /** 吸附视觉反馈：吸附中烙铁头变亮白，退出恢复橙色 */
  private setSnapVisual(on: boolean): void {
    if (on === this.tipSnappedShown) return;
    this.tipSnappedShown = on;
    if (this.tipMaterial === null) return;
    try {
      this.tipMaterial.mainPass.baseColor = on ? COLOR_TIP_SNAPPED : COLOR_TIP;
    } catch (e) {
      print('[VirtualIronBehavior] 错误：更新吸附视觉失败：' + String(e));
    }
  }

  // ---------- 每帧 ----------

  private onLateUpdate(): void {
    if (!this.started || !this.active) return;
    this.tip = this.readTip();
    try {
      this.tipUpdateEvent.invoke(this.tip);
    } catch (e) {
      print('[VirtualIronBehavior] 错误：onTipUpdate 订阅者抛出异常：' + String(e));
    }

    this.updateConfirm();
    this.followConfirmButton();
    if (this.debugDwell) this.runDebugDwell();

    if (this.debugLog) {
      this.logTimer += getDeltaTime();
      if (this.logTimer >= 0.5) {
        this.logTimer = 0;
        const t = this.tip;
        if (t === null) {
          print('[VirtualIronBehavior] 烙铁尖：不可用');
        } else {
          print(
            '[VirtualIronBehavior] 烙铁尖 uv=(' + t.u.toFixed(4) + ', ' + t.v.toFixed(4) + ') mm=(' +
              t.xMm.toFixed(2) + ', ' + t.yMm.toFixed(2) + ') 高度=' + t.heightMm.toFixed(2) + 'mm inside=' + t.inside +
              ' 抓取=' + this.grabbed,
          );
        }
      }
    }
  }

  private readTip(): TipState | null {
    if (isNull(this.virtualTable) || isNull(this.ironTip)) return null;
    try {
      const r = this.virtualTable.worldToBoardMm(this.ironTip.getTransform().getWorldPosition());
      const size = this.virtualTable.getBoardSizeMm();
      if (r === null || size === null) return null;
      return {
        u: r.x / size.widthMm,
        v: r.y / size.heightMm,
        xMm: r.x,
        yMm: r.y,
        heightMm: r.height,
        inside: r.inside,
      };
    } catch (e) {
      print('[VirtualIronBehavior] 错误：读取烙铁尖坐标失败：' + String(e));
      return null;
    }
  }

  // ---------- 后备按钮 ----------

  private updateConfirm(): void {
    let show = false;
    if (this.fallbackOn && this.button !== null && isFinite(this.targetXmm + this.targetYmm)) {
      const radius = this.confirmShowRadiusMm > 0 ? this.confirmShowRadiusMm : 8;
      show = this.distanceToMm(this.targetXmm, this.targetYmm) <= radius;
    }
    this.setConfirmVisible(show);
  }

  private setConfirmVisible(v: boolean): void {
    this.confirmVisible = v;
    if (!isNull(this.confirmHost) && this.confirmHost.enabled !== v) {
      this.confirmHost.enabled = v;
    }
  }

  /** 按钮宿主每帧跟随烙铁：位于手柄末端上方偏外侧，并朝向用户，避免遮住烙铁尖与板面 */
  private followConfirmButton(): void {
    if (!this.confirmVisible || isNull(this.confirmHost)) return;
    try {
      const root = this.sceneObject.getTransform();
      // 烙铁局部 +Y 为手柄方向；沿手柄方向 11 厘米，再向上抬 3 厘米
      const handleEnd = root.getWorldTransform().multiplyPoint(new vec3(0, 11, 0));
      const pos = handleEnd.add(new vec3(0, 3, 0));
      const ht = this.confirmHost.getTransform();
      ht.setWorldPosition(pos);
      const cam = WorldCameraFinderProvider.getInstance().getTransform().getWorldPosition();
      const toCam = cam.sub(pos);
      if (toCam.length > 0.001) {
        ht.setWorldRotation(quat.lookAt(toCam.normalize(), vec3.up()));
      }
    } catch (e) {
      print('[VirtualIronBehavior] 错误：更新后备按钮位置失败：' + String(e));
    }
  }

  // ---------- 调试 ----------

  /** 仅调试：自己跑停留计时并驱动圆环，用于在 7.1 接线前验证 */
  private runDebugDwell(): void {
    if (isNull(this.dwellIndicator) || isNull(this.virtualTable)) return;
    const size = this.virtualTable.getBoardSizeMm();
    if (size === null) return;
    const dist = this.distanceToMm(this.debugTargetU * size.widthMm, this.debugTargetV * size.heightMm);
    const dt = Math.min(0.1, getDeltaTime());
    const r = tickDwell(this.dwell, dt, dist, this.debugToleranceMm);
    this.dwell = r.dwell;
    if (r.completed) {
      print('[VirtualIronBehavior] 调试停留计时完成（dist=' + dist.toFixed(2) + 'mm）');
      this.dwellIndicator.setProgress(1);
    } else {
      this.dwellIndicator.setProgress(this.dwell.elapsed / DEFAULT_DWELL_THRESHOLD_S);
    }
  }

  /** 启动自检：板角与板中心 boardUvToWorld → worldToBoardUv 往返，并输出世界坐标便于核对朝向 */
  private selfCheck(): void {
    if (isNull(this.virtualTable)) return;
    const pts: [number, number][] = [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5], [0.8925, 0.562]];
    let worst = 0;
    for (const [u, v] of pts) {
      const w = this.virtualTable.boardUvToWorld(u, v, 0);
      const back = w === null ? null : this.virtualTable.worldToBoardUv(w);
      if (w === null || back === null) {
        print('[VirtualIronBehavior] 自检：(' + u + ', ' + v + ') 换算失败');
        continue;
      }
      const err = Math.max(Math.abs(back.u - u), Math.abs(back.v - v), Math.abs(back.height));
      worst = Math.max(worst, err);
      print(
        '[VirtualIronBehavior] 自检 uv=(' + u + ', ' + v + ') → 世界(' + w.x.toFixed(2) + ', ' + w.y.toFixed(2) + ', ' +
          w.z.toFixed(2) + ') → 回算 uv=(' + back.u.toFixed(5) + ', ' + back.v.toFixed(5) + ') inside=' + back.inside,
      );
    }
    print('[VirtualIronBehavior] 自检往返最大误差 ' + worst.toExponential(2));
  }
}
