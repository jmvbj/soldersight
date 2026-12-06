// 需求 25.3：完成若干焊盘后"重新启动"，进度被恢复。
// 场景内无法真正重启 Lens，因此分两部分验证：
//   1. 点 Next 三次后，持久化存储里出现 3 条进度记录；用产品的 ProgressService.restore 对全新状态做只读预演，
//      恢复出的已完成数与模式与运行中一致（重启时 MainController 走的就是这条路径）；
//   2. 触发产品的启动恢复路径 AnchorService.restore → AlignmentController.restore，位姿被恢复、仍为已对齐，
//      且进度不变、对齐记录仍在。
// 真正的整体重启（重启 Lens / 真机锚点恢复）属手工与真机验证。

import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {SolderSightLeafInteractor} from "./SolderSightLeafInteractor"

const COUNT = 3

@component
export class PersistenceRestoreScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500)
    const t = new SolderSightLeafInteractor()
    const main = t.main()
    await t.resetBoardState()
    t.resetSettings()
    await t.alignBoard()
    await t.waitSavedAlignment()
    const poseBefore = t.savedAlignment()!.pose

    // 完成若干焊盘，进度被写入存储
    const start = t.progressInfo()
    await t.pressNextTimes(COUNT)
    await t.waitSavedProgress(COUNT)
    const rec = t.savedProgress()!
    expect(rec.boardId).toBe(t.boardId())
    expect(rec.done.length).toBe(COUNT)

    // 只读预演"重启后恢复进度"
    const restored = t.peekRestoredProgress()
    expect(restored.done).toBe(COUNT)
    expect(restored.mode).toBe(t.progressInfo().mode)

    // 触发启动恢复路径：位姿恢复后仍为已对齐，进度不变，对齐记录未丢
    const cur = t.progressInfo().current
    t.triggerAnchorRestore()
    await sleep(1500)
    await t.waitScanned()
    expect(t.isAligned()).toBe(true)
    const after = t.progressInfo()
    expect(after.done).toBe(start.done + COUNT)
    expect(after.current).toBe(cur)
    expect(t.savedProgress()!.done.length).toBe(COUNT)
    const poseAfter = t.savedAlignment()!.pose
    expect(Math.abs(poseAfter.center.x - poseBefore.center.x)).toBeLessThan(0.05)
    expect(Math.abs(poseAfter.center.z - poseBefore.center.z)).toBeLessThan(0.05)
    expect(main.getSnapshot().finished).toBe(false)
  }
}
