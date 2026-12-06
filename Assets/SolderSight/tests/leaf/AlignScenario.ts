// 需求 25.1：两角点对齐之后，叠加层可见。
// 对齐前：未对齐、叠加层不显示、Next/Back 不可用；
// 对齐后：已对齐、BoardRoot 位姿与理论位姿一致、扫描完成、叠加层上当前元件可见且目标焊盘高亮、进度为 0、对齐记录已保存。
// 角点捏合用测试替身（见 SolderSightLeafInteractor 顶部说明），真实手在桌面捏合属鼠标路径与真机验证。

import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {SolderSightLeafInteractor} from "./SolderSightLeafInteractor"

@component
export class AlignScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500)
    const t = new SolderSightLeafInteractor()
    const main = t.main()
    await t.resetBoardState()
    t.resetSettings()

    // 对齐前
    expect(t.isAligned()).toBe(false)
    expect(main.getSnapshot().scanned).toBe(false)
    expect(t.savedAlignment() === null).toBe(true)
    const before = main.getSnapshot()
    expect(before.current === null).toBe(false)
    const curRef = before.currentRef!
    expect(main.overlay.getComponentInfo(curRef)!.shown).toBe(false)

    // 两角点对齐
    await t.alignBoard()
    expect(t.isAligned()).toBe(true)
    const info = t.progressInfo()
    expect(info.scanned).toBe(true)
    expect(info.done).toBe(0)
    expect(info.mode).toBe("beginner")
    expect(info.bannerShown).toBe(false)

    // 板子位姿等于由两角点算出的位姿（中心为两点中点，板法线朝上）
    const pose = t.alignedPose()
    const boardPos = main.alignment.boardRoot.getTransform().getWorldPosition()
    expect(Math.abs(boardPos.x - pose.center.x)).toBeLessThan(0.05)
    // 高度方向允许场景里设置的抬高距离（liftCm，避免与桌面共面闪烁）
    expect(Math.abs(boardPos.y - pose.center.y - main.alignment.liftCm)).toBeLessThan(0.05)
    expect(Math.abs(boardPos.z - pose.center.z)).toBeLessThan(0.05)

    // 叠加层可见：当前元件显示，目标焊盘高亮
    await sleep(800)
    const curInfo = main.overlay.getComponentInfo(curRef)!
    expect(curInfo.shown).toBe(true)
    expect(Math.max(...curInfo.padAlphas)).toBeGreaterThan(0.9)
    expect(main.overlay.getShownComponentCount()).toBeGreaterThan(0)

    // 对齐后 Next 可用、Back 不可用（还没有可撤销的记录）
    expect(t.isStepButtonEnabled("next")).toBe(true)
    expect(t.isStepButtonEnabled("back")).toBe(false)

    // 对齐记录已保存，且板号一致
    await t.waitSavedAlignment()
    const rec = t.savedAlignment()!
    expect(rec.boardId).toBe(t.boardId())
    expect(Math.abs(rec.pose.center.x - pose.center.x)).toBeLessThan(0.05)
    expect(Math.abs(rec.pose.center.z - pose.center.z)).toBeLessThan(0.05)
  }
}
