// 完成标准 3 与 5（内容部分）：抓起烙铁，烙铁尖停在目标焊盘约 1.5 秒，该焊盘完成并自动切换到下一目标；
// 烙铁靠近板子时提示卡显示该元件的温度、烙铁头与要点。
// 烙铁尖的摆放用测试替身（见 SolderSightLeafInteractor 顶部说明），抓取与停留走真实交互。

import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {SolderSightLeafInteractor} from "./SolderSightLeafInteractor"

@component
export class StepAdvanceScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500)
    const t = new SolderSightLeafInteractor()
    const main = t.main()
    await t.resetBoardState()
    t.resetSettings() // 语言缺省 en：提示卡为 "Temp: …" / "Tip: …"
    await t.alignBoard()

    const s0 = main.getSnapshot()
    expect(s0.current === null).toBe(false)
    const cur0 = s0.current!

    // 烙铁靠近目标焊盘：提示卡显示且内容完整（完成标准 5 的内容部分）
    t.placeTipAtPad(cur0)
    await sleep(500)
    expect(main.tipCard.isShown()).toBe(true)
    expect(main.tipCard.getTarget()!.ref).toBe(s0.currentRef)
    const lines = main.tipCard.getContentLines().join("\n")
    expect(lines.includes("Temp:")).toBe(true)
    expect(lines.includes("Tip:")).toBe(true)

    // 抓取并停留 → 完成一个焊盘
    await t.solderCurrentPad()
    await t.waitUntil(() => main.getSnapshot().doneCount === s0.doneCount + 1, 4000, "停留完成一个焊盘")
    const s1 = main.getSnapshot()
    expect(s1.doneCount).toBe(s0.doneCount + 1)
    expect(s1.current === null).toBe(false)
    expect(s1.current).not.toBe(cur0)
    expect(main.progressBar.getProgress().done).toBe(s1.doneCount)

    // 新目标：提示卡跟到新元件，叠加层上新目标焊盘高亮
    expect(main.tipCard.getTarget()!.ref).toBe(s1.currentRef)
    await sleep(1600)
    const curInfo = main.overlay.getComponentInfo(s1.currentRef!)!
    expect(Math.max(...curInfo.padAlphas)).toBeGreaterThan(0.9)

    // v2：已完成的焊盘不再高亮，但留下 1 mm 绿点，padAlpha 不为 0（闪绿结束后只剩小绿点）
    const doneRef = cur0.substring(0, cur0.indexOf(":"))
    const donePad = cur0.substring(cur0.indexOf(":") + 1)
    const doneInfo = main.overlay.getComponentInfo(doneRef)!
    const idx = doneInfo.padIds.indexOf(donePad)
    expect(idx).toBeGreaterThan(-1)
    expect(doneInfo.padAlphas[idx]).toBeGreaterThan(0)
  }
}
