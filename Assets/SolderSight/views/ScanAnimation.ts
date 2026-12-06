// ScanAnimation：Scan board 按钮 + 扫描动画（需求 4.1~4.5）
// 视觉决定以 devpost/design-brief.md 为准：
//   - 按钮文字 "Scan board"，放在板子上方（远端边缘外侧），竖起并朝向用户，不遮挡板面；
//   - 启动时按钮可见、叠加层隐藏；按下后一条扫描线沿板面由上（贴图上方）扫到下，
//     扫描线经过某个元件时，该元件的遮罩、焊盘、数值一起点亮（只显示数值，不显示位号）；
//   - 扫描结束后显示完整叠加层，按钮隐藏，并触发 onScanComplete（供任务 7.1 的 MainController 订阅）；
//   - 播放期间与结束之后，重复点击一律忽略；
//   - 数据加载或校验失败、叠加层或按钮不可用时，按钮保持不可用并输出日志。
//
// 场景要求：
//   BoardRoot/ScanController   挂本脚本
//   BoardRoot/ScanButton       场景中预先摆好的按钮宿主节点（位置与朝向在场景里调整，UIKit Button 在运行时挂到它上面）
//   overlay                    连接 OverlayRoot 上的 OverlayView
//   boardRoot                  BoardRoot（扫描线挂在其下；原点为板子中心，单位厘米）
//
// 对外接口：
//   onScanComplete   扫描结束事件（add 订阅）
//   startScan()      程序化触发扫描（与按钮点击等价，同样忽略重复调用）
//   getPhase()       'idle' | 'playing' | 'done' | 'disabled'
//
// 生命周期：onAwake 只绑定事件；创建组件、读取数据、订阅按钮事件都在 OnStartEvent 之后。

import { Button } from 'UIKit.lspkg/Scripts/Components/Button/Button';
import { addContentToElement } from 'UIKit.lspkg/Scripts/Components/Content/ElementContentFactory';
import Event, { PublicApi } from 'InteractionKit.lspkg/Utils/Event';
import { Board } from '../logic/types';
import { BoardRepository } from '../logic/repository';
import { createState } from '../logic/stepController';
import { OverlayView } from './OverlayView';
import { getActiveBoard, getBoardDims } from './ActiveBoard';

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
  @hint('场景中预先摆好的按钮宿主节点（ScanButton），UIKit Button 在运行时挂到它上面')
  buttonHost: SceneObject;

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

  @input
  @hint('按钮宽度（厘米）')
  buttonWidthCm: number = 9;

  @input
  @hint('按钮高度（厘米）')
  buttonHeightCm: number = 3.5;

  @input
  @hint('按钮文字')
  buttonText: string = 'Scan board';

  private readonly scanCompleteEvent: Event<void> = new Event<void>();
  /** 扫描结束事件；任务 7.1 的 MainController 订阅 */
  readonly onScanComplete: PublicApi<void> = this.scanCompleteEvent.publicApi();

  private phase: ScanPhase = 'idle';
  private board: Board | null = null;
  /** 板子宽高（厘米），onStart 时由 Board_Data 设置 */
  private boardWcm: number = 0;
  private boardHcm: number = 0;
  private button: Button | null = null;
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
      print('[ScanAnimation] 错误：overlay 未连接，扫描按钮保持不可用');
      usable = false;
    }
    if (isNull(this.buttonHost)) {
      print('[ScanAnimation] 错误：buttonHost 未连接，无法创建扫描按钮');
      this.phase = 'disabled';
      return;
    }
    if (isNull(this.boardRoot) || isNull(this.planeMesh) || isNull(this.lineMaterial)) {
      print('[ScanAnimation] 错误：boardRoot、planeMesh 或 lineMaterial 未连接，扫描按钮保持不可用');
      usable = false;
    }

    // 加载并校验板子数据；失败则按钮保持不可用
    try {
      const boardData = getActiveBoard();
      BoardRepository.fromObject('board_data.ts', boardData, { logger: (m) => print(m) });
      const d = getBoardDims(boardData);
      this.boardWcm = d.widthCm;
      this.boardHcm = d.heightCm;
      this.board = boardData;
    } catch (e) {
      print('[ScanAnimation] 错误：板子数据加载失败，扫描按钮保持不可用：' + String(e));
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

    this.createButton();
    if (this.button === null) {
      usable = false;
    }

    if (!usable) {
      this.phase = 'disabled';
      if (this.button !== null) this.button.inactive = true;
      return;
    }
    print(
      '[ScanAnimation] 就绪：按钮已显示，叠加层已隐藏，元件 ' + this.revealOrder.length + ' 个，板面 ' +
        this.boardWcm + ' × ' + this.boardHcm + ' cm',
    );
  }

  /** 在场景预置的宿主节点上创建 UIKit Button */
  private createButton(): void {
    try {
      const host = this.buttonHost;
      const w = this.buttonWidthCm > 0 ? this.buttonWidthCm : 9;
      const h = this.buttonHeightCm > 0 ? this.buttonHeightCm : 3.5;
      const button = host.createComponent(Button.getTypeName()) as Button;
      button.setVariant({ theme: 'System3', shape: 'Rectangle', style: 'Primary' });
      button.size = new vec3(w, h, 1);
      button.initialize();
      // 文字大小为字号数值，不是厘米；按钮较大，用 56 便于远处阅读
      addContentToElement(host, { text: this.buttonText, textSize: 56 });
      button.onTriggerUp.add(() => this.startScan());
      this.button = button;
    } catch (e) {
      print('[ScanAnimation] 错误：创建扫描按钮失败：' + String(e));
      this.button = null;
    }
  }

  // ---------- 公开接口 ----------

  getPhase(): ScanPhase {
    return this.phase;
  }

  /** 开始扫描；播放中、已完成或不可用时直接忽略 */
  startScan(): void {
    if (this.phase !== 'idle') {
      return;
    }
    if (this.board === null || isNull(this.overlay)) {
      print('[ScanAnimation] 错误：数据或叠加层不可用，忽略扫描请求');
      return;
    }
    // 叠加层尚未建好（例如未启用 OverlayView 的调试自动初始化）时，由本脚本先建好
    try {
      if (!this.overlay.isReady()) {
        this.overlay.initialize(this.board);
        this.overlay.render(createState(this.board));
      }
    } catch (e) {
      print('[ScanAnimation] 错误：初始化叠加层失败，扫描中止：' + String(e));
      this.phase = 'disabled';
      if (this.button !== null) this.button.inactive = true;
      return;
    }
    if (!this.overlay.isReady()) {
      print('[ScanAnimation] 错误：叠加层未建好，扫描中止');
      this.phase = 'disabled';
      if (this.button !== null) this.button.inactive = true;
      return;
    }

    this.phase = 'playing';
    this.elapsed = 0;
    this.revealIndex = 0;
    // 先把全部元件隐藏，再整体显示叠加层容器，之后由扫描线逐个点亮
    this.overlay.beginReveal();
    this.overlay.setVisible(true);
    // 播放期间按钮不可再点
    if (this.button !== null) this.button.inactive = true;
    this.ensureScanLine();
    this.setScanLineZ(-this.boardHcm / 2 - SCAN_OVERSHOOT_CM);
    this.setScanLineVisible(true);
    this.updateEvent = this.createEvent('UpdateEvent');
    this.updateEvent.bind(() => this.onUpdate());
    print('[ScanAnimation] 扫描开始，时长 ' + this.duration.toFixed(2) + ' 秒');
  }

  // ---------- 内部 ----------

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
    if (this.updateEvent !== null) {
      this.updateEvent.enabled = false;
      this.updateEvent = null;
    }
    this.phase = 'done';
    if (!isNull(this.buttonHost)) this.buttonHost.enabled = false;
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

  /** 扫描线位于板面局部 z；拖尾在其后方（已扫过一侧），并裁到板内不外溢太多 */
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
