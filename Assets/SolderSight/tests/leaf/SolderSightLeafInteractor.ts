// SolderSight 的 LEAF 公共辅助：查找场景组件、点击按钮、把烙铁尖放到焊盘并抓住停留。
// 所有场景节点名称均已在场景中核对：SolderSightMain、ScanButton、ModeSwitch（ModeToggle 运行时创建）、
// IronRoot、IronConfirmButton、CompletionBannerText。
//
// 说明：LEAF 的拖拽只能按"每帧向量"移动，无法精确把烙铁尖带到某个毫米坐标。
// 因此"把烙铁尖放到焊盘上"由本辅助直接设置 IronRoot 的世界位置（测试替身），
// 之后的"抓取并停留"仍通过真实的 SIK 交互（drag，向量为零）完成，走产品里的 Interactable → 停留判定流程。

import {DefaultLeafInteractor} from "Leaf.lspkg/Interactors/interactor/DefaultLeafInteractor"
import {findInteractableByName} from "Leaf.lspkg/Interactors/InteractableUtils"
import {findSceneObjectByName, sleep} from "Leaf.lspkg/Utils/common/Utils"
import {InteractableManipulation} from "InteractionKit.lspkg/Components/Interaction/InteractableManipulation/InteractableManipulation"
import {MainController} from "../../views/MainController"

/** 停留阈值 1.5 s + 余量；余量不能超过一个完整停留周期，否则会连带完成下一个相邻焊盘 */
export const HOLD_MS = 2400

export class SolderSightLeafInteractor extends DefaultLeafInteractor {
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

  /** 点击 Scan board 按钮并等待扫描动画结束 */
  async pressScanAndWait(): Promise<void> {
    await this.trigger(this.interactable("ScanButton"))
    await this.waitUntil(() => this.main().getSnapshot().scanned, 8000, "扫描完成（snapshot.scanned）")
    // 让叠加层的透明度缓动稳定
    await sleep(700)
  }

  /** 点击模式开关一次 */
  async toggleMode(): Promise<void> {
    await this.trigger(this.interactable("ModeSwitch"))
    await sleep(500)
  }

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
