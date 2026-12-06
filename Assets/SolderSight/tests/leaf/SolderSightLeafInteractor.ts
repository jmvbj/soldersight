// SolderSight 的 LEAF 公共辅助（v2）：查找场景组件、两角点对齐、点击 Next/Back/设置按钮、
// 读取进度与完成文字、清空本板对齐与进度记录、把烙铁尖放到焊盘并抓住停留。
//
// 场景节点与运行时节点名称均已对照源码核对：
//   SolderSightMain（MainController，其 alignment / anchor / input / stepButtons / progress / settings 字段指向各服务）、
//   IronRoot、ModeSwitch（ModeToggle 运行时创建）、StepButton_next / _back / _realign / _clear（StepButtons 运行时创建）、
//   SettingsRow_language / _hand / _showRef（SettingsPanel 运行时创建）、CompletionBannerText（CompletionBanner 运行时创建）。
//
// ===== 测试替身说明（真机与鼠标路径需另行验证）=====
// 1. 对齐角点：PreviewInteractTool / LEAF 的模拟手在桌面空白处捏合不会触发 onTriggerStart，
//    因此角点捏合无法靠模拟手完成。alignBoard() 直接把两个 PinchHit 送进 InputService 的 onCornerPinch 事件
//    （通过括号访问其私有字段 cornerEvent，未修改产品代码），之后由真实的 AlignmentController 状态机、
//    poseFromCorners、BoardRoot 位姿设置、扫描动画和 AnchorService 保存流程处理。
//    被替身跳过的只有"真实手在桌面上捏合 + WorldQuery 命中"这一段，它属于鼠标路径与真机验证（feel unproven）。
//    alignBoardByRestore() 是备用方案：调用 AlignmentController.restore(pose)，走"恢复位姿"分支。
// 2. 烙铁尖：LEAF 的拖拽只能按"每帧向量"移动，无法精确带到某毫米坐标，
//    由 placeTipAtPad() 直接设置 IronRoot 世界位置；抓取与停留仍走真实 SIK 交互。
// 3. 清空记录：resetBoardState() 通过 StepButtons 的 onClearProgress 事件（括号访问私有 clearEvent）触发产品自己的
//    Clear progress 流程，再用 InputService.emitRealign() 触发重新对齐，最后直接删除持久化存储里本板的两条记录。

import {DefaultLeafInteractor} from "Leaf.lspkg/Interactors/interactor/DefaultLeafInteractor"
import {findInteractableByName} from "Leaf.lspkg/Interactors/InteractableUtils"
import {findSceneObjectByName, sleep} from "Leaf.lspkg/Utils/common/Utils"
import {InteractableManipulation} from "InteractionKit.lspkg/Components/Interaction/InteractableManipulation/InteractableManipulation"
import {MainController} from "../../views/MainController"
import {getActiveBoard, getBoardDims} from "../../views/ActiveBoard"
import {createPersistentStore} from "../../views/PersistentStore"
import {AlignmentPose, PinchHit, poseFromCorners} from "../../logic/alignment"
import {
  AlignmentRecord,
  ProgressRecord,
  alignmentKey,
  loadAlignment,
  loadProgress,
  progressKey,
} from "../../logic/progressStore"
import {createState} from "../../logic/stepController"
import {Mode} from "../../logic/types"

/** 停留阈值 1.5 s + 余量；余量不能超过一个完整停留周期，否则会连带完成下一个相邻焊盘 */
export const HOLD_MS = 2400

/** 对齐用的桌面中心（世界坐标，厘米）；与场景里 BoardRoot 的默认位置一致（原点），法线朝上，板面轴与世界轴平行 */
export const DEFAULT_TABLE_CENTER = {x: 0, y: 0, z: 0}

export type StepButtonId = "next" | "back" | "realign" | "clear"
export type SettingsRowId = "language" | "hand" | "showRef"

/** 进度与完成状态的只读汇总 */
export interface ProgressInfo {
  done: number
  total: number
  current: string | null
  mode: Mode
  finished: boolean
  scanned: boolean
  /** 进度条上显示的数值（与 done / total 应一致） */
  barDone: number
  barTotal: number
  barVisible: boolean
  bannerShown: boolean
}

export class SolderSightLeafInteractor extends DefaultLeafInteractor {
  // ---------- 基础查找 ----------

  /** 取 SolderSightMain 上的 MainController；找不到时抛错并写明原因 */
  main(): MainController {
    const obj = findSceneObjectByName("SolderSightMain")
    if (!obj) throw new Error("场景中找不到 SolderSightMain")
    const main = obj.getComponent(MainController.getTypeName()) as MainController
    if (isNull(main)) throw new Error("SolderSightMain 上没有 MainController 组件")
    return main
  }

  /** 轮询等待条件成立；超时抛错并带上描述 */
  async waitUntil(cond: () => boolean, timeoutMs: number, what: string): Promise<void> {
    const start = getTime()
    while (!cond()) {
      if ((getTime() - start) * 1000 > timeoutMs) {
        throw new Error(`等待超时（${timeoutMs}ms）：${what}`)
      }
      await sleep(100)
    }
  }

  private interactable(name: string): ReturnType<typeof findInteractableByName> {
    const it = findInteractableByName(name, undefined, true)
    if (!it) throw new Error(`找不到可交互且已启用的 "${name}"`)
    return it
  }

  /** 取非空的 MainController 子服务；未连接时抛错写明字段名 */
  private need<T>(value: T | null | undefined, field: string): T {
    if (value === null || value === undefined || isNull(value as unknown as object)) {
      throw new Error(`MainController.${field} 未连接，无法执行该测试辅助`)
    }
    return value
  }

  /** 当前板子的 board_id */
  boardId(): string {
    const id = getActiveBoard().board_id
    if (typeof id !== "string" || id.length === 0) throw new Error("当前板子没有 board_id")
    return id
  }

  // ---------- 对齐 ----------

  /** 是否已对齐（AlignmentController.isAligned） */
  isAligned(): boolean {
    return this.need(this.main().alignment, "alignment").isAligned()
  }

  /**
   * 生成对齐用的两个角点：1 号角为板面左上角、2 号角为右下角，落在 center 为中心的水平桌面上，
   * 对角距离恰好等于板子对角线（缩放比 1.0）。
   */
  cornerHits(center: {x: number; y: number; z: number} = DEFAULT_TABLE_CENTER): [PinchHit, PinchHit] {
    const d = getBoardDims(getActiveBoard())
    const dx = d.widthCm / 2
    const dz = d.heightCm / 2
    const up = {x: 0, y: 1, z: 0}
    return [
      {point: {x: center.x - dx, y: center.y, z: center.z - dz}, normal: up},
      {point: {x: center.x + dx, y: center.y, z: center.z + dz}, normal: up},
    ]
  }

  /** 由 cornerHits 计算对齐位姿（用于 alignBoardByRestore 与断言） */
  alignedPose(center: {x: number; y: number; z: number} = DEFAULT_TABLE_CENTER): AlignmentPose {
    const [p1, p2] = this.cornerHits(center)
    const d = getBoardDims(getActiveBoard())
    // Lens Studio 的 TS 配置不收窄判别联合，这里显式转成可选字段的形状
    const r = poseFromCorners(p1, p2, d.widthMm, d.heightMm) as {ok: boolean; pose?: AlignmentPose; reason?: string}
    if (r.ok !== true || r.pose === undefined) throw new Error("测试角点未通过 poseFromCorners：" + String(r.reason))
    return r.pose
  }

  /** 等待扫描完成（snapshot.scanned）并让叠加层透明度缓动稳定 */
  async waitScanned(): Promise<void> {
    await this.waitUntil(() => this.main().getSnapshot().scanned, 8000, "扫描完成（snapshot.scanned）")
    await sleep(700)
  }

  /**
   * 两角点对齐（测试替身，见文件顶部说明）：依次送入 1 号角与 2 号角，等待对齐成功与扫描完成。
   * 已对齐时不重复捏合，只等待扫描完成；返回时叠加层已显示、Next/Back 已可用。
   */
  async alignBoard(center: {x: number; y: number; z: number} = DEFAULT_TABLE_CENTER): Promise<void> {
    const main = this.main()
    const align = this.need(main.alignment, "alignment")
    if (!align.isAligned()) {
      const input = this.need(main.input, "input")
      const bag = input as unknown as {cornerEvent?: {invoke(hit: PinchHit): void}}
      if (bag.cornerEvent === undefined || typeof bag.cornerEvent.invoke !== "function") {
        throw new Error("InputService.cornerEvent 不存在（产品内部字段被改名？），请改用 alignBoardByRestore()")
      }
      const [p1, p2] = this.cornerHits(center)
      bag.cornerEvent.invoke(p1)
      await sleep(300)
      bag.cornerEvent.invoke(p2)
      await this.waitUntil(() => align.isAligned(), 3000, "两角点对齐成功（AlignmentController.isAligned）")
    }
    await this.waitScanned()
  }

  /** 备用对齐：直接 restore 一个由 poseFromCorners 生成的位姿，走"恢复位姿"分支（同样会播放扫描并保存记录） */
  async alignBoardByRestore(center: {x: number; y: number; z: number} = DEFAULT_TABLE_CENTER): Promise<void> {
    const align = this.need(this.main().alignment, "alignment")
    if (!align.isAligned()) {
      align.restore(this.alignedPose(center))
      await this.waitUntil(() => align.isAligned(), 3000, "restore 后进入已对齐状态")
    }
    await this.waitScanned()
  }

  /** 点击 Re-align 按钮（真实交互）并等待回到未对齐状态 */
  async realign(): Promise<void> {
    const align = this.need(this.main().alignment, "alignment")
    await this.pressStepButton("realign")
    await this.waitUntil(() => !align.isAligned(), 3000, "重新对齐后回到未对齐状态")
    await sleep(300)
  }

  // ---------- 按钮 ----------

  /** StepButtons 创建的按钮 Interactable（名称 StepButton_next 等；按钮隐藏时找不到会抛错） */
  stepButton(id: StepButtonId): ReturnType<typeof findInteractableByName> {
    return this.interactable("StepButton_" + id)
  }

  /** SettingsPanel 创建的设置按钮 Interactable（名称 SettingsRow_language 等） */
  settingsRow(id: SettingsRowId): ReturnType<typeof findInteractableByName> {
    return this.interactable("SettingsRow_" + id)
  }

  /** 按钮当前是否可用（灰色即不可用）；按钮未创建时返回 null */
  isStepButtonEnabled(id: StepButtonId): boolean | null {
    return this.need(this.main().stepButtons, "stepButtons").isButtonEnabled(id)
  }

  /** 点击一个 Step 按钮（仅触发一次，不等待结果） */
  async pressStepButton(id: StepButtonId): Promise<void> {
    await this.trigger(this.stepButton(id))
    await sleep(300)
  }

  /** 点击设置按钮一次 */
  async pressSettingsRow(id: SettingsRowId): Promise<void> {
    await this.trigger(this.settingsRow(id))
    await sleep(300)
  }

  /** 点击 Next，等待已完成数 +1（最后一个焊盘则等待 finished）；Next 灰色或超时会抛错 */
  async pressNext(): Promise<void> {
    const main = this.main()
    const before = main.getSnapshot()
    await this.pressStepButton("next")
    await this.waitUntil(
      () => {
        const s = main.getSnapshot()
        return s.doneCount === before.doneCount + 1 || s.finished
      },
      3000,
      `Next 之后已完成数 ${before.doneCount} → ${before.doneCount + 1}`,
    )
  }

  /** 点击 Back，等待已完成数 -1；没有可撤销记录或超时会抛错 */
  async pressBack(): Promise<void> {
    const main = this.main()
    const before = main.getSnapshot()
    await this.pressStepButton("back")
    await this.waitUntil(
      () => main.getSnapshot().doneCount === before.doneCount - 1,
      3000,
      `Back 之后已完成数 ${before.doneCount} → ${before.doneCount - 1}`,
    )
  }

  /** 连续点击 Next n 次 */
  async pressNextTimes(n: number): Promise<void> {
    for (let i = 0; i < n; i++) await this.pressNext()
  }

  /** 点击模式开关一次 */
  async toggleMode(): Promise<void> {
    await this.trigger(this.interactable("ModeSwitch"))
    await sleep(500)
  }

  /** 保证当前为指定模式（需要已对齐并显示模式开关） */
  async ensureMode(mode: Mode): Promise<void> {
    if (this.main().getSnapshot().mode !== mode) await this.toggleMode()
    await this.waitUntil(() => this.main().getSnapshot().mode === mode, 2000, "模式切换为 " + mode)
  }

  // ---------- 读取进度与完成文字 ----------

  /** 进度与完成状态汇总（只读） */
  progressInfo(): ProgressInfo {
    const main = this.main()
    const s = main.getSnapshot()
    const bar = main.progressBar.getProgress()
    return {
      done: s.doneCount,
      total: s.total,
      current: s.current,
      mode: s.mode,
      finished: s.finished,
      scanned: s.scanned,
      barDone: bar.done,
      barTotal: bar.total,
      barVisible: main.progressBar.isVisible(),
      bannerShown: main.banner.isShown(),
    }
  }

  /** 完成提示的文字（如 "All 24 soldered"）；提示未显示时返回 null */
  completionText(): string | null {
    const banner = this.main().banner
    if (!banner.isShown()) return null
    const host = banner.getSceneObject()
    for (let i = 0; i < host.getChildrenCount(); i++) {
      const child = host.getChild(i)
      if (child.name === "CompletionBannerText") {
        const text = child.getComponent("Component.Text") as Text
        return isNull(text) ? null : text.text
      }
    }
    return null
  }

  // ---------- 持久化记录 ----------

  /** 读取持久化存储里本板的对齐记录；无记录或存储不可用返回 null */
  savedAlignment(): AlignmentRecord | null {
    const store = createPersistentStore("LEAF")
    return store === null ? null : loadAlignment(store, this.boardId())
  }

  /** 读取持久化存储里本板的进度记录；无记录或存储不可用返回 null */
  savedProgress(): ProgressRecord | null {
    const store = createPersistentStore("LEAF")
    return store === null ? null : loadProgress(store, this.boardId())
  }

  /** 等待本板进度记录里的已完成数等于 doneCount（ProgressService 0.5 s 内合并写入） */
  async waitSavedProgress(doneCount: number, timeoutMs: number = 2500): Promise<void> {
    await this.waitUntil(() => {
      const r = this.savedProgress()
      return r !== null && r.done.length === doneCount
    }, timeoutMs, `进度记录保存 ${doneCount} 个已完成焊盘`)
  }

  /** 等待本板对齐记录出现（对齐成功后 AnchorService 异步保存） */
  async waitSavedAlignment(timeoutMs: number = 2500): Promise<void> {
    await this.waitUntil(() => this.savedAlignment() !== null, timeoutMs, "对齐记录保存")
  }

  /**
   * 只读预演"重启后恢复进度"：用产品的 ProgressService.restore 对一个全新状态应用存储记录，
   * 返回恢复出的已完成数与模式，不改动运行中的状态与存储。
   */
  peekRestoredProgress(): {done: number; mode: Mode} {
    const main = this.main()
    const progress = this.need(main.progress, "progress")
    const board = getActiveBoard()
    const s = progress.restore(board, createState(board))
    return {done: s.done.size, mode: s.mode}
  }

  /**
   * 触发产品的"启动恢复"路径：AnchorService.restore(boardId) → onRestored → AlignmentController.restore。
   * 仅在 preview 模式（读存储位姿）有意义；无对齐记录时会触发 onRestoreFailed，状态不变。
   */
  triggerAnchorRestore(): void {
    this.need(this.main().anchor, "anchor").restore(this.boardId())
  }

  // ---------- 场景之间的清理 ----------

  /** 设置面板恢复缺省值（en / right / 位号关），并写回存储 */
  resetSettings(): void {
    const settings = this.need(this.main().settings, "settings")
    settings.setLanguage("en")
    settings.setHand("right")
    settings.setShowReference(false)
  }

  /**
   * 清空本板对齐与进度记录并回到"未对齐、新手模式、从头开始"：
   *   1. 已对齐时先切回新手模式（需模式开关可见）；
   *   2. 触发 Clear progress（清存档并重置内存状态）；
   *   3. 触发重新对齐（清除对齐记录并隐藏扫描后视图）；
   *   4. 直接删除存储里本板的两条记录，保证异步清除未完成时也干净。
   * 每个场景开头先调用本方法，保证场景之间互不影响。
   */
  async resetBoardState(): Promise<void> {
    const main = this.main()
    const align = this.need(main.alignment, "alignment")
    if (align.isAligned() && main.getSnapshot().scanned) {
      if (main.getSnapshot().mode !== "beginner") await this.ensureMode("beginner")
    }
    const steps = this.need(main.stepButtons, "stepButtons")
    const clearBag = steps as unknown as {clearEvent?: {invoke(): void}}
    if (clearBag.clearEvent === undefined || typeof clearBag.clearEvent.invoke !== "function") {
      throw new Error("StepButtons.clearEvent 不存在（产品内部字段被改名？）")
    }
    clearBag.clearEvent.invoke()
    if (align.isAligned()) {
      this.need(main.input, "input").emitRealign()
      await this.waitUntil(() => !align.isAligned(), 3000, "重新对齐后回到未对齐状态")
    }
    await sleep(300)
    const store = createPersistentStore("LEAF")
    if (store !== null) {
      const id = this.boardId()
      store.remove(progressKey(id))
      store.remove(alignmentKey(id))
    }
    await sleep(300)
    if (this.savedAlignment() !== null || this.savedProgress() !== null) {
      throw new Error("清空后本板记录仍然存在")
    }
  }

  // ---------- 烙铁 ----------

  /** 解析 "R1:1" */
  private parsePad(current: string): {ref: string; padId: string} {
    const i = current.indexOf(":")
    return {ref: current.substring(0, i), padId: current.substring(i + 1)}
  }

  /** 把 IronRoot 摆到使烙铁尖正好在指定焊盘上方（高度 0）的位置；返回是否成功 */
  placeTipAtPad(current: string): void {
    const main = this.main()
    const {ref, padId} = this.parsePad(current)
    const mm = main.getPadMm(ref, padId)
    if (!mm) throw new Error(`MainController 不认识焊盘 ${current}`)
    const world = main.iron.virtualTable.boardMmToWorld(mm.xMm, mm.yMm, 0)
    if (!world) throw new Error("VirtualTable.boardMmToWorld 返回 null")
    this.placeTipAtWorld(world)
  }

  placeTipAtWorld(world: vec3): void {
    const main = this.main()
    const rootT = main.iron.getSceneObject().getTransform()
    const tipPos = main.iron.ironTip.getTransform().getWorldPosition()
    const offset = tipPos.sub(rootT.getWorldPosition())
    rootT.setWorldPosition(world.sub(offset))
  }

  /**
   * 完成当前目标焊盘：把烙铁尖摆到目标上，真实抓住烙铁（SIK 拖拽，向量为零）并停留 HOLD_MS。
   * 返回被完成的焊盘（"位号:焊盘号"）。
   */
  async solderCurrentPad(): Promise<string> {
    const cur = this.main().getSnapshot().current
    if (cur === null) throw new Error("当前没有目标焊盘")
    this.placeTipAtPad(cur)
    await sleep(300)
    // 实测：LEAF 的间接拖拽在抓取成立后会把烙铁按射线命中点拽离原位（板面上方 120 mm 以上），
    // 而关闭平移会让 InteractableManipulation 失去全部能力并结束抓取。
    // 测试替身：在每帧 onManipulationUpdate（变换已写入之后）把烙铁尖钉回焊盘，抓取状态保持真实。
    const manip = this.interactable("IronRoot").getSceneObject().getComponent(
      InteractableManipulation.getTypeName(),
    ) as InteractableManipulation
    if (isNull(manip)) throw new Error("IronRoot 上没有 InteractableManipulation")
    const unpin = manip.onManipulationUpdate.add(() => this.placeTipAtPad(cur))
    try {
      await this.drag(this.interactable("IronRoot"), vec3.zero(), HOLD_MS)
    } finally {
      unpin()
    }
    return cur
  }
}
