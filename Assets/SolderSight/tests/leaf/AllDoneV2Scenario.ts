// 需求 25.4：全部焊完后显示 "All N soldered"。
// 逐个点 Next 56 次耗时过长，沿用 AllDoneScenario 的做法：运行时把 debugCompleteAll 置 true，随对齐扫描一次性完成全部焊盘，
// 用后恢复 false；完成后 Next 应灰色。Next 的逐步前进由 NextBackScenario 覆盖。
// 断言：完成文字 "All N soldered"（N = 元件总数）、进度 = 总数、完成焊盘留下小绿点（padAlpha 不为 0）、
// 元件淡出后 shown 为 false、进度条与提示卡收起。

import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {getActiveBoard} from "../../views/ActiveBoard"
import {SolderSightLeafInteractor} from "./SolderSightLeafInteractor"

@component
export class AllDoneV2Scenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500)
    const t = new SolderSightLeafInteractor()
    const main = t.main()
    await t.resetBoardState()
    t.resetSettings()

    expect(main.debugCompleteAll).toBe(false)
    expect(t.isAligned()).toBe(false)
    const total = getActiveBoard().components.length
    expect(total).toBeGreaterThan(0)

    // 对齐扫描完成时一次性完成全部焊盘；不论成败都恢复开关
    main.debugCompleteAll = true
    try {
      await t.alignBoard()
    } finally {
      main.debugCompleteAll = false
    }
    expect(main.debugCompleteAll).toBe(false)

    await t.waitUntil(() => t.progressInfo().finished, 4000, "全部完成（snapshot.finished）")
    const info = t.progressInfo()
    expect(info.done).toBe(info.total)
    expect(info.current === null).toBe(true)

    // 完成文字
    expect(info.bannerShown).toBe(true)
    expect(t.completionText()).toBe("All " + total + " soldered")

    // 完成后 Next 不可再点
    expect(t.isStepButtonEnabled("next")).toBe(false)

    // 闪绿 + 淡出之后：元件 gone、shown 为 false，但完成焊盘留下小绿点（padAlpha 不为 0）
    await sleep(1800)
    expect(main.overlay.getShownComponentCount()).toBe(0)
    const refs = main.overlay.getComponentRefs()
    expect(refs.length).toBe(total)
    for (const ref of refs) {
      const ci = main.overlay.getComponentInfo(ref)!
      expect(ci.shown).toBe(false)
      expect(ci.phase).toBe("gone")
      expect(ci.padAlphas.length).toBeGreaterThan(0)
      for (const a of ci.padAlphas) expect(a).toBeGreaterThan(0)
    }
    expect(main.tipCard.isShown()).toBe(false)
    expect(main.progressBar.isVisible()).toBe(false)
    expect(t.completionText()).toBe("All " + total + " soldered")
  }
}
