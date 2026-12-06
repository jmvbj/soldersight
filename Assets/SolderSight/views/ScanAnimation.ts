// ScanAnimation：对齐成功后的扫描线视觉反馈（v2 需求 8；v1 需求 4.2~4.5 的动画部分）
// v2 改造：
//   - 删除 "Scan board" 按钮；扫描由 AlignmentController 在对齐成功时调用 startScan() 触发；
//   - 保留扫描线（由上到下）与逐个点亮元件；播放结束后显示完整叠加层并触发 onScanComplete，
//     MainController 订阅该事件的行为与 v1 完全相同；
//   - 播放期间重复调用 startScan 一律忽略；结束（done）后允许再次调用（重新对齐后重播），
//     重新对齐时由 AlignmentController 先调用 resetToIdle()（隐藏叠加层并回到 idle）。
//
// 场景要求：
//   BoardRoot/ScanController   挂本脚本（overlay、boardRoot、planeMesh、lineMaterial 保持 v1 连接）
//
// 对外接口：
//   onScanComplete   扫描结束事件（add 订阅）
//   startScan()      开始扫描（idle 或 done 时有效）
//   resetToIdle()    取消进行中的扫描并隐藏叠加层，回到 idle（不触发 onScanComplete）
//   getPhase()       'idle' | 'playing' | 'done' | 'disabled'
//
// 生命周期：onAwake 只绑定事件；读取数据都在 OnStartEvent 之后。

import Event, { PublicApi } from 'InteractionKit.lspkg/Utils/Event';
import { Board } from '../logic/types';
import { BoardRepository } from '../logic/repository';
import { createState } from '../logic/stepController';
import { OverlayView } from './OverlayView';
import { getActiveBoard, getBoardDims, subscribeBoardChanged } from './ActiveBoard';

/** 扫描线起止位置超出板边的距离（厘米），让线完整划出板面 */
const SCAN_OVERSHOOT_CM = 0.2;
/** 扫描线与拖尾所在高度（厘米），高于叠加层文字（0.1） */
const SCAN_LIFT = 0.14;
const SCAN_TRAIL_LIFT = 0.12;
/** 扫描线渲染顺序，高于叠加层文字（40） */
const SCAN_ORDER = 50;
/** 扫描线粗细与拖尾长度（厘米） */
const SCAN_LINE_THICK = 0.1;
const SCAN_TRAIL_LEN = 0.9;
/** 扫描线颜色：与叠加层的黄、青、绿都不同，用亮白青 */
const SCAN_COLOR = new vec4(0.55, 1.0, 1.0, 0.95);
const SCAN_TRAIL_COLOR = new vec4(0.2, 0.8, 1.0, 0.22);

export type ScanPhase = 'idle' | 'playing' | 'done' | 'disabled';

@component
export class ScanAnimation extends BaseScriptComponent {
  @input
  @hint('OverlayRoot 上的 OverlayView')
  overlay: OverlayView;

  @input
  @hint('BoardRoot：扫描线挂在其下，原点为板子中心')
  boardRoot: SceneObject;

  @input
  @hint('Assets/Plane.mesh：1×1 厘米平面网格，用于扫描线')
  planeMesh: RenderMesh;

  @input
  @hint('OverlayMaterial：无光照、Normal 混合的材质，运行时克隆给扫描线')
  lineMaterial: Material;

  @input
  @hint('扫描动画时长（秒），建议 1.5~2.5')
  scanDurationS: number = 2.0;

  private readonly scanCompleteEvent: Event<void> = new Event<void>();
  /** 扫描结束事件；MainController 订阅 */
  readonly onScanComplete: PublicApi<void> = this.scanCompleteEvent.publicApi();

  private phase: ScanPhase = 'idle';
  private board: Board | null = null;
  /** 板子宽高（厘米），onStart 时由 Board_Data 设置 */
  private boardWcm: number = 0;
  private boardHcm: number = 0;
  private lineObj: SceneObject | null = null;
  private lineMat: Material | null = null;
  private trailObj: SceneObject | null = null;
  private trailMat: Material | null = null;
  /** 按元件中心 v 升序排列的位号，扫描线经过时依次点亮 */
  private revealOrder: { ref: string; v: number }[] = [];
  private revealIndex: number = 0;
  private elapsed: number = 0;
  private duration: number = 2.0;
  private updateEvent: UpdateEvent | null = null;

  onAwake(): void {
    // onAwake 只绑定事件，不访问其它组件
    this.createEvent('OnStartEvent').bind(() => this.onStart());
  }

  private onStart(): void {
    this.phase = 'idle';
    let usable = true;

    if (isNull(this.overlay)) {
      print('[ScanAnimation] 错误：overlay 未连接，扫描不可用');
      usable = false;
    }
    if (isNull(this.boardRoot) || isNull(this.planeMesh) || isNull(this.lineMaterial)) {
      print('[ScanAnimation] 错误：boardRoot、planeMesh 或 lineMaterial 未连接，扫描不可用');
      usable = false;
    }

    // 加载并校验板子数据；失败则扫描不可用
    try {
      const boardData = getActiveBoard();
      BoardRepository.fromObject('board_data.ts', boardData, { logger: (m) => print(m) });
      const d = getBoardDims(boardData);
      this.boardWcm = d.widthCm;
      this.boardHcm = d.heightCm;
      this.board = boardData;
    } catch (e) {
      print('[ScanAnimation] 错误：板子数据加载失败，扫描不可用：' + String(e));
      this.board = null;
      usable = false;
    }

    // 启动时叠加层隐藏；OverlayView 在建好之前也会记住该状态
    if (!isNull(this.overlay)) {
      this.overlay.setVisible(false);
    }

    this.duration = this.scanDurationS > 0 ? this.scanDurationS : 2.0;
    if (this.board !== null) {
      this.revealOrder = this.board.components
        .map((c) => ({ ref: c.ref, v: c.center.v }))
        .sort((a, b) => a.v - b.v);
    }

    if (!usable) {
      this.phase = 'disabled';
      return;
    }
    // 运行时换板：刷新板子缓存（尺寸、点亮顺序）并回到 idle
    subscribeBoardChanged((b: Board) => this.onBoardChanged(b));
    print(
      '[ScanAnimation] 就绪：等待对齐成功后触发，叠加层已隐藏，元件 ' + this.revealOrder.length + ' 个，板面 ' +
        this.boardWcm + ' × ' + this.boardHcm + ' cm',
    );
  }

  /** 换板：取消进行中的扫描，按新板子刷新尺寸与点亮顺序；板子非法时扫描不可用 */
  private onBoardChanged(board: Board): void {
    this.resetToIdle();
    try {
      BoardRepository.fromObject('board_data.ts', board, { logger: (m) => print(m) });
      const d = getBoardDims(board);
      this.boardWcm = d.widthCm;
      this.boardHcm = d.heightCm;
      this.board = board;
      this.revealOrder = board.components
        .map((c) => ({ ref: c.ref, v: c.center.v }))
        .sort((a, b) => a.v - b.v);
      this.revealIndex = 0;
      if (this.phase === 'disabled') this.phase = 'idle';
      print('[ScanAnimation] 已切换板子：元件 ' + this.revealOrder.length + ' 个，板面 ' + this.boardWcm + ' × ' + this.boardHcm + ' cm');
    } catch (e) {
      print('[ScanAnimation] 错误：换板后板子数据非法，扫描不可用：' + String(e));
      this.board = null;
      this.phase = 'disabled';
    }
  }

  // ---------- 公开接口 ----------

  getPhase(): ScanPhase {
    return this.phase;
  }

  /** 开始扫描；播放中或不可用时直接忽略；idle 与 done 可启动 */
  startScan(): void {
    if (this.phase !== 'idle' && this.phase !== 'done') {
      return;
    }
    if (this.board === null || isNull(this.overlay)) {
      print('[ScanAnimation] 错误：数据或叠加层不可用，忽略扫描请求');
      return;
    }
    // 叠加层尚未建好（例如 MainController 未初始化）时，由本脚本先建好
    try {
      if (!this.overlay.isReady()) {
        this.overlay.initialize(this.board);
        this.overlay.render(createState(this.board));
      }
    } catch (e) {
      print('[ScanAnimation] 错误：初始化叠加层失败，扫描中止：' + String(e));
      this.phase = 'disabled';
      return;
    }
    if (!this.overlay.isReady()) {
      print('[ScanAnimation] 错误：叠加层未建好，扫描中止');
      this.phase = 'disabled';
      return;
    }

    this.phase = 'playing';
    this.elapsed = 0;
    this.revealIndex = 0;
    // 先把全部元件隐藏，再整体显示叠加层容器，之后由扫描线逐个点亮
    this.overlay.beginReveal();
    this.overlay.setVisible(true);
    this.ensureScanLine();
    this.setScanLineZ(-this.boardHcm / 2 - SCAN_OVERSHOOT_CM);
    this.setScanLineVisible(true);
    this.stopUpdate();
    this.updateEvent = this.createEvent('UpdateEvent');
    this.updateEvent.bind(() => this.onUpdate());
    print('[ScanAnimation] 扫描开始，时长 ' + this.duration.toFixed(2) + ' 秒');
  }

  /** 取消扫描、隐藏叠加层与扫描线，回到 idle；不触发 onScanComplete。不可用状态下不改变相位 */
  resetToIdle(): void {
    if (this.phase === 'disabled') return;
    this.stopUpdate();
    this.setScanLineVisible(false);
    if (!isNull(this.overlay)) {
      if (this.phase === 'playing') this.overlay.endReveal();
      this.overlay.setVisible(false);
    }
    this.phase = 'idle';
  }

  // ---------- 内部 ----------

  private stopUpdate(): void {
    if (this.updateEvent !== null) {
      this.updateEvent.enabled = false;
      this.updateEvent = null;
    }
  }

  private onUpdate(): void {
    if (this.phase !== 'playing') return;
    this.elapsed += Math.min(0.1, getDeltaTime());
    const t = Math.min(1, this.elapsed / this.duration);
    const z0 = -this.boardHcm / 2 - SCAN_OVERSHOOT_CM;
    const z1 = this.boardHcm / 2 + SCAN_OVERSHOOT_CM;
    const z = z0 + (z1 - z0) * t;
    this.setScanLineZ(z);

    // 扫描线越过元件中心 v 时点亮该元件（v 对应板高方向）
    const lineV = z / this.boardHcm + 0.5;
    while (this.revealIndex < this.revealOrder.length && this.revealOrder[this.revealIndex].v <= lineV) {
      this.overlay.revealComponent(this.revealOrder[this.revealIndex].ref);
      this.revealIndex++;
    }

    if (t >= 1) {
      this.finish();
    }
  }

  private finish(): void {
    // 兜底：点亮所有尚未点亮的元件，再退出逐个点亮模式
    while (this.revealIndex < this.revealOrder.length) {
      this.overlay.revealComponent(this.revealOrder[this.revealIndex].ref);
      this.revealIndex++;
    }
    this.overlay.endReveal();
    this.overlay.setVisible(true);
    this.setScanLineVisible(false);
    this.stopUpdate();
    this.phase = 'done';
    print('[ScanAnimation] 扫描完成，已显示全部叠加层');
    try {
      this.scanCompleteEvent.invoke();
    } catch (e) {
      print('[ScanAnimation] 错误：onScanComplete 订阅者抛出异常：' + String(e));
    }
  }

  /** 创建扫描线与拖尾（各一个克隆材质的平面），只创建一次 */
  private ensureScanLine(): void {
    if (this.lineObj !== null) return;
    const mk = (name: string, order: number): { obj: SceneObject; mat: Material } => {
      const obj = global.scene.createSceneObject(name);
      obj.setParent(this.boardRoot);
      const visual = obj.createComponent('Component.RenderMeshVisual');
      visual.mesh = this.planeMesh;
      const mat = this.lineMaterial.clone();
      visual.mainMaterial = mat;
      visual.setRenderOrder(order);
      obj.enabled = false;
      return { obj, mat };
    };
    const line = mk('ScanLine', SCAN_ORDER);
    line.mat.mainPass.baseColor = SCAN_COLOR;
    line.obj.getTransform().setLocalScale(new vec3(this.boardWcm + 0.3, 1, SCAN_LINE_THICK));
    const trail = mk('ScanTrail', SCAN_ORDER - 1);
    trail.mat.mainPass.baseColor = SCAN_TRAIL_COLOR;
    trail.obj.getTransform().setLocalScale(new vec3(this.boardWcm, 1, SCAN_TRAIL_LEN));
    this.lineObj = line.obj;
    this.lineMat = line.mat;
    this.trailObj = trail.obj;
    this.trailMat = trail.mat;
  }

  /** 扫描线位于板面局部 z；拖尾在其后方（已扫过一侧） */
  private setScanLineZ(z: number): void {
    if (this.lineObj === null || this.trailObj === null) return;
    this.lineObj.getTransform().setLocalPosition(new vec3(0, SCAN_LIFT, z));
    this.trailObj.getTransform().setLocalPosition(new vec3(0, SCAN_TRAIL_LIFT, z - SCAN_TRAIL_LEN / 2));
  }

  private setScanLineVisible(v: boolean): void {
    if (this.lineObj !== null) this.lineObj.enabled = v;
    if (this.trailObj !== null) this.trailObj.enabled = v;
  }
}
