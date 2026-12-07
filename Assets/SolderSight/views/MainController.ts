// MainController：SolderSight 主控制脚本，把各视图组件与纯逻辑接成完整流程（任务 7.1）
// 对应需求 1.3、1.4、4.3、5.1、5.7、6.3、6.5、6.6、7.4，流程以 devpost/design-brief.md 的完成标准 1~6 为准。
//
// 流程：
//   1. 启动：校验板子数据与焊接建议数据（失败时输出文件名与原因，并禁用扫描按钮宿主）；
//      创建 StepState（新手模式）；叠加层先 initialize 后隐藏；模式开关、进度条、提示卡、
//      完成提示、停留环在扫描完成前隐藏。叠加层由本脚本在 OnStartEvent 中初始化，
//      因此 ScanAnimation 不会再自行 initialize + render(createState)，也就不会出现第二份状态。
//   2. 扫描完成：显示叠加层（render 当前状态）与模式开关；新手模式显示进度条；设置第一个目标。
//   3. 每帧：烙铁已抓取且在板面内时，计算烙铁尖到当前目标焊盘的三维距离（毫米）并调用 tickDwell；
//      未抓取或离板时距离按 Infinity 处理，停留清零。停留完成 → completePad → 叠加层闪绿并刷新
//      → 更新进度、提示卡、烙铁目标、停留环。
//   4. 后备："Done" 按钮（VirtualIronBehavior.onConfirm）等同于完成当前焊盘。
//   5. 模式切换：setMode 保留完成状态，刷新叠加层与进度条可见性。
//      老手模式点选目标的简化实现：OverlayView 没有点选接口，因此改为"已抓取的烙铁尖进入任意
//      未完成焊盘的容差范围、且已离开当前目标范围时，自动把该焊盘设为目标"（selectTarget）。
//   6. 全部完成（isAllDone）：隐藏停留环、提示卡、进度条，显示完成提示，清除烙铁目标。
//
// 场景要求：本脚本挂在场景根部的 SolderSightMain 节点上，所有 @input 在场景中连接。
// 生命周期：onAwake 只绑定事件；读取数据、订阅事件、操作其它组件都在 OnStartEvent 之后。
// 所有 catch 均输出日志，不吞错误。

import { Board, Component as BoardComponent, Dwell, Mode, PadRef, StepState } from '../logic/types';
import { BoardRepository, TipsRepository } from '../logic/repository';
import { completePad, createState, isAllDone, nextPad, padKey, selectTarget, setMode, undoLast } from '../logic/stepController';
import { createDwell, tickDwell } from '../logic/dwellTracker';
import { uvToBoardMmXY } from '../logic/coords';
import { SnapCandidate } from '../logic/ironSnap';
import { tipsData } from '../data/tips_data';
import { getActiveBoard, subscribeBoardChanged } from './ActiveBoard';
import { OverlayView } from './OverlayView';
import { ScanAnimation } from './ScanAnimation';
import { ModeToggle } from './ModeToggle';
import { ProgressBarView } from './ProgressBarView';
import { VirtualIronBehavior } from './VirtualIronBehavior';
import { DwellIndicator } from './DwellIndicator';
import { TipCardView } from './TipCardView';
import { CompletionBanner } from './CompletionBanner';
import { AlignmentController } from './AlignmentController';
import { AnchorService } from './AnchorService';
import { AlignmentPose } from '../logic/alignment';
import { InputService } from './input/InputService';
import { StepButtons } from './StepButtons';
import { ProgressService } from './ProgressService';
import { SettingsPanel } from './SettingsPanel';

const TAG = '[MainController]';

/** 焊盘中心在板面上的毫米坐标（原点在贴图左上角，与 VirtualIronBehavior 同一坐标系） */
interface PadPos {
  xMm: number;
  yMm: number;
}

/** 只读状态快照，供 LEAF 场景断言 */
export interface MainSnapshot {
  ready: boolean;
  scanned: boolean;
  finished: boolean;
  mode: Mode;
  doneCount: number;
  total: number;
  /** 当前目标 "位号:焊盘号"，无则 null */
  current: string | null;
  currentRef: string | null;
}

@component
export class MainController extends BaseScriptComponent {
  @input
  @hint('BoardRoot/ScanController 上的 ScanAnimation')
  scan: ScanAnimation;

  @input
  @hint('BoardRoot/OverlayRoot 上的 OverlayView')
  overlay: OverlayView;

  @input
  @hint('BoardRoot/ModeToggle 上的 ModeToggle')
  modeToggle: ModeToggle;

  @input
  @hint('BoardRoot/ProgressBar 上的 ProgressBarView')
  progressBar: ProgressBarView;

  @input
  @hint('VirtualTable/IronRoot 上的 VirtualIronBehavior')
  iron: VirtualIronBehavior;

  @input
  @hint('BoardRoot/DwellIndicator 上的 DwellIndicator')
  dwellIndicator: DwellIndicator;

  @input
  @hint('VirtualTable/TipCard 上的 TipCardView')
  tipCard: TipCardView;

  @input
  @hint('BoardRoot/CompletionBanner 上的 CompletionBanner')
  banner: CompletionBanner;

  @input
  @allowUndefined
  @hint('已废弃（v2 已移除 Scan board 按钮）：数据加载失败时禁用该节点；留空即可')
  scanButtonHost: SceneObject;

  @input
  @allowUndefined
  @hint('AlignmentController：对齐成功后触发扫描；重新对齐时本脚本隐藏扫描后才出现的视图')
  alignment: AlignmentController;

  @input
  @allowUndefined
  @hint('AnchorService：启动时恢复对齐位姿，对齐成功保存，重新对齐清除；留空则不保存')
  anchor: AnchorService;

  @input
  @allowUndefined
  @hint('InputService：订阅 onNext / onBack / onSelectPad，并提供输入模式（preview / device）；留空则按 preview 处理且没有 Next / Back')
  input: InputService;

  @input
  @allowUndefined
  @hint('StepButtons：按状态刷新 Next / Back 可用性，订阅 Clear progress；留空则不刷新')
  stepButtons: StepButtons;

  @input
  @allowUndefined
  @hint('ProgressService：启动时恢复本板进度与模式，完成 / 撤销 / 模式切换后 0.5 秒内保存，Clear progress 清除本板存档；留空则不保存')
  progress: ProgressService;

  @input
  @allowUndefined
  @hint('SettingsPanel：Show reference 开关同步给叠加层；留空则位号开关保持叠加层自身的初始值')
  settings: SettingsPanel;

  @input
  @hint('是否启用虚拟烙铁（仅输入模式为 preview 时生效；device 模式一律隐藏烙铁并关闭停留判定）')
  enableVirtualIron: boolean = true;

  @input
  @hint('停留判定容差（毫米）：烙铁尖到目标焊盘中心的三维距离不超过该值才累计停留')
  toleranceMm: number = 2.5;

  @input
  @hint('停留完成阈值（秒）')
  dwellThresholdS: number = 1.5;

  @input
  @hint('仅调试：扫描完成后一次性完成全部焊盘，用于验证完成提示；验证后请关回（默认关）')
  debugCompleteAll: boolean = false;

  private state: StepState | null = null;
  private board: Board | null = null;
  private padPos: Map<string, PadPos> = new Map();
  private componentByRef: Map<string, BoardComponent> = new Map();
  private dwell: Dwell = createDwell();
  private scanned: boolean = false;
  private finished: boolean = false;
  private failed: boolean = false;
  /** 提示卡当前显示的元件位号，避免同一元件内换焊盘时重复刷新 */
  private shownRef: string | null = null;
  /** 恢复位姿期间触发的 onAligned 不再重复保存 */
  private restoringPose: boolean = false;
  /** 是否已发起启动时的位姿恢复（首帧 Update 中执行，保证 AlignmentController 已就绪） */
  private restoreKicked: boolean = false;
  /** 虚拟烙铁与停留判定是否生效（preview 且 enableVirtualIron）；输入模式在首帧 Update 才能确定 */
  private ironActive: boolean = true;
  private ironGated: boolean = false;

  onAwake(): void {
    // onAwake 只绑定事件，不访问其它组件
    this.createEvent('OnStartEvent').bind(() => this.onStart());
    this.createEvent('UpdateEvent').bind(() => this.onUpdate());
  }

  // ---------- 启动 ----------

  private onStart(): void {
    try {
      this.start();
    } catch (e) {
      this.fail('启动失败：' + String(e));
    }
  }

  private start(): void {
    if (!this.checkInputs()) {
      this.fail('必需的 @input 未连接');
      return;
    }

    // 1) 焊接建议数据（JSON 资源加载不可用，使用后备模块 tips_data.ts）
    try {
      TipsRepository.fromObject('tips_data.ts', tipsData, { logger: (m) => print(TAG + ' ' + m) });
    } catch (e) {
      // 焊接建议缺失不影响主流程：提示卡会降级为只显示数值
      print(TAG + ' 错误：焊接建议数据加载失败（tips_data.ts），提示卡将降级显示：' + String(e));
    }

    // 2)~4) 加载并校验板子、初始状态、叠加层、其它视图隐藏（换板时复用同一路径）
    const boardData = getActiveBoard();
    const err = this.applyBoard(boardData);
    if (err !== null) {
      this.fail(err);
      return;
    }
    if (!isNull(this.settings)) {
      this.settings.onShowReferenceChanged.add((on: boolean) => this.overlay.setShowReference(on));
    }

    // 5) 订阅事件
    this.scan.onScanComplete.add(() => this.guard('onScanComplete', () => this.handleScanComplete()));
    this.modeToggle.onModeChanged.add((m: Mode) => this.guard('onModeChanged', () => this.handleModeChanged(m)));
    this.iron.onConfirm.add(() => this.guard('onConfirm', () => this.handleConfirm()));
    this.iron.setSnapProvider(() => this.snapCandidates());
    if (!isNull(this.input)) {
      this.input.onNext.add(() => this.guard('onNext', () => this.advance('Next 按钮')));
      this.input.onBack.add(() => this.guard('onBack', () => this.back()));
      this.input.onSelectPad.add((p: PadRef) => this.guard('onSelectPad', () => this.handleSelectPad(p)));
      this.overlay.onPadPicked.add((p: PadRef) => this.guard('onPadPicked', () => this.input.emitSelectPad(p)));
    } else {
      print(TAG + ' 警告：input 未连接，没有 Next / Back / 点选输入，输入模式按 preview 处理');
    }
    if (!isNull(this.stepButtons)) {
      this.stepButtons.onClearProgress.add(() => this.guard('onClearProgress', () => this.resetProgress()));
      this.stepButtons.setStepButtonsVisible(false);
    }
    this.wireAlignment();

    // 运行时换板（任务 22.1）：ActiveBoard.setActiveBoard 触发后重建状态与叠加层，并要求重新对齐
    subscribeBoardChanged((b: Board) => this.guard('onBoardChanged', () => this.handleBoardChanged(b)));

    print(
      TAG + ' 就绪：元件 ' + boardData.components.length + ' 个，焊盘 ' + (this.state !== null ? this.state.order.length : 0) +
        ' 个，容差 ' + this.toleranceMm + ' mm，停留 ' + this.dwellThresholdS + ' s',
    );
  }

  /**
   * 按板子数据（重新）初始化：校验、建立焊盘索引与步骤状态、恢复本板进度、重建叠加层、隐藏扫描完成前不应显示的视图。
   * 成功返回 null，失败返回错误原因（调用方负责 fail）。启动与换板共用。
   */
  private applyBoard(boardData: Board): string | null {
    try {
      BoardRepository.fromObject('board_data.ts', boardData, { logger: (m) => print(TAG + ' ' + m) });
    } catch (e) {
      return '板子数据加载失败（board_data.ts）：' + String(e);
    }
    this.board = boardData;
    try {
      this.indexBoard(boardData);
    } catch (e) {
      return '板子宽高不合法，无法换算焊盘坐标：' + String(e);
    }

    // 初始状态：新手模式；恢复本板进度与模式（无记录、记录非法、存储不可用时原样保留初始状态）
    let st = createState(boardData);
    if (!isNull(this.progress)) {
      st = this.progress.restore(boardData, st);
    } else {
      print(TAG + ' 警告：progress 未连接，进度不会保存');
    }
    this.state = st;
    this.scanned = false;
    this.finished = false;
    this.failed = false;
    this.shownRef = null;
    this.dwell = createDwell();

    // 叠加层：先初始化再隐藏，ScanAnimation 发现已就绪就不会自行建立；重复 initialize 会清掉旧的
    this.overlay.initialize(boardData);
    if (!this.overlay.isReady()) {
      return '叠加层初始化失败';
    }
    this.overlay.setVisible(false);
    if (!isNull(this.settings)) {
      this.overlay.setShowReference(this.settings.getShowReference());
    }

    // 其它视图在扫描完成前隐藏
    this.modeToggle.setVisible(false);
    this.modeToggle.setMode(st.mode);
    this.progressBar.setVisible(false);
    this.progressBar.setProgress(0, st.order.length);
    this.tipCard.hide();
    this.banner.hide();
    this.dwellIndicator.hide();
    this.iron.clearTarget();
    if (!isNull(this.stepButtons)) this.stepButtons.setStepButtonsVisible(false);
    return null;
  }

  /**
   * 换板：取消扫描，按新板子重新初始化，并要求重新对齐（AlignmentController 自行订阅同一事件重置流程）。
   * 旧板的进度已由 ProgressService 按其 Board_Id 保存，不清除；新板按其 Board_Id 恢复。
   */
  private handleBoardChanged(board: Board): void {
    if (!isNull(this.scan)) this.scan.resetToIdle();
    // 先写入旧板待保存的进度，避免来回切换时新板恢复读到过期记录
    if (!isNull(this.progress)) this.progress.flush();
    const err = this.applyBoard(board);
    if (err !== null) {
      this.fail(err);
      return;
    }
    this.refreshButtons();
    print(
      TAG + ' 已切换板子 ' + this.currentBoardId() + '：元件 ' + board.components.length + ' 个，焊盘 ' +
        (this.state !== null ? this.state.order.length : 0) + ' 个，等待重新对齐',
    );
  }

  /** 对齐流程接线：AnchorService 恢复 → AlignmentController；对齐成功 → 保存；重新对齐 → 清除并隐藏扫描后视图 */
  private wireAlignment(): void {
    if (isNull(this.alignment)) {
      print(TAG + ' 警告：alignment 未连接，不会有对齐流程，扫描不会启动');
      return;
    }
    // Board_Id 在事件触发时按当前板子读取（换板后不能沿用启动时的闭包值）
    this.alignment.onRealign.add(() => this.guard('onRealign', () => this.handleRealign(this.currentBoardId())));
    if (isNull(this.anchor)) {
      print(TAG + ' 警告：anchor 未连接，对齐结果不会保存');
      return;
    }
    this.alignment.onAligned.add((pose: AlignmentPose) =>
      this.guard('onAligned', () => {
        if (this.restoringPose) return;
        void this.anchor.saveAlignment(this.currentBoardId(), pose);
      }),
    );
    this.anchor.onRestored.add((pose: AlignmentPose) =>
      this.guard('onRestored', () => {
        this.restoringPose = true;
        try {
          this.alignment.restore(pose);
        } finally {
          this.restoringPose = false;
        }
      }),
    );
    this.anchor.onRestoreFailed.add((reason: string) => print(TAG + ' 位姿未恢复（' + reason + '），等待用户对齐'));
  }

  private currentBoardId(): string {
    const b = getActiveBoard();
    return typeof b.board_id === 'string' && b.board_id.length > 0 ? b.board_id : 'unknown';
  }

  /** 重新对齐：清除保存的位姿，隐藏扫描完成后才出现的视图，等待下一次扫描完成 */
  private handleRealign(boardId: string): void {
    if (!isNull(this.anchor)) void this.anchor.clear(boardId);
    this.scanned = false;
    this.dwell = createDwell();
    this.modeToggle.setVisible(false);
    this.progressBar.setVisible(false);
    this.tipCard.hide();
    this.dwellIndicator.hide();
    this.iron.clearTarget();
    this.shownRef = null;
    if (!isNull(this.stepButtons)) this.stepButtons.setStepButtonsVisible(false);
    print(TAG + ' 重新对齐：已隐藏模式开关、进度条、提示卡，等待扫描完成');
  }

  private checkInputs(): boolean {
    const missing: string[] = [];
    if (isNull(this.scan)) missing.push('scan');
    if (isNull(this.overlay)) missing.push('overlay');
    if (isNull(this.modeToggle)) missing.push('modeToggle');
    if (isNull(this.progressBar)) missing.push('progressBar');
    if (isNull(this.iron)) missing.push('iron');
    if (isNull(this.dwellIndicator)) missing.push('dwellIndicator');
    if (isNull(this.tipCard)) missing.push('tipCard');
    if (isNull(this.banner)) missing.push('banner');
    if (missing.length > 0) {
      print(TAG + ' 错误：未连接的输入：' + missing.join(', '));
      return false;
    }
    return true;
  }

  /** 启动失败：输出原因，扫描按钮保持不可用，主流程不再运行 */
  private fail(reason: string): void {
    this.failed = true;
    print(TAG + ' 错误：' + reason + '；扫描按钮保持不可用');
    try {
      if (!isNull(this.scanButtonHost)) this.scanButtonHost.enabled = false;
    } catch (e) {
      print(TAG + ' 错误：禁用扫描按钮失败：' + String(e));
    }
  }

  private indexBoard(board: Board): void {
    this.padPos = new Map();
    this.componentByRef = new Map();
    const w = board.board.width_mm;
    const h = board.board.height_mm;
    for (const c of board.components) {
      this.componentByRef.set(c.ref, c);
      for (const p of c.pads) {
        // x = u * 板宽，y = v * 板高（宽高不合法时 uvToBoardMmXY 抛错，由调用方处理）
        const mm = uvToBoardMmXY(p.u, p.v, w, h);
        this.padPos.set(padKey({ ref: c.ref, padId: p.id }), { xMm: mm.x, yMm: mm.y });
      }
    }
  }

  /** 事件回调统一包装：异常输出日志，不向引擎抛出 */
  private guard(name: string, fn: () => void): void {
    try {
      fn();
    } catch (e) {
      print(TAG + ' 错误：' + name + ' 处理失败：' + String(e));
    }
  }

  // ---------- 事件处理 ----------

  private handleScanComplete(): void {
    if (this.failed || this.state === null) return;
    this.scanned = true;
    const s = this.state;
    this.overlay.setVisible(true);
    this.overlay.render(s);
    this.modeToggle.setMode(s.mode);
    this.modeToggle.setVisible(true);
    this.refreshProgress();
    this.progressBar.setVisible(s.mode === 'beginner');
    this.applyTarget(true);
    if (!isNull(this.stepButtons)) this.stepButtons.setStepButtonsVisible(true);
    this.refreshButtons();
    print(TAG + ' 扫描完成：叠加层与模式开关已显示，当前目标 ' + this.describe(s.current));
    // 恢复的进度可能已全部完成：直接进入完成状态
    if (isAllDone(s)) {
      this.handleAllDone();
      this.refreshButtons();
    }

    if (this.debugCompleteAll) {
      this.debugFinishAll();
    }
  }

  private handleModeChanged(mode: Mode): void {
    if (this.failed || this.state === null) return;
    this.state = setMode(this.state, mode);
    this.dwell = createDwell();
    this.dwellIndicator.hide();
    if (this.scanned) {
      this.overlay.render(this.state);
      this.progressBar.setVisible(mode === 'beginner' && !this.finished);
    }
    this.saveProgressSoon();
    print(TAG + ' 模式切换为 ' + mode + '，已完成 ' + this.state.done.size + ' / ' + this.state.order.length + '，目标 ' + this.describe(this.state.current));
  }

  private handleConfirm(): void {
    if (this.failed || !this.scanned || this.finished) return;
    this.advance('后备 Done 按钮');
  }

  /** 老手模式点选：新手模式或已完成焊盘一律忽略（需求 11.5、11.6） */
  private handleSelectPad(p: PadRef): void {
    const s = this.state;
    if (this.failed || !this.scanned || this.finished || s === null) return;
    if (s.mode !== 'expert') return;
    if (s.done.has(padKey(p))) return;
    const next = selectTarget(s, p);
    if (next === s) return;
    this.state = next;
    this.overlay.render(next);
    this.applyTarget(false);
    print(TAG + ' 老手模式：点选目标 ' + this.describe(p));
  }

  /** 统一的前进入口：Next 按钮、虚拟烙铁停留完成、后备 Done 按钮都走这里（需求 11.1、12.5） */
  advance(source: string = '未知'): void {
    if (this.failed || !this.scanned || this.finished) return;
    const s = this.state;
    if (s === null || s.current === null) return;
    const done = s.current;
    const key = padKey(done);
    const next = nextPad(s);
    if (next === s) {
      print(TAG + ' 警告：nextPad 未改变状态（' + key + '）');
      return;
    }
    this.state = next;
    this.dwell = createDwell();
    this.dwellIndicator.hide();
    this.overlay.onPadCompleted(key);
    this.overlay.render(next);
    this.refreshProgress();
    this.saveProgressSoon();
    print(
      TAG + ' [' + source + '] 焊盘完成 ' + key + '，进度 ' + next.done.size + ' / ' + next.order.length + '，下一目标 ' + this.describe(next.current),
    );

    if (isAllDone(next)) {
      this.handleAllDone();
    } else {
      this.applyTarget(false);
    }
    this.refreshButtons();
  }

  /** 撤销最近一次完成（需求 11.2、11.3）：无记录时状态不变；全部完成后撤销会收起完成提示 */
  back(): void {
    if (this.failed || !this.scanned) return;
    const s = this.state;
    if (s === null) return;
    const next = undoLast(s);
    if (next === s) {
      print(TAG + ' Back：没有可撤销的完成记录');
      return;
    }
    const wasFinished = this.finished;
    this.state = next;
    this.finished = false;
    this.dwell = createDwell();
    this.dwellIndicator.hide();
    if (wasFinished) {
      this.banner.hide();
      this.progressBar.setVisible(next.mode === 'beginner');
    }
    // render 会检测到 done 减少并把该焊盘（及其元件）恢复为正常显示
    this.overlay.render(next);
    this.refreshProgress();
    this.applyTarget(true);
    this.refreshButtons();
    this.saveProgressSoon();
    print(TAG + ' Back：撤销到 ' + this.describe(next.current) + '，进度 ' + next.done.size + ' / ' + next.order.length);
  }

  /** 状态变化后请求保存（ProgressService 0.5 秒内合并写入）；未接入或状态为空时不做事 */
  private saveProgressSoon(): void {
    if (isNull(this.progress) || this.state === null) return;
    this.progress.requestSave(this.currentBoardId(), this.state);
  }

  /** Clear progress：清除本板存档，清空完成记录并回到初始状态，保留当前模式 */
  private resetProgress(): void {
    if (this.failed || this.board === null || this.state === null) return;
    const mode = this.state.mode;
    // 先清本板存档（同时丢弃未写入的保存），再重置内存状态
    if (!isNull(this.progress)) this.progress.clear(this.currentBoardId());
    this.state = setMode(createState(this.board), mode);
    this.finished = false;
    this.dwell = createDwell();
    this.dwellIndicator.hide();
    this.banner.hide();
    this.shownRef = null;
    if (this.scanned) {
      this.overlay.render(this.state);
      this.progressBar.setVisible(mode === 'beginner');
      this.refreshProgress();
      this.applyTarget(true);
    }
    this.refreshButtons();
    print(TAG + ' Clear progress：状态已重置为初始（模式 ' + mode + '）');
  }

  /** 按状态刷新 Next / Back 的可用性：全部完成时 Next 灰色，无撤销记录时 Back 灰色 */
  private refreshButtons(): void {
    const s = this.state;
    if (isNull(this.stepButtons) || s === null) return;
    this.stepButtons.setNextEnabled(!isAllDone(s));
    this.stepButtons.setBackEnabled(s.history !== undefined && s.history.length > 0);
  }

  /** 首帧确定输入模式后门控虚拟烙铁（需求 12.1~12.3） */
  private gateIron(): void {
    this.ironGated = true;
    const mode = isNull(this.input) ? 'preview' : this.input.mode;
    this.ironActive = mode === 'preview' && this.enableVirtualIron === true;
    this.iron.setActive(this.ironActive);
    if (!this.ironActive) this.dwellIndicator.hide();
    print(TAG + ' 输入模式 ' + mode + '，enableVirtualIron=' + this.enableVirtualIron + ' → 虚拟烙铁' + (this.ironActive ? '启用' : '隐藏'));
  }

  // ---------- 每帧 ----------

  private onUpdate(): void {
    if (!this.restoreKicked && !this.failed && !isNull(this.alignment) && !isNull(this.anchor)) {
      this.restoreKicked = true;
      try {
        this.anchor.restore(this.currentBoardId());
      } catch (e) {
        print(TAG + ' 错误：发起位姿恢复失败：' + String(e));
      }
    }
    if (!this.ironGated && !this.failed) {
      try {
        this.gateIron();
      } catch (e) {
        print(TAG + ' 错误：门控虚拟烙铁失败：' + String(e));
      }
    }
    if (this.failed || !this.scanned || this.finished || this.state === null) return;
    if (!this.ironActive) return; // device 模式：不跑停留判定，只能靠 Next / 点选推进
    try {
      this.tick();
    } catch (e) {
      print(TAG + ' 错误：每帧更新失败：' + String(e));
    }
  }

  private tick(): void {
    const dt = Math.min(0.1, getDeltaTime());
    const tip = this.iron.getTip();
    // 完全吸附（含吸附后松手）视为"放在焊盘上"，允许停留计时继续；未吸附时仍须抓取
    const active = (this.iron.isGrabbed() || this.iron.isFullySnapped()) && tip !== null && tip.inside;

    if (active && this.state !== null && this.state.mode === 'expert') {
      this.selectByProximity();
    }

    const s = this.state;
    if (s === null || s.current === null) return;
    const pos = this.padPos.get(padKey(s.current));
    let dist = Infinity;
    if (active && pos !== undefined) {
      dist = this.iron.distanceToMm(pos.xMm, pos.yMm);
    }

    const r = tickDwell(this.dwell, dt, dist, this.toleranceMm, this.dwellThresholdS);
    this.dwell = r.dwell;
    if (r.completed) {
      this.dwellIndicator.hide();
      this.advance('停留完成');
    } else {
      this.dwellIndicator.setProgress(this.dwellThresholdS > 0 ? this.dwell.elapsed / this.dwellThresholdS : 0);
    }
  }

  /**
   * 老手模式的简化点选：烙铁尖已离开当前目标范围，且进入某个未完成焊盘的容差范围时，
   * 把距离最近的那个焊盘设为目标（selectTarget）。烙铁尖仍在当前目标范围内时不切换，避免密集焊盘间抖动。
   */
  private selectByProximity(): void {
    const s = this.state;
    if (s === null) return;
    if (s.current !== null) {
      const cp = this.padPos.get(padKey(s.current));
      if (cp !== undefined && this.iron.distanceToMm(cp.xMm, cp.yMm) <= this.toleranceMm) return;
    }
    let best: PadRef | null = null;
    let bestD = Infinity;
    for (const p of s.order) {
      const k = padKey(p);
      if (s.done.has(k)) continue;
      const pp = this.padPos.get(k);
      if (pp === undefined) continue;
      const d = this.iron.distanceToMm(pp.xMm, pp.yMm);
      if (d <= this.toleranceMm && d < bestD) {
        best = p;
        bestD = d;
      }
    }
    if (best === null) return;
    const next = selectTarget(s, best);
    if (next === s) return;
    this.state = next;
    this.overlay.render(next);
    this.applyTarget(false);
    print(TAG + ' 老手模式：自动选中目标 ' + this.describe(best));
  }

  // ---------- 完成与刷新 ----------

  private refreshProgress(): void {
    if (this.state === null) return;
    this.progressBar.setProgress(this.state.done.size, this.state.order.length);
  }

  /** 把当前目标同步给停留环、烙铁和提示卡；force 为 true 时强制刷新提示卡 */
  private applyTarget(force: boolean): void {
    const s = this.state;
    if (s === null) return;
    this.dwell = createDwell();
    this.dwellIndicator.hide();
    const cur = s.current;
    if (cur === null) {
      this.iron.clearTarget();
      this.tipCard.hide();
      this.shownRef = null;
      return;
    }
    const pos = this.padPos.get(padKey(cur));
    if (pos === undefined) {
      print(TAG + ' 错误：找不到焊盘坐标 ' + padKey(cur));
      this.iron.clearTarget();
    } else {
      this.iron.setTargetMm(pos.xMm, pos.yMm);
      this.dwellIndicator.setTargetMm(pos.xMm, pos.yMm);
    }
    if (force || this.shownRef !== cur.ref) {
      const comp = this.componentByRef.get(cur.ref);
      if (comp === undefined) {
        print(TAG + ' 错误：找不到元件 ' + cur.ref);
        this.tipCard.hide();
        this.shownRef = null;
      } else {
        this.tipCard.showFor(comp);
        this.shownRef = cur.ref;
      }
    }
  }

  private handleAllDone(): void {
    this.finished = true;
    this.dwell = createDwell();
    this.dwellIndicator.hide();
    this.tipCard.hide();
    this.shownRef = null;
    this.progressBar.setVisible(false);
    this.iron.clearTarget();
    const total = this.board !== null ? this.board.components.length : 0;
    this.banner.show(total);
    print(TAG + ' 全部完成：完成提示已显示（All ' + total + ' soldered）');
  }

  /** 仅调试：一次性完成全部焊盘 */
  private debugFinishAll(): void {
    let s = this.state;
    if (s === null) return;
    print(TAG + ' 调试：debugCompleteAll 已开启，一次性完成全部焊盘（验证后请关回）');
    for (const p of s.order) {
      s = completePad(s, p);
      this.overlay.onPadCompleted(padKey(p));
    }
    this.state = s;
    this.overlay.render(s);
    this.refreshProgress();
    this.refreshButtons();
    if (isAllDone(s)) {
      this.handleAllDone();
    } else {
      print(TAG + ' 错误：调试完成全部焊盘后 isAllDone 仍为 false');
    }
  }

  /** 只读：当前流程状态快照（供 LEAF 场景断言，不改变任何状态） */
  getSnapshot(): MainSnapshot {
    const s = this.state;
    return {
      ready: !this.failed && s !== null,
      scanned: this.scanned,
      finished: this.finished,
      mode: s !== null ? s.mode : 'beginner',
      doneCount: s !== null ? s.done.size : 0,
      total: s !== null ? s.order.length : 0,
      current: s !== null && s.current !== null ? s.current.ref + ':' + s.current.padId : null,
      currentRef: s !== null && s.current !== null ? s.current.ref : null,
    };
  }

  /** 烙铁吸附候选（只读，不改状态）：新手模式只含当前目标，老手模式为全部未完成焊盘；未扫描或已完成时为空 */
  private snapCandidates(): SnapCandidate[] {
    const s = this.state;
    if (this.failed || !this.scanned || this.finished || s === null) return [];
    const out: SnapCandidate[] = [];
    if (s.mode === 'expert') {
      for (const p of s.order) {
        const k = padKey(p);
        if (s.done.has(k)) continue;
        const pp = this.padPos.get(k);
        if (pp !== undefined) out.push({ key: k, xMm: pp.xMm, yMm: pp.yMm });
      }
    } else if (s.current !== null) {
      const k = padKey(s.current);
      const pp = this.padPos.get(k);
      if (pp !== undefined) out.push({ key: k, xMm: pp.xMm, yMm: pp.yMm });
    }
    return out;
  }

  /** 只读：焊盘中心的板面毫米坐标，未知焊盘返回 null（供 LEAF 把烙铁移到目标焊盘） */
  getPadMm(ref: string, padId: string): { xMm: number; yMm: number } | null {
    const p = this.padPos.get(padKey({ ref, padId }));
    return p === undefined ? null : { xMm: p.xMm, yMm: p.yMm };
  }

  private describe(p: PadRef | null): string {
    return p === null ? '无' : p.ref + ':' + p.padId;
  }
}
