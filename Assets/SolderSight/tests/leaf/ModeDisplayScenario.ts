// 完成标准 2（v2 版，任务 18.3）：新手模式只高亮当前目标所在分组、其余焊盘不画；老手模式全部焊盘可见。
// 数值（13.2）：新手模式只显示当前分组；老手模式只给当前目标及 1 cm 内的元件显示数值，其余只留焊盘描边。
// 先 resetBoardState + alignBoard（没有 Scan 按钮）；元件数取自板子数据，不再写死 24。
// 用叠加层各焊盘片的"目标透明度"判断（当前 0.95 以上、待焊可见、不画为 0）。

import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {getActiveBoard} from "../../views/ActiveBoard"
import {SolderSightLeafInteractor} from "./SolderSightLeafInteractor"

@component
export class ModeDisplayScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500)
    const t = new SolderSightLeafInteractor()
    const main = t.main()
    await t.resetBoardState()
    t.resetSettings()
    await t.alignBoard()
    const total = getActiveBoard().components.length

    /** 数值显示的元件数（labelAlpha 目标值大于 0） */
    const labelCount = (): number => {
      let n = 0
      for (const ref of main.overlay.getComponentRefs()) {
        if (main.overlay.getComponentInfo(ref)!.labelAlpha > 0) n++
      }
      return n
    }

    // 新手模式：当前目标焊盘高亮，其余分组的焊盘不画；数值只显示当前分组
    expect(main.getSnapshot().mode).toBe("beginner")
    const curRef = main.getSnapshot().currentRef!
    const curInfo = main.overlay.getComponentInfo(curRef)!
    expect(Math.max(...curInfo.padAlphas)).toBeGreaterThan(0.9)
    expect(curInfo.labelAlpha).toBeGreaterThan(0)

    let dimmed = 0
    for (const ref of main.overlay.getComponentRefs()) {
      const info = main.overlay.getComponentInfo(ref)!
      if (Math.max(...info.padAlphas) < 0.2) dimmed++
    }
    expect(dimmed).toBeGreaterThan(0)
    const beginnerLabels = labelCount()
    expect(beginnerLabels).toBeGreaterThan(0)
    expect(beginnerLabels).toBeLessThan(total)

    // 老手模式：全部元件仍在，全部待焊焊盘可见；数值只给当前目标及其 1 cm 内的元件
    await t.toggleMode()
    expect(main.getSnapshot().mode).toBe("expert")
    await sleep(500)
    expect(main.overlay.getShownComponentCount()).toBe(total)
    for (const ref of main.overlay.getComponentRefs()) {
      const info = main.overlay.getComponentInfo(ref)!
      expect(Math.min(...info.padAlphas)).toBeGreaterThan(0.5)
    }
    expect(main.overlay.getComponentInfo(curRef)!.labelAlpha).toBeGreaterThan(0)
    const expertLabels = labelCount()
    expect(expertLabels).toBeGreaterThan(0)
    expect(expertLabels).toBeLessThan(total)

    // 切回新手模式：恢复"其余焊盘不画"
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
