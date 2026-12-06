// 【已由 solder-all-done-v2（AllDoneV2Scenario.ts）替代，18.3 起不再在 LeafIndex 注册；文件保留以便对照。】
// 以下为 v1 说明；唯一改动：pressScanAndWait() 改为 alignBoard()，保证文件仍可编译。
// 完成标准 6：全部焊完后，完成提示 "All 24 soldered" 出现，板上不再有虚拟元件。
// 逐个真实焊 56 个焊盘每个需 ~2.5 秒，总计过长，因此在运行时（不改场景保存值）把
// MainController.debugCompleteAll 置为 true，再点 Scan board；场景重置后该值恢复为场景里保存的 false。
// 单个焊盘的真实停留完成流程由 StepAdvanceScenario 覆盖。

import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {findSceneObjectByName, sleep} from "Leaf.lspkg/Utils/common/Utils"
import {SolderSightLeafInteractor} from "./SolderSightLeafInteractor"

@component
export class AllDoneScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500)
    const t = new SolderSightLeafInteractor()
    const main = t.main()

    // 调试开关默认应为关；这里只在运行时打开
    expect(main.debugCompleteAll).toBe(false)
    main.debugCompleteAll = true
    try {
      await t.alignBoard()
    } finally {
      main.debugCompleteAll = false
    }

    await t.waitUntil(() => main.getSnapshot().finished, 4000, "全部完成（snapshot.finished）")
    const s = main.getSnapshot()
    expect(s.doneCount).toBe(s.total)
    expect(s.total).toBe(56)
    expect(s.current === null).toBe(true)

    // 完成提示出现，文字为 "All 24 soldered"
    expect(main.banner.isShown()).toBe(true)
    const bannerText = findSceneObjectByName("CompletionBannerText")
    expect(bannerText === undefined).toBe(false)
    const textComp = bannerText!.getComponent("Component.Text") as Text
    expect(textComp.text).toBe("All 24 soldered")

    // 闪绿 0.55 s + 淡出 0.75 s 之后：板上不再有虚拟元件，提示卡与进度条也已收起
    await sleep(1800)
    expect(main.overlay.getShownComponentCount()).toBe(0)
    for (const ref of main.overlay.getComponentRefs()) {
      expect(main.overlay.getComponentInfo(ref)!.shown).toBe(false)
    }
    expect(main.tipCard.isShown()).toBe(false)
    expect(main.progressBar.isVisible()).toBe(false)
    expect(main.banner.isShown()).toBe(true)
  }
}
