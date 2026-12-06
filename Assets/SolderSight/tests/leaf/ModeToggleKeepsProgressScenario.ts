// tasks.md 场景"模式切换"：切换新手/老手模式不丢失已完成状态（需求 5.5 / 1.5）。

import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {SolderSightLeafInteractor} from "./SolderSightLeafInteractor"

@component
export class ModeToggleKeepsProgressScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500)
    const t = new SolderSightLeafInteractor()
    const main = t.main()
    await t.resetBoardState()
    t.resetSettings()
    await t.alignBoard()

    // 先真实完成一个焊盘（相对断言：以当前已完成数为基准）
    const before = main.getSnapshot()
    await t.solderCurrentPad()
    await t.waitUntil(() => main.getSnapshot().doneCount === before.doneCount + 1, 4000, "完成一个焊盘")
    const afterSolder = main.getSnapshot()
    expect(afterSolder.mode).toBe("beginner")
    expect(main.progressBar.isVisible()).toBe(true)
    expect(main.progressBar.getProgress().done).toBe(afterSolder.doneCount)

    // 切到老手：模式变化，已完成数与当前目标不变，进度条随模式隐藏
    await t.toggleMode()
    const expert = main.getSnapshot()
    expect(expert.mode).toBe("expert")
    expect(expert.doneCount).toBe(afterSolder.doneCount)
    expect(expert.current).toBe(afterSolder.current)
    expect(main.progressBar.isVisible()).toBe(false)

    // 切回新手：已完成数仍不变，进度条恢复并显示同一进度
    await t.toggleMode()
    const back = main.getSnapshot()
    expect(back.mode).toBe("beginner")
    expect(back.doneCount).toBe(afterSolder.doneCount)
    expect(main.progressBar.isVisible()).toBe(true)
    expect(main.progressBar.getProgress().done).toBe(afterSolder.doneCount)
  }
}
