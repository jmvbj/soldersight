// OverlayView：板面叠加层（焊盘高亮、元件数值、极性线框与箭头、半透明遮罩）
// 对应需求 3.5、3.6、3.7、3.8、9.1~9.6，视觉决定以 devpost/design-brief.md 为准：
//   - 不显示位号，只显示数值，压在焊盘上（密集区域允许小幅避让，并画细引线指回元件）；
//   - 有极性或不规则元件（有 polarity 字段）画线框 + 方向箭头，箭头由元件中心指向 pin1；
//   - 方案 B：每个元件盖一层半透明暗色遮罩（按焊盘包围盒），元件完成时闪绿，
//     然后该元件的高亮、数值、线框和遮罩一起淡出，全部完成后板面无任何虚拟元素；
//   - 待焊黄 / 当前目标青 / 完成闪绿 三色互不相同；新手模式下非当前分组变暗；
//   - U13 以焊盘数据为准，作为当前目标时放大一档。
//
// 场景要求：本脚本挂在 BoardRoot 的子节点（建议命名 OverlayRoot）上，BoardRoot 不缩放、
// 原点为板子中心、单位厘米，+X 指向贴图右侧，+Z 指向贴图下方（v 增大方向），+Y 为板面法线。
// 所有叠加物都建在本脚本所在节点之下，因此用板面局部坐标即可，无需再换算世界坐标。
//
// 对外接口（供任务 7.1 的 MainController 调用）：
//   initialize(board)     用板子数据建立全部叠加物（调试模式下由本脚本自动调用）
//   render(state)         按步骤状态刷新显示
//   onPadCompleted(key)   焊盘完成事件（key = padKey），立即触发该焊盘闪绿
//   setVisible(visible)   整体显示或隐藏（扫描动画前隐藏）
//   isReady()             是否已建好叠加物
//   beginReveal()         进入逐个点亮模式：所有元件先隐藏（任务 6.3 的扫描动画使用）
//   revealComponent(ref)  点亮一个元件（遮罩、焊盘、数值、线框一起出现）
//   endReveal()           结束逐个点亮模式：显示全部尚未完成淡出的元件
//   逐个点亮相关接口只切换元件根节点的启用状态，不改动颜色、遮罩与淡出逻辑。
//
// 生命周期：onAwake 只创建事件；所有建节点、读数据的工作放在 OnStartEvent 之后。

import { Board, Component as BoardComponent, PadRef, StepState } from '../logic/types';
import { BoardRepository } from '../logic/repository';
import { createState, padKey, visiblePads } from '../logic/stepController';
import { getActiveBoard, getBoardDims } from './ActiveBoard';

// ---------- 常量（单位：厘米，除非另有说明） ----------

/** Text.size 与世界空间 em 高度（厘米）的换算：em = size / 43.886 */
const TEXT_SIZE_PER_CM = 43.886;

/** 各层相对板面的抬高，避免与贴图重叠闪烁 */
const LIFT_MASK = 0.02;
const LIFT_PAD = 0.04;
const LIFT_LINE = 0.06;
const LIFT_TEXT = 0.1;
/** 渲染顺序：遮罩 < 焊盘高亮 < 线框箭头 < 文字 */
const ORDER_MASK = 10;
const ORDER_PAD = 20;
const ORDER_LINE = 30;
const ORDER_TEXT = 40;

/** 三色互不相同：待焊黄、当前目标青、完成闪绿；线框与引线为白 */
const COLOR_PENDING = new vec3(1.0, 0.85, 0.12);
const COLOR_CURRENT = new vec3(0.1, 0.95, 1.0);
const COLOR_DONE = new vec3(0.2, 1.0, 0.35);
const COLOR_MASK = new vec3(0.04, 0.05, 0.09);
const COLOR_LINE = new vec3(1.0, 1.0, 1.0);
const COLOR_TEXT = new vec3(0.97, 0.98, 1.0);

/** 各元素的目标透明度 */
const ALPHA_MASK = 0.6;
const ALPHA_PAD_PENDING = 0.55;
const ALPHA_PAD_DIM = 0.14;
const ALPHA_PAD_CURRENT = 0.95;
const ALPHA_PAD_FLASH = 0.95;
const ALPHA_LINE = 0.9;
const ALPHA_DIM_FACTOR = 0.3;

/** 动画时长（秒） */
const FLASH_PAD_S = 0.45;
const FLASH_COMP_S = 0.55;
const FADE_COMP_S = 0.75;
/** 透明度缓动速率（每秒） */
const EASE_RATE = 14;

/** 线框与箭头线宽（厘米，约 0.25 毫米） */
const LINE_W = 0.025;
/** 遮罩在焊盘包围盒基础上外扩的距离（厘米） */
const MASK_MARGIN = 0.07;
/** 线框在焊盘包围盒基础上外扩的距离（厘米） */
const OUTLINE_MARGIN = 0.025;

/** 当前目标放大倍数：普通元件的标签，以及 U13 的焊盘与标签（放大一档） */
const CURRENT_LABEL_SCALE = 1.25;
const U13_LABEL_SCALE = 1.6;
const U13_PAD_SCALE = 1.35;
const U13_REF = 'U13';

// ---------- 小工具 ----------

interface Box {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  owner: string;
}

function boxesOverlap(a: Box, b: Box, margin: number): boolean {
  return a.x0 < b.x1 + margin && a.x1 > b.x0 - margin && a.z0 < b.z1 + margin && a.z1 > b.z0 - margin;
}

/**
 * 板面上显示的数值文字：只显示数值，不显示位号。
 * 过长的型号会糊成一片，故做最小缩写：测试点显示 "TP"；型号中 "_" 之后的料号编码省略。
 */
function displayValue(c: BoardComponent): string {
  if (c.type === 'testpoint') return 'TP';
  const i = c.value.indexOf('_');
  return i > 0 ? c.value.substring(0, i) : c.value;
}

// ---------- 叠加元素：矩形片（Plane 网格） ----------

/** 一个贴在板面上的有色矩形，可缓动透明度；alpha 接近 0 时自动停用节点 */
class Quad {
  readonly obj: SceneObject;
  private readonly mat: Material;
  private readonly baseScale: vec3;
  private color: vec3 = new vec3(1, 1, 1);
  private alpha: number = 0;
  private target: number = 0;
  private pushedAlpha: number = -1;
  private pushedColor: vec3 = new vec3(-1, -1, -1);
  private scaleMul: number = 1;

  constructor(
    parent: SceneObject,
    mesh: RenderMesh,
    baseMaterial: Material,
    name: string,
    cx: number,
    lift: number,
    cz: number,
    w: number,
    h: number,
    rotY: number,
    renderOrder: number,
  ) {
    this.obj = global.scene.createSceneObject(name);
    this.obj.setParent(parent);
    const t = this.obj.getTransform();
    t.setLocalPosition(new vec3(cx, lift, cz));
    t.setLocalRotation(quat.angleAxis(rotY, vec3.up()));
    this.baseScale = new vec3(w, 1, h);
    t.setLocalScale(this.baseScale);
    const visual = this.obj.createComponent('Component.RenderMeshVisual');
    visual.mesh = mesh;
    this.mat = baseMaterial.clone();
    visual.mainMaterial = this.mat;
    visual.setRenderOrder(renderOrder);
    this.obj.enabled = false;
  }

  /** 设置目标颜色与透明度；颜色立即生效，透明度由 step 缓动 */
  setStyle(color: vec3, alpha: number): void {
    this.color = color;
    this.target = alpha;
  }

  setScaleMul(m: number): void {
    if (m === this.scaleMul) return;
    this.scaleMul = m;
    this.obj.getTransform().setLocalScale(new vec3(this.baseScale.x * m, 1, this.baseScale.z * m));
  }

  step(dt: number): void {
    const k = Math.min(1, dt * EASE_RATE);
    this.alpha += (this.target - this.alpha) * k;
    if (Math.abs(this.target - this.alpha) < 0.004) this.alpha = this.target;
    const visible = this.alpha > 0.003;
    if (this.obj.enabled !== visible) this.obj.enabled = visible;
    if (!visible) return;
    const c = this.color;
    const pc = this.pushedColor;
    if (this.alpha !== this.pushedAlpha || c.x !== pc.x || c.y !== pc.y || c.z !== pc.z) {
      this.mat.mainPass.baseColor = new vec4(c.x, c.y, c.z, this.alpha);
      this.pushedAlpha = this.alpha;
      this.pushedColor = c;
    }
  }

  /** 只读：当前目标透明度（供 LEAF 场景断言） */
  getTargetAlpha(): number {
    return this.target;
  }

  /** 立即归零（元件淡出结束或重置时用） */
  hideNow(): void {
    this.alpha = 0;
    this.target = 0;
    this.obj.enabled = false;
  }
}

// ---------- 叠加元素：数值文字 ----------

class Label {
  readonly obj: SceneObject;
  private readonly text: Text;
  private color: vec3 = COLOR_TEXT;
  private alpha: number = 0;
  private target: number = 0;
  private pushedAlpha: number = -1;
  private pushedColor: vec3 = new vec3(-1, -1, -1);
  private pushedEm: number = -1;

  constructor(parent: SceneObject, name: string, value: string, x: number, z: number, font: Font | null) {
    this.obj = global.scene.createSceneObject(name);
    this.obj.setParent(parent);
    const t = this.obj.getTransform();
    t.setLocalPosition(new vec3(x, LIFT_TEXT, z));
    // 绕 X 轴转 -90°：文字法线朝 +Y，文字“上”朝 -Z（贴图上方），从板子上方俯视时正向可读
    t.setLocalRotation(quat.fromEulerAngles(-Math.PI / 2, 0, 0));
    this.text = this.obj.createComponent('Component.Text');
    this.text.text = value;
    if (font !== null && !isNull(font)) {
      this.text.font = font;
    }
    this.text.layoutRect = Rect.create(-1.2, 1.2, -0.4, 0.4);
    this.text.horizontalOverflow = HorizontalOverflow.Overflow;
    this.text.verticalOverflow = VerticalOverflow.Overflow;
    this.text.depthTest = true;
    this.text.twoSided = true;
    this.text.weight = 700;
    this.text.outlineSettings.enabled = true;
    this.text.outlineSettings.size = 0.35;
    this.text.setRenderOrder(ORDER_TEXT);
    this.obj.enabled = false;
  }

  setStyle(color: vec3, alpha: number): void {
    this.color = color;
    this.target = alpha;
  }

  /** 只读：标签文字与目标透明度（供 LEAF 场景断言） */
  getText(): string {
    return this.text.text;
  }

  getTargetAlpha(): number {
    return this.target;
  }

  /** 以厘米设置 em 高度 */
  setEm(emCm: number): void {
    if (Math.abs(emCm - this.pushedEm) < 0.0005) return;
    this.pushedEm = emCm;
    this.text.size = emCm * TEXT_SIZE_PER_CM;
  }

  step(dt: number): void {
    const k = Math.min(1, dt * EASE_RATE);
    this.alpha += (this.target - this.alpha) * k;
    if (Math.abs(this.target - this.alpha) < 0.004) this.alpha = this.target;
    const visible = this.alpha > 0.003;
    if (this.obj.enabled !== visible) this.obj.enabled = visible;
    if (!visible) return;
    const c = this.color;
    const pc = this.pushedColor;
    if (this.alpha !== this.pushedAlpha || c.x !== pc.x || c.y !== pc.y || c.z !== pc.z) {
      this.text.textFill.color = new vec4(c.x, c.y, c.z, this.alpha);
      this.text.outlineSettings.fill.color = new vec4(0.02, 0.03, 0.06, this.alpha);
      this.pushedAlpha = this.alpha;
      this.pushedColor = c;
    }
  }

  hideNow(): void {
    this.alpha = 0;
    this.target = 0;
    this.obj.enabled = false;
  }
}

// ---------- 每个焊盘 / 元件的可视对象 ----------

interface PadVis {
  id: string;
  key: string;
  quad: Quad;
  /** 本焊盘闪绿的剩余时间，0 表示未在闪 */
  flashT: number;
  /** 上一次已知的完成状态，用于检测“刚刚完成” */
  wasDone: boolean;
}

type Phase = 'active' | 'flash' | 'fade' | 'gone';

/** 只读查询返回的单元件显示信息（供 LEAF 场景断言） */
export interface OverlayComponentInfo {
  ref: string;
  shown: boolean;
  phase: Phase;
  /** 板面上显示的数值文字（不含位号） */
  label: string;
  labelAlpha: number;
  /** 线框 + 箭头 + 引线的矩形片数量（有线框箭头的元件 > 0） */
  lineCount: number;
  /** 焊盘号，与 padAlphas 一一对应 */
  padIds: string[];
  /** 各焊盘高亮片的目标透明度 */
  padAlphas: number[];
  maskAlpha: number;
}

interface CompVis {
  comp: BoardComponent;
  root: SceneObject;
  mask: Quad;
  pads: PadVis[];
  label: Label;
  /** 线框、箭头、引线（统一随元件的显示程度变化） */
  lines: Quad[];
  phase: Phase;
  phaseT: number;
  /** 淡出系数 1 → 0 */
  fade: number;
  /** 基础 em 高度（厘米） */
  em: number;
}

@component
export class OverlayView extends BaseScriptComponent {
  @input
  @hint('Assets/Plane.mesh：1×1 厘米的平面网格，用于所有矩形片')
  planeMesh: RenderMesh;

  @input
  @hint('OverlayMaterial：无光照、Normal 混合、depthWrite 关闭的材质，运行时为每个矩形片克隆')
  overlayMaterial: Material;

  @input
  @allowUndefined
  @hint('数值文字字体；留空使用默认字体')
  labelFont: Font;

  @input
  @hint('数值文字的 em 高度（厘米）。简报默认约 0.5，可按截图调整')
  labelEmCm: number = 0.32;

  @input
  @hint('调试：启动后自动用 board_data 建立叠加层并渲染（任务 7.1 接入 MainController 后关闭）')
  debugAutoInit: boolean = true;

  @input
  @hint('调试：以老手模式渲染（显示全部焊盘）')
  debugExpertMode: boolean = false;

  @input
  @hint('调试：每隔数秒自动完成一个焊盘，用于检查闪绿与淡出')
  debugAutoPlay: boolean = false;

  @input
  @hint('调试：自动完成的间隔（秒）')
  debugIntervalS: number = 1.2;

  @input
  @hint('调试：启动时先预完成多少个焊盘（用于截图检查部分完成状态）')
  debugPreComplete: number = 0;

  /** 当前板子的宽高（厘米），initialize 时由 Board_Data 设置 */
  private boardWcm: number = 0;
  private boardHcm: number = 0;
  private root: SceneObject | null = null;
  private comps: CompVis[] = [];
  private byKey: Map<string, PadVis> = new Map();
  private state: StepState | null = null;
  private visibleKeys: Set<string> = new Set();
  private pendingState: StepState | null = null;
  private started: boolean = false;
  private shown: boolean = true;
  /** 逐个点亮模式开关：开启时元件根节点默认隐藏，由 revealComponent 打开 */
  private revealGate: boolean = false;
  private clock: number = 0;
  private debugTimer: number = 0;
  private debugState: StepState | null = null;

  onAwake(): void {
    // onAwake 只绑定事件，不访问其它组件
    this.createEvent('OnStartEvent').bind(() => this.onStart());
    this.createEvent('UpdateEvent').bind(() => this.onUpdate());
  }

  private onStart(): void {
    this.started = true;
    if (isNull(this.planeMesh) || isNull(this.overlayMaterial)) {
      print('[OverlayView] 错误：planeMesh 或 overlayMaterial 未连接');
      return;
    }
    if (this.debugAutoInit) {
      this.runDebugInit();
    } else if (this.pendingState !== null && this.comps.length > 0) {
      this.render(this.pendingState);
    }
  }

  // ---------- 公开接口 ----------

  /** 是否已用板子数据建好叠加物 */
  isReady(): boolean {
    return this.comps.length > 0;
  }

  /** 用板子数据建立全部叠加物；重复调用会先清掉旧的 */
  initialize(board: Board): void {
    if (isNull(this.planeMesh) || isNull(this.overlayMaterial)) {
      print('[OverlayView] 错误：planeMesh 或 overlayMaterial 未连接，无法初始化');
      return;
    }
    try {
      BoardRepository.fromObject('board_data.ts', board, { logger: (m) => print(m) });
    } catch (e) {
      print('[OverlayView] 错误：板子数据校验失败，不绘制叠加层：' + String(e));
      return;
    }
    try {
      const d = getBoardDims(board);
      this.boardWcm = d.widthCm;
      this.boardHcm = d.heightCm;
    } catch (e) {
      print('[OverlayView] 错误：板子宽高不合法，不绘制叠加层：' + String(e));
      return;
    }
    print('[OverlayView] 叠加层尺寸 ' + this.boardWcm + ' × ' + this.boardHcm + ' cm');
    this.clearAll();
    this.buildAll(board);
    this.root!.enabled = this.shown;
    if (this.revealGate) {
      for (const cv of this.comps) cv.root.enabled = false;
    }
    if (this.pendingState !== null) {
      const s = this.pendingState;
      this.pendingState = null;
      this.render(s);
    }
  }

  /** 按步骤状态刷新；叠加层尚未建好时先暂存 */
  render(state: StepState): void {
    if (this.comps.length === 0) {
      this.pendingState = state;
      return;
    }
    this.state = state;
    const vis = new Set<string>();
    for (const p of visiblePads(state)) vis.add(padKey(p));
    this.visibleKeys = vis;

    for (const cv of this.comps) {
      let allDone = true;
      for (const pv of cv.pads) {
        const isDone = state.done.has(pv.key);
        if (isDone && !pv.wasDone) pv.flashT = FLASH_PAD_S;
        if (!isDone) {
          pv.flashT = 0;
          allDone = false;
        }
        pv.wasDone = isDone;
      }
      if (allDone && cv.phase === 'active') {
        cv.phase = 'flash';
        cv.phaseT = 0;
      } else if (!allDone && cv.phase !== 'active') {
        // 状态回退（例如调试重置）：恢复为正常显示
        cv.phase = 'active';
        cv.phaseT = 0;
        cv.fade = 1;
        cv.root.enabled = !this.revealGate;
      }
    }
  }

  /** 焊盘完成事件：让该焊盘立即闪绿；元件整体完成由 render 检测 */
  onPadCompleted(key: string): void {
    const pv = this.byKey.get(key);
    if (pv === undefined) {
      print('[OverlayView] 警告：onPadCompleted 收到未知焊盘 ' + key);
      return;
    }
    if (!pv.wasDone) {
      pv.wasDone = true;
      pv.flashT = FLASH_PAD_S;
    }
  }

  /** 整体显示或隐藏 */
  setVisible(visible: boolean): void {
    this.shown = visible;
    if (this.root !== null) this.root.enabled = visible;
  }

  /** 进入逐个点亮模式：已建好的元件全部先隐藏，之后由 revealComponent 逐个点亮 */
  beginReveal(): void {
    this.revealGate = true;
    for (const cv of this.comps) cv.root.enabled = false;
  }

  /** 点亮一个元件；未知位号输出警告，已完成淡出的元件不会被重新显示 */
  revealComponent(ref: string): void {
    const cv = this.comps.find((c) => c.comp.ref === ref);
    if (cv === undefined) {
      print('[OverlayView] 警告：revealComponent 收到未知元件 ' + ref);
      return;
    }
    if (cv.phase === 'gone') return;
    cv.root.enabled = true;
  }

  /** 结束逐个点亮模式：显示全部尚未完成淡出的元件 */
  endReveal(): void {
    this.revealGate = false;
    for (const cv of this.comps) {
      if (cv.phase !== 'gone') cv.root.enabled = true;
    }
  }

  // ---------- 只读查询（供 LEAF 场景断言，不改变任何状态） ----------

  /** 叠加层整体是否显示，且尚未淡出完毕的元件数量；叠加层隐藏时为 0 */
  getShownComponentCount(): number {
    if (!this.shown) return 0;
    let n = 0;
    for (const cv of this.comps) {
      if (cv.phase !== 'gone' && cv.root.enabled) n++;
    }
    return n;
  }

  /** 单个元件的显示信息；未知位号返回 null */
  getComponentInfo(ref: string): OverlayComponentInfo | null {
    const cv = this.comps.find((c) => c.comp.ref === ref);
    if (cv === undefined) return null;
    return {
      ref,
      shown: this.shown && cv.phase !== 'gone' && cv.root.enabled,
      phase: cv.phase,
      label: cv.label.getText(),
      labelAlpha: cv.label.getTargetAlpha(),
      lineCount: cv.lines.length,
      padIds: cv.pads.map((p) => p.id),
      padAlphas: cv.pads.map((p) => p.quad.getTargetAlpha()),
      maskAlpha: cv.mask.getTargetAlpha(),
    };
  }

  /** 全部元件位号（按建立顺序） */
  getComponentRefs(): string[] {
    return this.comps.map((c) => c.comp.ref);
  }

  // ---------- 构建 ----------

  /** 板面 u → 局部 X（厘米）：宽度方向，原点在板子中心 */
  private uToX(u: number): number {
    return (u - 0.5) * this.boardWcm;
  }

  /** 板面 v → 局部 Z（厘米）：高度方向，原点在板子中心 */
  private vToZ(v: number): number {
    return (v - 0.5) * this.boardHcm;
  }

  private clearAll(): void {
    if (this.root !== null) {
      this.root.destroy();
    }
    this.comps = [];
    this.byKey = new Map();
    this.state = null;
    this.root = global.scene.createSceneObject('OverlayContent');
    this.root.setParent(this.getSceneObject());
  }

  private mkQuad(
    parent: SceneObject,
    name: string,
    cx: number,
    lift: number,
    cz: number,
    w: number,
    h: number,
    rotY: number,
    order: number,
  ): Quad {
    return new Quad(parent, this.planeMesh, this.overlayMaterial, name, cx, lift, cz, w, h, rotY, order);
  }

  /** 画一条线段（板面坐标，厘米） */
  private mkLine(parent: SceneObject, name: string, x0: number, z0: number, x1: number, z1: number): Quad {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.sqrt(dx * dx + dz * dz);
    const ang = Math.atan2(dz, dx);
    // 绕 Y 轴转 φ 会把 +X 转到 (cosφ, 0, -sinφ)，要对准 (cosθ, 0, sinθ) 需取 φ = -θ
    return this.mkQuad(parent, name, (x0 + x1) / 2, LIFT_LINE, (z0 + z1) / 2, len + LINE_W, LINE_W, -ang, ORDER_LINE);
  }

  private buildAll(board: Board): void {
    const root = this.root!;
    // 先算每个元件的焊盘包围盒与标签尺寸，再统一做标签避让
    const infos = board.components.map((c) => this.measure(c));
    const padBoxes: Box[] = [];
    for (const info of infos) {
      for (const b of info.padBoxes) padBoxes.push(b);
    }
    const placed: Box[] = [];
    // 优先级：有极性的与 U13 先占位，其余按原顺序
    const order = infos
      .map((info, i) => ({ info, i }))
      .sort((a, b) => this.priority(a.info.comp) - this.priority(b.info.comp) || a.i - b.i);
    for (const { info } of order) {
      info.labelPos = this.placeLabel(info, placed, padBoxes);
      placed.push(this.labelBox(info.labelPos.x, info.labelPos.z, info.labelW, info.labelH, info.comp.ref));
    }

    for (const info of infos) {
      this.buildComponent(root, info);
    }
  }

  /** 是否画线框与箭头：有极性字段，或为 connector / U13 */
  private hasOutline(c: BoardComponent): boolean {
    return c.polarity !== undefined || c.type === 'connector' || c.ref === U13_REF;
  }

  private priority(c: BoardComponent): number {
    if (c.ref === U13_REF) return 0;
    if (c.polarity !== undefined) return 1;
    return 2;
  }

  private measure(c: BoardComponent): CompInfo {
    const padBoxes: Box[] = [];
    let x0 = 1e9;
    let x1 = -1e9;
    let z0 = 1e9;
    let z1 = -1e9;
    for (const p of c.pads) {
      const cx = this.uToX(p.u);
      const cz = this.vToZ(p.v);
      const hw = p.w_mm / 20;
      const hh = p.h_mm / 20;
      padBoxes.push({ x0: cx - hw, x1: cx + hw, z0: cz - hh, z1: cz + hh, owner: c.ref });
      x0 = Math.min(x0, cx - hw);
      x1 = Math.max(x1, cx + hw);
      z0 = Math.min(z0, cz - hh);
      z1 = Math.max(z1, cz + hh);
    }
    const em = this.labelEmCm;
    const w = Math.max(1, displayValue(c).length) * 0.58 * em;
    const h = 0.8 * em;
    return {
      comp: c,
      bbox: { x0, x1, z0, z1, owner: c.ref },
      padBoxes,
      labelW: w,
      labelH: h,
      labelPos: { x: this.uToX(c.center.u), z: this.vToZ(c.center.v) },
    };
  }

  private labelBox(x: number, z: number, w: number, h: number, owner: string): Box {
    return { x0: x - w / 2, x1: x + w / 2, z0: z - h / 2, z1: z + h / 2, owner };
  }

  /** 为标签选位置：先用理想位置，冲突时按圈层向外找最近的不冲突位置 */
  private placeLabel(info: CompInfo, placed: Box[], padBoxes: Box[]): { x: number; z: number } {
    const c = info.comp;
    let px = this.uToX(c.center.u);
    let pz = this.vToZ(c.center.v);
    if (c.polarity !== undefined && c.ref !== U13_REF) {
      // 有线框箭头的元件：数值放在线框下方，避免压住箭头
      pz = info.bbox.z1 + OUTLINE_MARGIN + info.labelH * 0.6;
    }
    const step = Math.max(0.05, info.labelH * 0.4);
    const dirs: number[][] = [
      [0, -1],
      [0, 1],
      [1, 0],
      [-1, 0],
      [1, -1],
      [-1, -1],
      [1, 1],
      [-1, 1],
    ];
    const halfW = this.boardWcm / 2;
    const halfH = this.boardHcm / 2;
    const fits = (x: number, z: number, avoidPads: boolean): boolean => {
      const b = this.labelBox(x, z, info.labelW, info.labelH, c.ref);
      if (b.x0 < -halfW || b.x1 > halfW || b.z0 < -halfH || b.z1 > halfH) return false;
      for (const o of placed) {
        if (boxesOverlap(b, o, 0.01)) return false;
      }
      if (avoidPads) {
        for (const pb of padBoxes) {
          if (pb.owner !== c.ref && boxesOverlap(b, pb, 0)) return false;
        }
      }
      return true;
    };
    for (const avoidPads of [true, false]) {
      for (let r = 0; r <= 9; r++) {
        for (const d of r === 0 ? [[0, 0]] : dirs) {
          const x = px + d[0] * r * step;
          const z = pz + d[1] * r * step;
          if (fits(x, z, avoidPads)) return { x, z };
        }
      }
    }
    print('[OverlayView] 警告：' + c.ref + ' 的数值标签找不到不重叠的位置，使用默认位置');
    return { x: px, z: pz };
  }

  private buildComponent(root: SceneObject, info: CompInfo): void {
    const c = info.comp;
    const cr = global.scene.createSceneObject('Comp_' + c.ref);
    cr.setParent(root);

    const b = info.bbox;
    const m = MASK_MARGIN;
    const mask = this.mkQuad(
      cr,
      'Mask',
      (b.x0 + b.x1) / 2,
      LIFT_MASK,
      (b.z0 + b.z1) / 2,
      b.x1 - b.x0 + 2 * m,
      b.z1 - b.z0 + 2 * m,
      0,
      ORDER_MASK,
    );

    const pads: PadVis[] = [];
    for (const p of c.pads) {
      const q = this.mkQuad(cr, 'Pad_' + p.id, this.uToX(p.u), LIFT_PAD, this.vToZ(p.v), p.w_mm / 10, p.h_mm / 10, 0, ORDER_PAD);
      const pv: PadVis = { id: p.id, key: padKey({ ref: c.ref, padId: p.id } as PadRef), quad: q, flashT: 0, wasDone: false };
      pads.push(pv);
      this.byKey.set(pv.key, pv);
    }

    const lines: Quad[] = [];
    // 有 polarity 字段的元件，以及 connector 类型 / U13（TF 卡座，无 polarity 字段）都画线框与箭头
    if (this.hasOutline(c)) {
      // 线框：焊盘包围盒外扩一圈
      const o = OUTLINE_MARGIN;
      const lx0 = b.x0 - o;
      const lx1 = b.x1 + o;
      const lz0 = b.z0 - o;
      const lz1 = b.z1 + o;
      lines.push(this.mkLine(cr, 'OutlineT', lx0, lz0, lx1, lz0));
      lines.push(this.mkLine(cr, 'OutlineB', lx0, lz1, lx1, lz1));
      lines.push(this.mkLine(cr, 'OutlineL', lx0, lz0, lx0, lz1));
      lines.push(this.mkLine(cr, 'OutlineR', lx1, lz0, lx1, lz1));
      // 箭头：由元件中心指向 pin1，尖端落在 pin1 一侧
      const cx = this.uToX(c.center.u);
      const cz = this.vToZ(c.center.v);
      // 方向取法：
      //   1) 有 polarity：取 polarity.pin1 相对元件中心的方向；
      //   2) 无 polarity（U13）：取 id 为 "1" 的焊盘相对元件中心的方向；
      //   3) 仍无：用元件 rotation 推导卡槽方向，(cosθ, sinθ) 对应板面 (+X, +Z)，θ = rotation（度）。
      let dx = 0;
      let dz = 0;
      let pin1U: number | null = null;
      let pin1V: number | null = null;
      if (c.polarity !== undefined) {
        pin1U = c.polarity.pin1.u;
        pin1V = c.polarity.pin1.v;
      } else {
        const p1 = c.pads.find((p) => p.id === '1');
        if (p1 !== undefined) {
          pin1U = p1.u;
          pin1V = p1.v;
        }
      }
      if (pin1U !== null && pin1V !== null) {
        dx = this.uToX(pin1U) - cx;
        dz = this.vToZ(pin1V) - cz;
      } else {
        const th = (c.rotation * Math.PI) / 180;
        dx = Math.cos(th) * 0.1;
        dz = Math.sin(th) * 0.1;
      }
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d > 1e-6) {
        const ux = dx / d;
        const uz = dz / d;
        // 箭头长度适度加大，但不超过线框的最长边
        const maxDim = Math.max(lx1 - lx0, lz1 - lz0);
        const len = Math.min(Math.max(0.3, d * 3), maxDim);
        const tailX = cx - ux * len * 0.5;
        const tailZ = cz - uz * len * 0.5;
        const tipX = cx + ux * len * 0.5;
        const tipZ = cz + uz * len * 0.5;
        lines.push(this.mkLine(cr, 'ArrowShaft', tailX, tailZ, tipX, tipZ));
        const head = Math.min(0.14, len * 0.4);
        const rot = (ang: number): number[] => [
          ux * Math.cos(ang) - uz * Math.sin(ang),
          ux * Math.sin(ang) + uz * Math.cos(ang),
        ];
        const a1 = rot(Math.PI * 0.8);
        const a2 = rot(-Math.PI * 0.8);
        lines.push(this.mkLine(cr, 'ArrowHeadA', tipX, tipZ, tipX + a1[0] * head, tipZ + a1[1] * head));
        lines.push(this.mkLine(cr, 'ArrowHeadB', tipX, tipZ, tipX + a2[0] * head, tipZ + a2[1] * head));
      } else {
        print('[OverlayView] 警告：' + c.ref + ' 的 pin1 与中心重合，无法画箭头');
      }
    }

    // 标签偏离元件中心较远时画一条细引线，避免数值被误认为属于相邻元件
    const lcx = this.uToX(c.center.u);
    const lcz = this.vToZ(c.center.v);
    const off = Math.sqrt((info.labelPos.x - lcx) ** 2 + (info.labelPos.z - lcz) ** 2);
    if (off > this.labelEmCm * 0.45) {
      lines.push(this.mkLine(cr, 'Leader', lcx, lcz, info.labelPos.x, info.labelPos.z));
    }

    const label = new Label(
      cr,
      'Label_' + c.ref,
      displayValue(c),
      info.labelPos.x,
      info.labelPos.z,
      isNull(this.labelFont) ? null : this.labelFont,
    );
    label.setEm(this.labelEmCm);

    this.comps.push({
      comp: c,
      root: cr,
      mask,
      pads,
      label,
      lines,
      phase: 'active',
      phaseT: 0,
      fade: 1,
      em: this.labelEmCm,
    });
  }

  // ---------- 每帧 ----------

  private onUpdate(): void {
    if (!this.started) return;
    const dt = Math.min(0.1, getDeltaTime());
    this.clock += dt;
    this.tickDebug(dt);
    const state = this.state;
    if (state === null) return;
    const cur = state.current;
    for (const cv of this.comps) {
      if (cv.phase === 'gone') continue;
      this.tickComponent(cv, state, cur, dt);
    }
  }

  private tickComponent(cv: CompVis, state: StepState, cur: PadRef | null, dt: number): void {
    if (cv.phase === 'flash') {
      cv.phaseT += dt;
      if (cv.phaseT >= FLASH_COMP_S) {
        cv.phase = 'fade';
        cv.phaseT = 0;
      }
    } else if (cv.phase === 'fade') {
      cv.phaseT += dt;
      cv.fade = Math.max(0, 1 - cv.phaseT / FADE_COMP_S);
      if (cv.phaseT >= FADE_COMP_S) {
        cv.phase = 'gone';
        cv.fade = 0;
        this.hideComp(cv);
        return;
      }
    }

    const fade = cv.fade;
    const isCurrentComp = cur !== null && cur.ref === cv.comp.ref;
    const isU13 = cv.comp.ref === U13_REF;
    const completing = cv.phase !== 'active';

    let groupVisible = false;
    const pulse = 1 + 0.08 * Math.sin(this.clock * 6);

    for (const pv of cv.pads) {
      const isDone = state.done.has(pv.key);
      const isCurrentPad = cur !== null && cur.ref === cv.comp.ref && cur.padId === pv.id;
      const inVisible = this.visibleKeys.has(pv.key);
      if (!isDone && inVisible) groupVisible = true;

      let color = COLOR_PENDING;
      let alpha = ALPHA_PAD_PENDING;
      let scale = 1;
      if (completing) {
        color = COLOR_DONE;
        alpha = ALPHA_PAD_FLASH;
      } else if (isDone) {
        if (pv.flashT > 0) {
          pv.flashT -= dt;
          color = COLOR_DONE;
          alpha = ALPHA_PAD_FLASH;
        } else {
          alpha = 0;
        }
      } else if (isCurrentPad) {
        color = COLOR_CURRENT;
        alpha = ALPHA_PAD_CURRENT;
        scale = (isU13 ? U13_PAD_SCALE : 1) * pulse;
      } else if (inVisible) {
        color = COLOR_PENDING;
        alpha = ALPHA_PAD_PENDING;
      } else {
        alpha = ALPHA_PAD_DIM;
      }
      pv.quad.setStyle(color, alpha * fade);
      pv.quad.setScaleMul(scale);
      pv.quad.step(dt);
    }

    cv.mask.setStyle(COLOR_MASK, ALPHA_MASK * fade);
    cv.mask.step(dt);

    const emphasis = completing || groupVisible || state.mode === 'expert' ? 1 : ALPHA_DIM_FACTOR;
    for (const q of cv.lines) {
      q.setStyle(COLOR_LINE, ALPHA_LINE * emphasis * fade);
      q.step(dt);
    }

    let emScale = 1;
    if (isCurrentComp && !completing) emScale = isU13 ? U13_LABEL_SCALE : CURRENT_LABEL_SCALE;
    cv.label.setEm(cv.em * emScale);
    cv.label.setStyle(cv.phase === 'flash' ? COLOR_DONE : COLOR_TEXT, emphasis * fade);
    cv.label.step(dt);
  }

  private hideComp(cv: CompVis): void {
    cv.mask.hideNow();
    for (const pv of cv.pads) pv.quad.hideNow();
    for (const q of cv.lines) q.hideNow();
    cv.label.hideNow();
    cv.root.enabled = false;
  }

  // ---------- 调试 ----------

  private runDebugInit(): void {
    const boardData = getActiveBoard();
    this.initialize(boardData);
    let s = createState(boardData);
    if (this.debugExpertMode) {
      s = { ...s, mode: 'expert', done: new Set(s.done) };
    }
    // 预完成指定数量的焊盘（按 order 顺序），用于检查部分完成状态
    let n = Math.max(0, Math.floor(this.debugPreComplete));
    while (n > 0 && s.current !== null) {
      const k = padKey(s.current);
      const done = new Set(s.done);
      done.add(k);
      const next = s.order.find((p) => !done.has(padKey(p))) ?? null;
      s = { ...s, done, current: next };
      n--;
    }
    this.debugState = s;
    this.render(s);
    print('[OverlayView] 调试初始化完成：元件 ' + this.comps.length + ' 个，焊盘 ' + s.order.length + ' 个');
  }

  private tickDebug(dt: number): void {
    if (!this.debugAutoPlay || this.debugState === null) return;
    this.debugTimer += dt;
    if (this.debugTimer < this.debugIntervalS) return;
    this.debugTimer = 0;
    const s = this.debugState;
    if (s.current === null) return;
    const key = padKey(s.current);
    const done = new Set(s.done);
    done.add(key);
    const next = s.order.find((p) => !done.has(padKey(p))) ?? null;
    this.debugState = { ...s, done, current: next };
    this.onPadCompleted(key);
    this.render(this.debugState);
  }
}

/** 构建阶段使用的每元件测量结果 */
interface CompInfo {
  comp: BoardComponent;
  bbox: Box;
  padBoxes: Box[];
  labelW: number;
  labelH: number;
  labelPos: { x: number; z: number };
}
