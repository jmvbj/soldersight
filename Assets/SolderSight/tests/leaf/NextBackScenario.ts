// 需求 25.2：点击 Next 后进度加 1，点击 Back 后进度减 1。
// 同时断言：目标焊盘随之前进与回退、进度条数值一致、起点处 Back 不可点。

import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {SolderSightLeafInteractor} from "./SolderSightLeafInteractor"

@component
export class NextBackScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500)
    const t = new SolderSightLeafInteractor()
    const main = t.main()
    await t.resetBoardState()
    t.resetSettings()
    await t.alignBoard()

    // 起点：进度 0，Back 灰色
    const p0 = t.progressInfo()
    expect(p0.done).toBe(0)
    expect(p0.current === null).toBe(false)
    expect(t.isStepButtonEnabled("back")).toBe(false)
    expect(t.isStepButtonEnabled("next")).toBe(true)

    // Next：进度 +1，目标前进，进度条同步
    await t.pressNext()
    const p1 = t.progressInfo()
    expect(p1.done).toBe(p0.done + 1)
    expect(p1.current).not.toBe(p0.current)
    expect(p1.barDone).toBe(p1.done)
    expect(t.isStepButtonEnabled("back")).toBe(true)

    // 再 Next 一次：进度 +1
    await t.pressNext()
    const p2 = t.progressInfo()
    expect(p2.done).toBe(p1.done + 1)
    expect(p2.barDone).toBe(p2.done)

    // Back：进度 -1，目标回到上一个
    await t.pressBack()
    const p3 = t.progressInfo()
    expect(p3.done).toBe(p2.done - 1)
    expect(p3.current).toBe(p1.current)
    expect(p3.barDone).toBe(p3.done)

    // 再 Back 回到起点：进度 0，目标回到最初目标，Back 再次灰色
    await t.pressBack()
    const p4 = t.progressInfo()
    expect(p4.done).toBe(0)
    expect(p4.current).toBe(p0.current)
    expect(t.isStepButtonEnabled("back")).toBe(false)
    expect(main.getSnapshot().finished).toBe(false)
  }
}
