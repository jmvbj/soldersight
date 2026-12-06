// 完成标准 2：新手模式只高亮当前目标所在分组、其余变暗；老手模式显示全部元件。
// 用叠加层各焊盘片的"目标透明度"判断（当前 0.95、待焊 0.55、变暗 0.14）。

import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {SolderSightLeafInteractor} from "./SolderSightLeafInteractor"

@component
export class ModeDisplayScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500)
    const t = new SolderSightLeafInteractor()
    const main = t.main()
    await t.pressScanAndWait()

    // 新手模式
    expect(main.getSnapshot().mode).toBe("beginner")
    const curRef = main.getSnapshot().currentRef!
    const curInfo = main.overlay.getComponentInfo(curRef)!
    expect(Math.max(...curInfo.padAlphas)).toBeGreaterThan(0.9)

    let dimmed = 0
    for (const ref of main.overlay.getComponentRefs()) {
      const info = main.overlay.getComponentInfo(ref)!
      if (Math.max(...info.padAlphas) < 0.2) dimmed++
    }
    expect(dimmed).toBeGreaterThan(0)

    // 老手模式：全部元件显示，且没有任何焊盘处于"变暗"状态
    await t.toggleMode()
    expect(main.getSnapshot().mode).toBe("expert")
    await sleep(500)
    expect(main.overlay.getShownComponentCount()).toBe(24)
    for (const ref of main.overlay.getComponentRefs()) {
      const info = main.overlay.getComponentInfo(ref)!
      expect(Math.min(...info.padAlphas)).toBeGreaterThan(0.5)
    }

    // 切回新手模式：恢复变暗
    await t.toggleMode()
    expect(main.getSnapshot().mode).toBe("beginner")
    await sleep(500)
    let dimmedAgain = 0
    for (const ref of main.overlay.getComponentRefs()) {
      const info = main.overlay.getComponentInfo(ref)!
      if (Math.max(...info.padAlphas) < 0.2) dimmedAgain++
    }
    expect(dimmedAgain).toBeGreaterThan(0)
  }
}
