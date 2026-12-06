// OverlayView：板面叠加层（加色显示适配：焊盘亮色描边/亮点、元件数值、极性线框与箭头、可选位号）
// 对应 v2 需求 13、14、15（v1 需求 3.5~3.8、9.1~9.6 中的线框、箭头、标签避让规则沿用）：
//   - 不绘制任何暗色遮罩（加色显示下黑色不可见）；状态只用亮色实线与亮点表示，样式取自 logic/readability 的 PAD_STYLES：
//       pending 待焊：琥珀黄 0.3 mm 细描边；
//       current 当前：青色 0.6 mm 粗描边 + 1 Hz 脉动亮点（亮度 0.6~1.0）；
//       done 完成：绿色 1 mm 小圆点（用方形片近似），完成瞬间先闪绿描边；
//   - 新手模式只显示当前分组的待焊焊盘与全部完成焊盘，其余隐藏；老手模式显示全部；
//   - 默认只显示数值，"Show reference" 打开后在数值上方追加位号（setShowReference）；
//   - 数值字高 = effectiveTextHeightMm(readingDistanceM, textHeightMm)，标签偏移用 labelOffsetMm，
//     并保证标签中心与本元件最近焊盘中心不超过 6 mm；
//   - 有极性或不规则元件（有 polarity 字段，或 connector / U13）画线框 + 方向箭头，箭头由元件中心指向 pin1；
//   - 元件全部焊完后：线框、箭头、数值、位号淡出，焊盘留下 done 小绿点（元件阶段 phase 仍按 flash → fade → gone 流转）；
//   - 状态变化后透明度线性过渡，不超过 0.2 秒。
//
// 场景要求：本脚本挂在 BoardRoot 的子节点（建议命名 OverlayRoot）上，BoardRoot 不缩放、
// 原点为板子中心、单位厘米，+X 指向贴图右侧，+Z 指向贴图下方（v 增大方向），+Y 为板面法线。
// 所有叠加物都建在本脚本所在节点之下，因此用板面局部坐标即可，无需再换算世界坐标。
//
// 对外接口（供 MainController / AlignmentController / ScanAnimation 调用）：
//   initialize(board)         用板子数据建立全部叠加物（调试模式下由本脚本自动调用）
//   render(state)             按步骤状态刷新显示
//   onPadCompleted(key)       焊盘完成事件（key = padKey），立即触发该焊盘闪绿
//   setVisible(visible)       整体显示或隐藏（对齐前、扫描动画前隐藏）
//   setShowReference(show)    显示或隐藏位号（"Show reference" 开关）
//   isReady()                 是否已建好叠加物
//   beginReveal()             进入逐个点亮模式：所有元件先隐藏（扫描动画使用）
//   revealComponent(ref)      点亮一个元件
//   endReveal()               结束逐个点亮模式：显示全部元件
//   只读查询：getShownComponentCount / getComponentInfo / getComponentRefs（供 LEAF 使用，语义不变）
//
// 生命周期：onAwake 只创建事件；所有建节点、读数据的工作放在 OnStartEvent 之后。

import { Board, Component as BoardComponent, PadRef, StepState } from '../logic/types';
import { BoardRepository } from '../logic/repository';
import { createState, padKey, visiblePads } from '../logic/stepController';
import {
  DEFAULT_READING_DISTANCE_M,
  DEFAULT_TEXT_HEIGHT_MM,
  MAX_LABEL_OFFSET_MM,
  PAD_STYLES,
  effectiveTextHeightMm,
  labelOffsetMm,
  sanitizeReadingDistance,
} from '../logic/readability';
import { getActiveBoard, getBoardDims } from './ActiveBoard';
import { Interactable } from 'InteractionKit.lspkg/Components/Interaction/Interactable/Interactable';
import Event, { PublicApi } from 'InteractionKit.lspkg/Utils/Event';

// ---------- 常量（单位：厘米，除非另有说明） ----------

/** Text.size 与世界空间 em 高度（厘米）的换算：em = size / 43.886 */
const TEXT_SIZE_PER_CM = 43.886;

/** 各层相对板面的抬高，避免与贴图重叠闪烁 */
const LIFT_PAD = 0.04;
const LIFT_DOT = 0.05;
const LIFT_LINE = 0.06;
const LIFT_TEXT = 0.1;
/** 渲染顺序：焊盘描边 < 亮点 < 线框箭头 < 文字 */
const ORDER_PAD = 20;
const ORDER_DOT = 25;
const ORDER_LINE = 30;
const ORDER_TEXT = 40;

/** 颜色全部取自 PAD_STYLES（RGB 最大分量均 ≥ 0.6）；线框与引线为白 */
function styleRgb(s: { rgb: [number, number, number] }): vec3 {
  return new vec3(s.rgb[0], s.rgb[1], s.rgb[2]);
}
const COLOR_PENDING = styleRgb(PAD_STYLES.pending);
const COLOR_CURRENT = styleRgb(PAD_STYLES.current);
const COLOR_DONE = styleRgb(PAD_STYLES.done);
const COLOR_LINE = new vec3(1.0, 1.0, 1.0);
const COLOR_TEXT = new vec3(0.97, 0.98, 1.0);
const COLOR_REF = new vec3(0.75, 0.95, 1.0);

/** 焊盘点选碰撞体的最小边长与厚度（厘米） */
const PICK_MIN_CM = 0.12;
const PICK_THICK_CM = 0.2;

/** 状态变化后透明度线性过渡时长（秒），需求 13.5 / 15.3 要求不超过 0.3 秒 */
const RAMP_S = 0.2;

/** 动画时长（秒） */
const FLASH_PAD_S = 0.45;
const FLASH_COMP_S = 0.55;
const FADE_COMP_S = 0.75;

/** 线框与箭头线宽（厘米，约 0.25 毫米） */
const LINE_W = 0.025;
/** 线框在焊盘包围盒基础上外扩的距离（厘米） */
const OUTLINE_MARGIN = 0.025;
/** 标签字宽与字高的比例（用于估算文字占位） */
const CHAR_W_PER_EM = 0.58;
/** 位号标签相对数值标签的字号比例 */
const REF_EM_RATIO = 0.8;

/** 当前目标放大倍数：普通元件的标签，以及 U13 的焊盘与标签（放大一档） */
const CURRENT_LABEL_SCALE = 1.25;
const U13_LABEL_SCALE = 1.6;
const U13_PAD_SCALE = 1.35;
const U13_REF = 'U13';
/** 老手模式下显示数值的范围：当前目标元件中心周围的半径（厘米） */
const EXPERT_LABEL_RADIUS_CM = 1.0;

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

/** 线性靠近目标值，每帧最多移动 dt / RAMP_S（透明度范围 0~1，故过渡不超过 RAMP_S 秒） */
function rampTo(cur: number, target: number, dt: number): number {
  const d = target - cur;
  const maxStep = dt / RAMP_S;
  if (Math.abs(d) <= maxStep) return target;
  return cur + (d > 0 ? maxStep : -maxStep);
}

// ---------- 叠加元素：矩形片（Plane 网格） ----------

/** 一个贴在板面上的有色矩形，透明度线性过渡；alpha 接近 0 时自动停用节点 */
class Quad {
  readonly obj: SceneObject;
  private readonly mat: Material;
  private readonly lift: number;
  private color: vec3 = new vec3(1, 1, 1);
  private alpha: number = 0;
  private target: number = 0;
  private pushedAlpha: number = -1;
  private pushedColor: vec3 = new vec3(-1, -1, -1);
  private rect: number[] = [0, 0, 0, 0];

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
    this.lift = lift;
    const t = this.obj.getTransform();
    t.setLocalRotation(quat.angleAxis(rotY, vec3.up()));
    this.setRect(cx, cz, w, h);
    const visual = this.obj.createComponent('Component.RenderMeshVisual');
    visual.mesh = mesh;
    this.mat = baseMaterial.clone();
    visual.mainMaterial = this.mat;
    visual.setRenderOrder(renderOrder);
    this.obj.enabled = false;
  }

  /** 设置中心与尺寸（板面坐标，厘米）；数值不变时不写 Transform */
  setRect(cx: number, cz: number, w: number, h: number): void {
    const r = this.rect;
    if (r[0] === cx && r[1] === cz && r[2] === w && r[3] === h) return;
    this.rect = [cx, cz, w, h];
    const t = this.obj.getTransform();
    t.setLocalPosition(new vec3(cx, this.lift, cz));
    t.setLocalScale(new vec3(w, 1, h));
  }

  /** 设置目标颜色与透明度；颜色立即生效，透明度由 step 线性过渡 */
  setStyle(color: vec3, alpha: number): void {
    this.color = color;
    this.target = alpha;
  }

  step(dt: number): void {
    this.alpha = rampTo(this.alpha, this.target, dt);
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

// ---------- 叠加元素：数值 / 位号文字 ----------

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
    this.alpha = rampTo(this.alpha, this.target, dt);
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

  /** 设置位置（板面坐标，厘米） */
  setPosition(x: number, z: number): void {
    this.obj.getTransform().setLocalPosition(new vec3(x, LIFT_TEXT, z));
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
  /** 焊盘中心与尺寸（厘米） */
  cx: number;
  cz: number;
  w: number;
  h: number;
  /** 描边四条边：上、下、左、右（实色亮线，描边在焊盘外侧） */
  edges: Quad[];
  /** 当前焊盘的脉动亮点 / 完成焊盘的小圆点（共用一个方形片） */
  dot: Quad;
  /** 描边布局缓存键，避免每帧重写 Transform */
  layoutKey: string;
  /** 本焊盘闪绿的剩余时间，0 表示未在闪 */
  flashT: number;
  /** 上一次已知的完成状态，用于检测“刚刚完成” */
  wasDone: boolean;
  /** 点选碰撞体节点（老手模式下捏合选择该焊盘；仅老手模式且未完成时启用），创建失败为 null */
  pick: SceneObject | null;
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
  /** 位号文字的目标透明度（"Show reference" 关闭时为 0） */
  refLabelAlpha: number;
  /** 线框 + 箭头 + 引线的矩形片数量（有线框箭头的元件 > 0） */
  lineCount: number;
  /** 焊盘号，与 padAlphas 一一对应 */
  padIds: string[];
  /** 各焊盘（描边与亮点中较大的）目标透明度；完成焊盘因留有小绿点而为 1 */
  padAlphas: number[];
}

interface CompVis {
  comp: BoardComponent;
  root: SceneObject;
  pads: PadVis[];
  label: Label;
  refLabel: Label;
  /** 线框、箭头、引线（统一随元件的显示程度变化） */
  lines: Quad[];
  phase: Phase;
  phaseT: number;
  /** 淡出系数 1 → 0（作用于线框、箭头、数值、位号，不作用于焊盘亮点） */
  fade: number;
  /** 基础 em 高度（厘米） */
  em: number;
  /** 标签与优先级更高的标签重叠：默认不显示数值与位号，仅在本元件为当前目标（或刚完成闪绿）时显示 */
  labelHidden: boolean;
  /** 标签引线（没有则为 null），随数值显示与否一并显示或隐藏 */
  leader: Quad | null;
  /** 放大后（当前目标倍数）标签区域与本元件重叠的其它元件；其中任一为当前目标时，本元件标签让位 */
  rivals: CompVis[];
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
  @hint('已弃用：旧版数值字高（厘米），v2 不再使用，请改用 textHeightMm / readingDistanceM')
  labelEmCm: number = 0.32;

  @input
  @hint('数值文字请求高度（毫米），默认 5；实际取 max(请求值, 观看距离下 0.6° 对应的最小高度)')
  textHeightMm: number = DEFAULT_TEXT_HEIGHT_MM;

  @input
  @hint('观看距离（米），范围 0.30~0.80，缺省 0.42；越界回退 0.42 并记录日志')
  readingDistanceM: number = DEFAULT_READING_DISTANCE_M;

  @input
  @hint('"Show reference" 初始值：显示位号（缺省关闭，运行时由设置面板调用 setShowReference）')
  showReference: boolean = false;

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

  private readonly padPickedEvent: Event<PadRef> = new Event<PadRef>();
  /** 老手模式下用户捏合了某个未完成焊盘（由 MainController 经 InputService 转为 selectTarget） */
  readonly onPadPicked: PublicApi<PadRef> = this.padPickedEvent.publicApi();

  /** 当前板子的宽高（厘米），initialize 时由 Board_Data 设置 */
  private boardWcm: number = 0;
  private boardHcm: number = 0;
  /** 实际使用的数值字高 em（厘米），initialize 时由 effectiveTextHeightMm 计算 */
  private emCm: number = DEFAULT_TEXT_HEIGHT_MM / 10;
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
  private showRef: boolean = false;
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
    this.showRef = this.showReference === true;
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
    this.computeTextSize();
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
        if (pv.pick !== null) pv.pick.enabled = state.mode === 'expert' && !isDone;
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
        // 状态回退（例如撤销、调试重置）：恢复为正常显示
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

  /** 显示或隐藏位号（"Show reference" 开关）；透明度在 0.2 秒内过渡 */
  setShowReference(show: boolean): void {
    this.showRef = show === true;
  }

  getShowReference(): boolean {
    return this.showRef;
  }

  /** 进入逐个点亮模式：已建好的元件全部先隐藏，之后由 revealComponent 逐个点亮 */
  beginReveal(): void {
    this.revealGate = true;
    for (const cv of this.comps) cv.root.enabled = false;
  }

  /** 点亮一个元件；未知位号输出警告。已淡出完毕的元件只剩 done 小绿点，同样随之显示 */
  revealComponent(ref: string): void {
    const cv = this.comps.find((c) => c.comp.ref === ref);
    if (cv === undefined) {
      print('[OverlayView] 警告：revealComponent 收到未知元件 ' + ref);
      return;
    }
    cv.root.enabled = true;
  }

  /** 结束逐个点亮模式：显示全部元件 */
  endReveal(): void {
    this.revealGate = false;
    for (const cv of this.comps) cv.root.enabled = true;
  }

  // ---------- 只读查询（供 LEAF 场景断言，不改变任何状态） ----------

  /** 叠加层整体是否显示，且尚未淡出完毕（线框、数值仍在）的元件数量；叠加层隐藏时为 0 */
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
      refLabelAlpha: cv.refLabel.getTargetAlpha(),
      lineCount: cv.lines.length,
      padIds: cv.pads.map((p) => p.id),
      padAlphas: cv.pads.map((p) => {
        let a = p.dot.getTargetAlpha();
        for (const e of p.edges) a = Math.max(a, e.getTargetAlpha());
        return a;
      }),
    };
  }

  /** 全部元件位号（按建立顺序） */
  getComponentRefs(): string[] {
    return this.comps.map((c) => c.comp.ref);
  }

  // ---------- 构建 ----------

  /** 按观看距离与请求字高计算实际数值字高（厘米 em）；非法距离回退 0.42 并记日志 */
  private computeTextSize(): void {
    // 场景里尚未序列化的新 @input 会读到 0，视为"未设置"，直接用缺省值（不算非法输入）
    const raw = typeof this.readingDistanceM === 'number' && this.readingDistanceM !== 0
      ? this.readingDistanceM
      : DEFAULT_READING_DISTANCE_M;
    const d = sanitizeReadingDistance(raw);
    if (d !== raw) {
      print(
        '[OverlayView] 警告：readingDistanceM=' + String(raw) +
          ' 超出 0.30~0.80，回退 ' + String(DEFAULT_READING_DISTANCE_M),
      );
    }
    const req = typeof this.textHeightMm === 'number' && this.textHeightMm > 0 ? this.textHeightMm : DEFAULT_TEXT_HEIGHT_MM;
    const mm = effectiveTextHeightMm(d, req);
    this.emCm = mm / 10;
    print('[OverlayView] 数值字高 ' + mm.toFixed(2) + ' mm（观看距离 ' + d + ' m）');
  }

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
    this.resolveLabelConflicts(infos, order.map((o) => o.info));
  }

  /**
   * 标签冲突处理（5 mm 字高下密集区找不到不重叠位置时的兜底）：
   * 1) 按放置优先级（U13、极性元件、其余）贪心保留互不重叠的标签，其余标记 labelHidden，默认只显示焊盘描边；
   * 2) 某元件成为当前目标时，其放大后的标签区域内的其它元件标签让位，保证当前目标的数值始终清晰。
   * 字高与标签到焊盘的距离均不改变。this.comps 与 infos 同序。
   */
  private resolveLabelConflicts(infos: CompInfo[], byPriority: CompInfo[]): void {
    const kept: Box[] = [];
    const hidden = new Set<string>();
    for (const info of byPriority) {
      const b = this.labelBox(info.labelPos.x, info.labelPos.z, info.labelW, info.labelH, info.comp.ref);
      if (kept.some((k) => boxesOverlap(b, k, 0.01))) {
        hidden.add(info.comp.ref);
      } else {
        kept.push(b);
      }
    }
    const grown = infos.map((info) => {
      const s = info.comp.ref === U13_REF ? U13_LABEL_SCALE : CURRENT_LABEL_SCALE;
      return this.labelBox(info.labelPos.x, info.labelPos.z, info.labelW * s, info.labelH * s, info.comp.ref);
    });
    for (let i = 0; i < this.comps.length; i++) {
      const cv = this.comps[i];
      cv.labelHidden = hidden.has(cv.comp.ref);
      for (let j = 0; j < this.comps.length; j++) {
        if (i !== j && boxesOverlap(grown[i], grown[j], 0.01)) cv.rivals.push(this.comps[j]);
      }
    }
    if (hidden.size > 0) {
      print('[OverlayView] 标签冲突：' + hidden.size + ' 个元件默认隐藏数值（成为当前目标时显示）：' + Array.from(hidden).join(','));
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
    const padCenters: { x: number; z: number }[] = [];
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
      padCenters.push({ x: cx, z: cz });
      x0 = Math.min(x0, cx - hw);
      x1 = Math.max(x1, cx + hw);
      z0 = Math.min(z0, cz - hh);
      z1 = Math.max(z1, cz + hh);
    }
    const em = this.emCm;
    const w = Math.max(1, displayValue(c).length) * CHAR_W_PER_EM * em;
    const h = 0.8 * em;
    return {
      comp: c,
      bbox: { x0, x1, z0, z1, owner: c.ref },
      padBoxes,
      padCenters,
      labelW: w,
      labelH: h,
      labelPos: { x: this.uToX(c.center.u), z: this.vToZ(c.center.v) },
    };
  }

  private labelBox(x: number, z: number, w: number, h: number, owner: string): Box {
    return { x0: x - w / 2, x1: x + w / 2, z0: z - h / 2, z1: z + h / 2, owner };
  }

  /**
   * 为标签选位置。理想位置由 labelOffsetMm 给出（焊盘容得下文字则在中心，否则在外侧），
   * 冲突时按圈层向外找最近的不冲突位置，且标签中心到本元件最近焊盘中心不超过 6 mm；
   * 找不到时使用理想位置并输出警告。
   */
  private placeLabel(info: CompInfo, placed: Box[], padBoxes: Box[]): { x: number; z: number } {
    const c = info.comp;
    const cx = this.uToX(c.center.u);
    const cz = this.vToZ(c.center.v);
    let px = cx;
    let pz = cz;
    if (c.polarity !== undefined && c.ref !== U13_REF) {
      // 有线框箭头的元件：数值放在线框下方，避免压住箭头
      pz = info.bbox.z1 + OUTLINE_MARGIN + info.labelH * 0.6;
    } else {
      const padWmm = (info.bbox.x1 - info.bbox.x0) * 10;
      const padHmm = (info.bbox.z1 - info.bbox.z0) * 10;
      const off = labelOffsetMm(padWmm, padHmm, info.labelH * 10, info.labelW * 10);
      px = cx + off.dx / 10;
      pz = cz + off.dy / 10;
    }
    const maxDist = MAX_LABEL_OFFSET_MM / 10;
    const nearestPad = (x: number, z: number): number => {
      let best = 1e9;
      for (const p of info.padCenters) {
        best = Math.min(best, Math.sqrt((p.x - x) ** 2 + (p.z - z) ** 2));
      }
      return best;
    };
    const step = 0.05;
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
      if (nearestPad(x, z) > maxDist + 1e-6) return false;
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
      for (let r = 0; r <= 12; r++) {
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

  /** 创建焊盘点选碰撞体 + Interactable（默认禁用，render 按模式与完成状态启用）；失败时记日志并返回 null */
  private mkPick(parent: SceneObject, ref: string, padId: string, cx: number, cz: number, w: number, h: number): SceneObject | null {
    try {
      const o = global.scene.createSceneObject('Pick_' + padId);
      o.setParent(parent);
      o.getTransform().setLocalPosition(new vec3(cx, LIFT_DOT, cz));
      const collider = o.createComponent('Physics.ColliderComponent') as ColliderComponent;
      const shape = Shape.createBoxShape();
      shape.size = new vec3(Math.max(w, PICK_MIN_CM), PICK_THICK_CM, Math.max(h, PICK_MIN_CM));
      collider.shape = shape;
      const it = o.createComponent(Interactable.getTypeName()) as Interactable;
      it.targetingMode = 3;
      const pad: PadRef = { ref, padId };
      it.onTriggerEnd.add(() => {
        try {
          this.padPickedEvent.invoke(pad);
        } catch (e) {
          print('[OverlayView] 错误：onPadPicked 订阅者抛出异常：' + String(e));
        }
      });
      o.enabled = false;
      return o;
    } catch (e) {
      print('[OverlayView] 错误：创建焊盘点选碰撞体失败（' + ref + ':' + padId + '）：' + String(e));
      return null;
    }
  }

  private buildComponent(root: SceneObject, info: CompInfo): void {
    const c = info.comp;
    const cr = global.scene.createSceneObject('Comp_' + c.ref);
    cr.setParent(root);

    const b = info.bbox;

    const pads: PadVis[] = [];
    for (const p of c.pads) {
      const cx = this.uToX(p.u);
      const cz = this.vToZ(p.v);
      const w = p.w_mm / 10;
      const h = p.h_mm / 10;
      const edges: Quad[] = [];
      for (const side of ['T', 'B', 'L', 'R']) {
        edges.push(this.mkQuad(cr, 'Pad_' + p.id + '_Edge' + side, cx, LIFT_PAD, cz, 0.01, 0.01, 0, ORDER_PAD));
      }
      const dot = this.mkQuad(cr, 'Pad_' + p.id + '_Dot', cx, LIFT_DOT, cz, 0.01, 0.01, 0, ORDER_DOT);
      const pv: PadVis = {
        id: p.id,
        key: padKey({ ref: c.ref, padId: p.id } as PadRef),
        cx,
        cz,
        w,
        h,
        edges,
        dot,
        layoutKey: '',
        flashT: 0,
        wasDone: false,
        pick: this.mkPick(cr, c.ref, p.id, cx, cz, w, h),
      };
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
    let leader: Quad | null = null;
    if (off > this.emCm * 0.45) {
      leader = this.mkLine(cr, 'Leader', lcx, lcz, info.labelPos.x, info.labelPos.z);
      lines.push(leader);
    }

    const font = isNull(this.labelFont) ? null : this.labelFont;
    const label = new Label(cr, 'Label_' + c.ref, displayValue(c), info.labelPos.x, info.labelPos.z, font);
    label.setEm(this.emCm);

    // 位号标签：放在数值上方，字号略小；仅在 "Show reference" 打开时显示
    const refEm = this.emCm * REF_EM_RATIO;
    const refZ = info.labelPos.z - (info.labelH / 2 + 0.8 * refEm / 2 + 0.02);
    const refLabel = new Label(cr, 'Ref_' + c.ref, c.ref, info.labelPos.x, refZ, font);
    refLabel.setEm(refEm);

    this.comps.push({
      comp: c,
      root: cr,
      pads,
      label,
      refLabel,
      lines,
      phase: 'active',
      phaseT: 0,
      fade: 1,
      em: this.emCm,
      labelHidden: false,
      leader,
      rivals: [],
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

  /** 摆放焊盘描边四条边：描边整体位于焊盘外侧，线宽 lw（厘米），尺寸放大 scale 倍 */
  private layoutOutline(pv: PadVis, lw: number, scale: number): void {
    const key = lw.toFixed(4) + '/' + scale.toFixed(3);
    if (pv.layoutKey === key) return;
    pv.layoutKey = key;
    const w = pv.w * scale;
    const h = pv.h * scale;
    pv.edges[0].setRect(pv.cx, pv.cz - h / 2 - lw / 2, w + 2 * lw, lw);
    pv.edges[1].setRect(pv.cx, pv.cz + h / 2 + lw / 2, w + 2 * lw, lw);
    pv.edges[2].setRect(pv.cx - w / 2 - lw / 2, pv.cz, lw, h);
    pv.edges[3].setRect(pv.cx + w / 2 + lw / 2, pv.cz, lw, h);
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
    // 脉动亮度：在 pulseRange 内按 pulseHz 做正弦变化（加色显示下 0.6 以上仍清晰可见）
    const cs = PAD_STYLES.current;
    const wave = 0.5 + 0.5 * Math.sin(this.clock * Math.PI * 2 * cs.pulseHz);
    const bright = cs.pulseRange[0] + (cs.pulseRange[1] - cs.pulseRange[0]) * wave;
    const doneDotCm = PAD_STYLES.done.dotMm / 10;

    for (const pv of cv.pads) {
      const isDone = state.done.has(pv.key);
      const isCurrentPad = cur !== null && cur.ref === cv.comp.ref && cur.padId === pv.id;
      const inVisible = this.visibleKeys.has(pv.key);
      if (!isDone && inVisible) groupVisible = true;

      // 描边：待焊细线、当前粗线、完成瞬间闪绿；其余状态不画（新手模式隐藏非当前分组）
      let edgeColor = COLOR_PENDING;
      let edgeAlpha = 0;
      let lineMm = PAD_STYLES.pending.lineMm;
      let scale = 1;
      if (isDone) {
        if (pv.flashT > 0) {
          pv.flashT -= dt;
          edgeColor = COLOR_DONE;
          edgeAlpha = 1;
        }
      } else if (isCurrentPad) {
        edgeColor = COLOR_CURRENT;
        edgeAlpha = 1;
        lineMm = cs.lineMm;
        scale = isU13 ? U13_PAD_SCALE : 1;
      } else if (inVisible) {
        edgeAlpha = 1;
      }
      this.layoutOutline(pv, lineMm / 10, scale);
      for (const e of pv.edges) {
        e.setStyle(edgeColor, edgeAlpha);
        e.step(dt);
      }

      // 亮点：当前焊盘为脉动亮点；完成焊盘为 1 mm 小绿点；其余不画
      if (isDone) {
        pv.dot.setRect(pv.cx, pv.cz, doneDotCm, doneDotCm);
        pv.dot.setStyle(COLOR_DONE, 1);
      } else if (isCurrentPad) {
        const d = Math.min(0.2, Math.max(0.06, Math.min(pv.w, pv.h) * 0.5));
        pv.dot.setRect(pv.cx, pv.cz, d, d);
        pv.dot.setStyle(new vec3(COLOR_CURRENT.x * bright, COLOR_CURRENT.y * bright, COLOR_CURRENT.z * bright), 1);
      } else {
        pv.dot.setStyle(COLOR_PENDING, 0);
      }
      pv.dot.step(dt);
    }

    // 线框、箭头、引线与文字：当前分组可见或元件刚完成（淡出中）时显示，否则隐藏（加色显示下不用变暗表示"次要"）
    const shown = completing || groupVisible || state.mode === 'expert';
    const emphasis = shown ? 1 : 0;

    let emScale = 1;
    if (isCurrentComp && !completing) emScale = isU13 ? U13_LABEL_SCALE : CURRENT_LABEL_SCALE;
    cv.label.setEm(cv.em * emScale);
    // 标签冲突：被压制的标签只在本元件是当前目标或刚完成闪绿时显示；当前目标的放大标签覆盖到的邻居让位
    const yieldsToCurrent = cur !== null && cv.rivals.some((r) => r.comp.ref === cur.ref);
    // 老手模式全部焊盘可见，数值过密：只给当前目标及其附近 EXPERT_LABEL_RADIUS_CM 内的元件显示数值，其余只留焊盘描边
    const expertFar = state.mode === 'expert' && !this.isNearCurrent(cv, cur);
    const labelOn = isCurrentComp || cv.phase === 'flash' || (!cv.labelHidden && !yieldsToCurrent && !expertFar);
    const labelEmphasis = labelOn ? emphasis : 0;
    for (const q of cv.lines) {
      // 引线随数值显示：数值被压制时引线一并隐藏，避免悬空线条
      q.setStyle(COLOR_LINE, (q === cv.leader ? labelEmphasis : emphasis) * fade);
      q.step(dt);
    }
    cv.label.setStyle(cv.phase === 'flash' ? COLOR_DONE : COLOR_TEXT, labelEmphasis * fade);
    cv.label.step(dt);

    cv.refLabel.setEm(cv.em * REF_EM_RATIO);
    cv.refLabel.setStyle(COLOR_REF, this.showRef ? labelEmphasis * fade : 0);
    cv.refLabel.step(dt);
  }

  /** 元件中心与当前目标元件中心的距离是否在老手模式数值显示半径内；无当前目标时为 false */
  private isNearCurrent(cv: CompVis, cur: PadRef | null): boolean {
    if (cur === null) return false;
    const cc = this.comps.find((c) => c.comp.ref === cur.ref);
    if (cc === undefined) return false;
    const dx = this.uToX(cv.comp.center.u) - this.uToX(cc.comp.center.u);
    const dz = this.vToZ(cv.comp.center.v) - this.vToZ(cc.comp.center.v);
    return Math.sqrt(dx * dx + dz * dz) <= EXPERT_LABEL_RADIUS_CM;
  }

  /** 元件淡出结束：隐藏线框、箭头、数值、位号与描边；焊盘的 done 小绿点保留，根节点不停用 */
  private hideComp(cv: CompVis): void {
    for (const pv of cv.pads) {
      for (const e of pv.edges) e.hideNow();
    }
    for (const q of cv.lines) q.hideNow();
    cv.label.hideNow();
    cv.refLabel.hideNow();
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
  padCenters: { x: number; z: number }[];
  labelW: number;
  labelH: number;
  labelPos: { x: number; z: number };
}
