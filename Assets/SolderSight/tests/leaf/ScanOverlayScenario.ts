// 完成标准 1 与 4：按下 Scan board 后出现 24 个元件的数值（无位号）；极性元件与 TF 卡座有线框和箭头。
// 只能断言"是否生成并显示、文字内容、线框数量"，不能断言"数值是否对齐焊盘"（需人工目视）。

import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {SolderSightLeafInteractor} from "./SolderSightLeafInteractor"

@component
export class ScanOverlayScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500)
    const t = new SolderSightLeafInteractor()
    const main = t.main()

    // 扫描前：叠加层隐藏，完成提示隐藏
    const pre = main.getSnapshot()
    expect(pre.ready).toBe(true)
    expect(pre.scanned).toBe(false)
    expect(main.overlay.getShownComponentCount()).toBe(0)
    expect(main.banner.isShown()).toBe(false)

    await t.pressScanAndWait()

    // 完成标准 1：全部 24 个元件出现，每个都有数值文字且不是位号
    const refs = main.overlay.getComponentRefs()
    expect(refs.length).toBe(24)
    expect(main.overlay.getShownComponentCount()).toBe(24)
    for (const ref of refs) {
      const info = main.overlay.getComponentInfo(ref)!
      expect(info.shown).toBe(true)
      expect(info.label.length).toBeGreaterThan(0)
      expect(info.label === ref).toBe(false)
      expect(info.labelAlpha).toBeGreaterThan(0)
    }

    // 完成标准 4：D2、U11、Q1、U13（TF 卡座）有线框（4 条）+ 箭头（3 条）至少 7 个线片；普通电阻没有线框
    for (const ref of ["D2", "U11", "Q1", "U13"]) {
      const info = main.overlay.getComponentInfo(ref)
      expect(info === null).toBe(false)
      expect(info!.lineCount).toBeGreaterThan(6)
    }
    const r1 = main.overlay.getComponentInfo("R1")
    expect(r1 === null).toBe(false)
    expect(r1!.lineCount).toBeLessThan(7)
  }
}
