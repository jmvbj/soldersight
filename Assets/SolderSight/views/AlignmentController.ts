// AlignmentController：两角点对齐流程的视图控制器（v2 需求 8.1~8.7，任务 12.1）
//
// 流程：
//   1. 启动：叠加层隐藏，板子附近显示提示 "Pinch corner 1 (top-left)"；
//   2. 第一个角点（InputService.onCornerPinch）：在命中点显示亮色标记，提示变为 "Pinch the opposite corner"；
//   3. 第二个角点：调用 stepFlow → poseFromCorners。
//        成功：用 pose 的 xAxis / normal / zAxis 作为列向量构造旋转，设置 BoardRoot 的世界位置（两点中点）
//              与世界旋转（缩放不改动，保持 1），然后触发 ScanAnimation.startScan()；扫描结束后
//              ScanAnimation.onScanComplete 触发，MainController 的订阅链路与 v1 相同。
//        失败：提示失败原因（含比值），清除标记，回到等待 1 号角。
//   4. "重新对齐"：InputService.onRealign 或 realign() → 隐藏叠加层、取消扫描、清除标记，回到第 1 步。
//   5. InputService.onMessage（如 "No surface found, move closer"）以警告色短暂显示，之后恢复当前步骤提示。
//
// 对外接口：
//   onAligned: PublicApi<AlignmentPose>   对齐成功（含 restore）时触发，在 BoardRoot 位姿已设置、扫描启动之后
//   onRealign: PublicApi<void>            重新对齐开始时触发（供 AnchorService 删除旧锚点）
//   realign()                             程序化重新对齐
//   restore(pose)                         应用已保存位姿（供 AnchorService 恢复）：设置位姿并播放扫描，流程进入 aligned
//   isAligned() / getPose()               当前是否已对齐 / 当前位姿
//
// 场景要求（任务 12.3 接线）：
//   挂在场景中任一节点；input = InputService；boardRoot = BoardRoot；scan = ScanAnimation；
//   overlay = OverlayView（对齐前隐藏）；planeMesh = Plane.mesh；markerMaterial = OverlayMaterial。
//
// 生命周期：onAwake 只绑定事件；订阅、创建节点都在 OnStartEvent 之后。所有 catch 均输出日志。

import Event, { PublicApi } from 'InteractionKit.lspkg/Utils/Event';
import { AlignmentPose, PinchHit, Vec3 } from '../logic/alignment';
import { FlowState, MSG_FIRST, stepFlow } from '../logic/alignmentFlow';
import { getActiveBoard, getBoardDims, subscribeBoardChanged } from './ActiveBoard';
import { InputService } from './input/InputService';
import { OverlayView } from './OverlayView';
import { ScanAnimation } from './ScanAnimation';

const TAG = '[AlignmentController]';

/** Text.size 与世界空间 em 高度（厘米）的换算：em = size / 43.886（同 CompletionBanner） */
const TEXT_SIZE_PER_CM = 43.886;
const TEXT_EM_CM = 0.8;
/** 提示文字渲染顺序：高于叠加层文字（40）与扫描线（50） */
const ORDER_PROMPT = 60;
const ORDER_MARKER = 55;
/** 提示文字相对板子的位置：板子远端（贴图上方）外侧、板面上方，向用户方向后仰（度） */
const PROMPT_GAP_CM = 1.5;
const PROMPT_LIFT_CM = 1.2;
const PROMPT_TILT_DEG = 35;
/** 对齐成功提示与警告消息的显示时长（秒） */
const ALIGNED_SHOW_S = 2.0;
const MESSAGE_SHOW_S = 2.5;
/** 角点标记边长（厘米）与抬高（厘米，沿命中法线） */
const MARKER_SIZE_CM = 0.8;
const MARKER_LIFT_CM = 0.15;

const COLOR_PROMPT = new vec3(1.0, 0.95, 0.45);
const COLOR_FAIL = new vec3(1.0, 0.45, 0.35);
const COLOR_OK = new vec3(0.75, 1.0, 0.85);
const COLOR_OUTLINE = new vec3(0.02, 0.05, 0.08);
const COLOR_MARKER = new vec4(1.0, 0.2, 0.9, 1.0);

/** 由三个两两正交的单位列向量（局部 x、y、z 轴在世界中的方向）构造四元数 */
export function quatFromAxes(x: Vec3, y: Vec3, z: Vec3): quat {
  // 旋转矩阵 R 的列为 x、y、z：m[row][col]
  const m00 = x.x, m01 = y.x, m02 = z.x;
  const m10 = x.y, m11 = y.y, m12 = z.y;
  const m20 = x.z, m21 = y.z, m22 = z.z;
  const tr = m00 + m11 + m22;
  let w: number;
  let qx: number;
  let qy: number;
  let qz: number;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    w = 0.25 * s;
    qx = (m21 - m12) / s;
    qy = (m02 - m20) / s;
    qz = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    w = (m21 - m12) / s;
    qx = 0.25 * s;
    qy = (m01 + m10) / s;
    qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    w = (m02 - m20) / s;
    qx = (m01 + m10) / s;
    qy = 0.25 * s;
    qz = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    w = (m10 - m01) / s;
    qx = (m02 + m20) / s;
    qy = (m12 + m21) / s;
    qz = 0.25 * s;
  }
  const len = Math.sqrt(w * w + qx * qx + qy * qy + qz * qz);
  const k = len > 1e-12 ? 1 / len : 1;
  return new quat(w * k, qx * k, qy * k, qz * k);
}

@component
export class AlignmentController extends BaseScriptComponent {
  @input
  @hint('场景中的 InputService（提供 onCornerPinch / onRealign / onMessage）')
  input: InputService;

  @input
  @hint('BoardRoot：对齐成功后设置其世界位姿，提示文字挂在其下')
  boardRoot: SceneObject;

  @input
  @allowUndefined
  @hint('ScanAnimation：对齐成功后播放扫描线，完成时触发 onScanComplete')
  scan: ScanAnimation;

  @input
  @allowUndefined
  @hint('OverlayRoot 上的 OverlayView：对齐前隐藏')
  overlay: OverlayView;

  @input
  @allowUndefined
  @hint('Assets/Plane.mesh：角点标记用 1×1 厘米平面；留空则不显示标记')
  planeMesh: RenderMesh;

  @input
  @allowUndefined
  @hint('无光照材质（OverlayMaterial），运行时克隆给角点标记；留空则不显示标记')
  markerMaterial: Material;

  @input
  @allowUndefined
  @hint('可选：提示文字字体；留空使用默认字体')
  font: Font;

  @input
  @hint('对齐后沿法线抬高 BoardRoot 的距离（厘米），避免与桌面共面闪烁；默认 0')
  liftCm: number = 0;

  private readonly alignedEvent: Event<AlignmentPose> = new Event<AlignmentPose>();
  readonly onAligned: PublicApi<AlignmentPose> = this.alignedEvent.publicApi();
  private readonly realignEvent: Event<void> = new Event<void>();
  readonly onRealign: PublicApi<void> = this.realignEvent.publicApi();

  private flow: FlowState = { kind: 'await_first' };
  private widthMm: number = 0;
  private heightMm: number = 0;
  private ready: boolean = false;

  private promptObj: SceneObject | null = null;
  private promptText: Text | null = null;
  /** 临时消息（失败 / 警告 / 已对齐）剩余秒数；<= 0 时显示当前步骤提示 */
  private messageLeftS: number = 0;
  private markers: SceneObject[] = [];
  private markerMats: Material[] = [];

  onAwake(): void {
    // onAwake 只绑定事件，不访问其它组件
    this.createEvent('OnStartEvent').bind(() => this.onStart());
    this.createEvent('UpdateEvent').bind(() => this.onUpdate());
  }

  // ---------- 启动 ----------

  private onStart(): void {
    if (isNull(this.input) || isNull(this.boardRoot)) {
      print(TAG + ' 错误：input 或 boardRoot 未连接，对齐流程不可用');
      return;
    }
    try {
      const d = getBoardDims(getActiveBoard());
      this.widthMm = d.widthMm;
      this.heightMm = d.heightMm;
    } catch (e) {
      print(TAG + ' 错误：读取板子宽高失败，对齐流程不可用：' + String(e));
      return;
    }
    if (isNull(this.scan)) {
      print(TAG + ' 警告：scan 未连接，对齐成功后不会播放扫描，也不会触发 onScanComplete');
    }
    try {
      this.createPrompt();
      this.createMarkers();
    } catch (e) {
      print(TAG + ' 错误：创建提示或标记失败：' + String(e));
    }

    if (!isNull(this.overlay)) this.overlay.setVisible(false);

    this.input.onCornerPinch.add((hit: PinchHit) => this.guard('onCornerPinch', () => this.handlePinch(hit)));
    this.input.onRealign.add(() => this.guard('onRealign', () => this.realign()));
    this.input.onMessage.add((msg: string) => this.guard('onMessage', () => this.showMessage(msg, COLOR_FAIL, MESSAGE_SHOW_S)));

    this.ready = true;
    this.refreshPrompt();
    // 运行时换板：刷新板面尺寸并回到等待 1 号角（不触发 onRealign，不清除任何已保存位姿）
    subscribeBoardChanged(() => this.guard('onBoardChanged', () => this.resetForBoardChange()));
    print(TAG + ' 就绪：板面 ' + this.widthMm + ' × ' + this.heightMm + ' mm，输入模式 ' + this.input.mode);
  }

  private guard(name: string, fn: () => void): void {
    try {
      fn();
    } catch (e) {
      print(TAG + ' 错误：' + name + ' 处理失败：' + String(e));
    }
  }

  // ---------- 公开接口 ----------

  isAligned(): boolean {
    return this.flow.kind === 'aligned';
  }

  getPose(): AlignmentPose | null {
    return this.flow.kind === 'aligned' ? this.flow.pose : null;
  }

  /** 重新对齐：隐藏叠加层、取消扫描、清除标记，回到等待 1 号角 */
  realign(): void {
    if (!this.ready) return;
    const r = stepFlow(this.flow, { type: 'realign' }, this.widthMm, this.heightMm);
    this.flow = r.state;
    this.clearMarkers();
    if (!isNull(this.scan)) this.scan.resetToIdle();
    if (!isNull(this.overlay)) this.overlay.setVisible(false);
    this.messageLeftS = 0;
    this.refreshPrompt();
    print(TAG + ' 重新对齐：' + r.message);
    this.invokeSafe('onRealign', () => this.realignEvent.invoke());
  }

  /** 换板：更新板面宽高与提示位置，清除标记并重置对齐流程，叠加层与扫描回到隐藏 / idle；不触发 onRealign */
  private resetForBoardChange(): void {
    if (!this.ready) return;
    const d = getBoardDims(getActiveBoard());
    this.widthMm = d.widthMm;
    this.heightMm = d.heightMm;
    if (this.promptObj !== null) {
      const half = this.heightMm / 20;
      this.promptObj.getTransform().setLocalPosition(new vec3(0, PROMPT_LIFT_CM, -(half + PROMPT_GAP_CM)));
    }
    const r = stepFlow(this.flow, { type: 'realign' }, this.widthMm, this.heightMm);
    this.flow = r.state;
    this.clearMarkers();
    if (!isNull(this.scan)) this.scan.resetToIdle();
    if (!isNull(this.overlay)) this.overlay.setVisible(false);
    this.messageLeftS = 0;
    this.refreshPrompt();
    print(TAG + ' 已切换板子：板面 ' + this.widthMm + ' × ' + this.heightMm + ' mm，请重新对齐');
  }

  /** 应用已保存的位姿（AnchorService 恢复用）：设置 BoardRoot 位姿并播放扫描，流程进入 aligned */
  restore(pose: AlignmentPose): void {
    if (!this.ready) return;
    const r = stepFlow(this.flow, { type: 'restore', pose }, this.widthMm, this.heightMm);
    this.flow = r.state;
    this.clearMarkers();
    this.applyAligned(pose, '已恢复位姿');
  }

  // ---------- 内部：事件处理 ----------

  private handlePinch(hit: PinchHit): void {
    if (!this.ready) return;
    const before = this.flow;
    const r = stepFlow(before, { type: 'pinch', hit }, this.widthMm, this.heightMm);
    this.flow = r.state;

    if (before.kind === 'aligned') return; // 已对齐：忽略捏合，需先重新对齐

    if (r.state.kind === 'await_second') {
      this.clearMarkers();
      this.placeMarker(hit);
      this.messageLeftS = 0;
      this.refreshPrompt();
      print(TAG + ' 已记录 1 号角，等待对角');
    } else if (r.state.kind === 'aligned') {
      this.clearMarkers();
      this.applyAligned(r.state.pose, '对齐成功');
    } else {
      // 失败：stepFlow 已回到 await_first，提示含原因与比值
      this.clearMarkers();
      this.showMessage(r.message, COLOR_FAIL, MESSAGE_SHOW_S + 1.5);
      print(TAG + ' 对齐失败：' + (r.failure !== undefined ? r.failure : 'unknown') + '；' + r.message);
    }
  }

  /** 设置 BoardRoot 位姿并播放扫描，触发 onAligned */
  private applyAligned(pose: AlignmentPose, why: string): void {
    const t = this.boardRoot.getTransform();
    const c = pose.center;
    const n = pose.normal;
    t.setWorldPosition(new vec3(c.x + n.x * this.liftCm, c.y + n.y * this.liftCm, c.z + n.z * this.liftCm));
    t.setWorldRotation(quatFromAxes(pose.xAxis, pose.normal, pose.zAxis));
    this.showMessage('Board aligned', COLOR_OK, ALIGNED_SHOW_S);
    print(
      TAG + ' ' + why + '：中心 (' + c.x.toFixed(2) + ', ' + c.y.toFixed(2) + ', ' + c.z.toFixed(2) +
        ') cm，比值 ' + pose.ratio.toFixed(3),
    );
    if (!isNull(this.scan)) {
      this.scan.resetToIdle();
      this.scan.startScan();
    }
    this.invokeSafe('onAligned', () => this.alignedEvent.invoke(pose));
  }

  private invokeSafe(name: string, fn: () => void): void {
    try {
      fn();
    } catch (e) {
      print(TAG + ' 错误：' + name + ' 订阅者抛出异常：' + String(e));
    }
  }

  // ---------- 内部：提示文字 ----------

  private createPrompt(): void {
    const obj = global.scene.createSceneObject('AlignmentPrompt');
    obj.setParent(this.boardRoot);
    const half = this.heightMm / 20; // 板高一半（厘米）
    const tr = obj.getTransform();
    tr.setLocalPosition(new vec3(0, PROMPT_LIFT_CM, -(half + PROMPT_GAP_CM)));
    tr.setLocalRotation(quat.angleAxis((-PROMPT_TILT_DEG * Math.PI) / 180, new vec3(1, 0, 0)));
    const text = obj.createComponent('Component.Text');
    if (!isNull(this.font)) text.font = this.font;
    text.size = TEXT_EM_CM * TEXT_SIZE_PER_CM;
    text.layoutRect = Rect.create(-8, 8, -1, 1);
    text.horizontalAlignment = HorizontalAlignment.Center;
    text.verticalAlignment = VerticalAlignment.Center;
    text.horizontalOverflow = HorizontalOverflow.Overflow;
    text.verticalOverflow = VerticalOverflow.Overflow;
    text.depthTest = true;
    text.twoSided = true;
    text.weight = 700;
    text.outlineSettings.enabled = true;
    text.outlineSettings.size = 0.35;
    text.setRenderOrder(ORDER_PROMPT);
    this.promptObj = obj;
    this.promptText = text;
  }

  private setPrompt(s: string, color: vec3): void {
    if (this.promptText === null || this.promptObj === null) return;
    this.promptText.text = s;
    this.promptText.textFill.color = new vec4(color.x, color.y, color.z, 1);
    this.promptText.outlineSettings.fill.color = new vec4(COLOR_OUTLINE.x, COLOR_OUTLINE.y, COLOR_OUTLINE.z, 1);
    this.promptObj.enabled = s.length > 0;
  }

  /** 显示临时消息；到时间后恢复当前步骤提示（已对齐时隐藏提示） */
  private showMessage(msg: string, color: vec3, seconds: number): void {
    this.setPrompt(msg, color);
    this.messageLeftS = seconds;
  }

  /** 按当前流程状态显示提示 */
  private refreshPrompt(): void {
    switch (this.flow.kind) {
      case 'await_first':
        this.setPrompt(MSG_FIRST, COLOR_PROMPT);
        break;
      case 'await_second':
        this.setPrompt('Pinch the opposite corner', COLOR_PROMPT);
        break;
      default:
        this.setPrompt('', COLOR_PROMPT);
        break;
    }
  }

  private onUpdate(): void {
    if (!this.ready || this.messageLeftS <= 0) return;
    this.messageLeftS -= Math.min(0.1, getDeltaTime());
    if (this.messageLeftS <= 0) {
      this.messageLeftS = 0;
      this.refreshPrompt();
    }
  }

  // ---------- 内部：角点标记 ----------

  private createMarkers(): void {
    if (isNull(this.planeMesh) || isNull(this.markerMaterial)) {
      print(TAG + ' 警告：planeMesh 或 markerMaterial 未连接，不显示角点标记');
    }
  }

  /** 在命中点放置亮色方形标记（贴在命中面上，沿法线略抬高） */
  private placeMarker(hit: PinchHit): void {
    if (isNull(this.planeMesh) || isNull(this.markerMaterial)) return;
    try {
      const n = this.unit(hit.normal);
      // 构造以 n 为 y 轴的任意正交基
      const ref: Vec3 = Math.abs(n.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
      const xa = this.unit(this.cross(ref, n));
      const za = this.cross(xa, n);
      const obj = global.scene.createSceneObject('AlignmentMarker');
      const visual = obj.createComponent('Component.RenderMeshVisual');
      visual.mesh = this.planeMesh;
      const mat = this.markerMaterial.clone();
      mat.mainPass.baseColor = COLOR_MARKER;
      visual.mainMaterial = mat;
      visual.setRenderOrder(ORDER_MARKER);
      const tr = obj.getTransform();
      tr.setWorldPosition(
        new vec3(
          hit.point.x + n.x * MARKER_LIFT_CM,
          hit.point.y + n.y * MARKER_LIFT_CM,
          hit.point.z + n.z * MARKER_LIFT_CM,
        ),
      );
      tr.setWorldRotation(quatFromAxes(xa, n, za));
      tr.setWorldScale(new vec3(MARKER_SIZE_CM, 1, MARKER_SIZE_CM));
      this.markers.push(obj);
      this.markerMats.push(mat);
    } catch (e) {
      print(TAG + ' 错误：创建角点标记失败：' + String(e));
    }
  }

  private clearMarkers(): void {
    for (const m of this.markers) {
      try {
        if (!isNull(m)) m.destroy();
      } catch (e) {
        print(TAG + ' 错误：销毁角点标记失败：' + String(e));
      }
    }
    this.markers = [];
    this.markerMats = [];
  }

  private unit(a: Vec3): Vec3 {
    const l = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
    if (!(l > 1e-9)) return { x: 0, y: 1, z: 0 };
    return { x: a.x / l, y: a.y / l, z: a.z / l };
  }

  private cross(a: Vec3, b: Vec3): Vec3 {
    return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
  }
}
