// 完成标准 1 与 4（v2 版，任务 18.3）：两角点对齐之后，叠加层出现；数值按 13.2 的规则显示；极性元件与 TF 卡座有线框和箭头。
// 与 v1 的区别：
//   - 没有 Scan board 按钮，改为先 resetBoardState + alignBoard；
//   - 新手模式只给"当前目标元件"（及未被压制的当前分组元件）显示数值，其余为 0，不再要求全部元件 labelAlpha > 0；
//   - 因标签冲突默认隐藏数值的元件（R6、R8、C5、C12、C15、C32），非当前目标时 labelAlpha 必须为 0；
//   - 元件数量、数值文字取自板子数据，不再写死 24；位号标签默认关闭（refLabelAlpha 为 0）。
// 只能断言"是否生成并显示、文字内容、线框数量"，不能断言"数值是否对齐焊盘"（需人工目视）。

import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {getActiveBoard} from "../../views/ActiveBoard"
import {SolderSightLeafInteractor} from "./SolderSightLeafInteractor"

/** 13.2：因标签冲突默认隐藏数值的元件（仅在该元件成为当前目标或刚完成时显示） */
const DEFAULT_HIDDEN_LABEL_REFS = ["R6", "R8", "C5", "C12", "C15", "C32"]

@component
export class ScanOverlayScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500)
    const t = new SolderSightLeafInteractor()
    const main = t.main()
    await t.resetBoardState()
    t.resetSettings()

    const board = getActiveBoard()
    const total = board.components.length
    expect(total).toBeGreaterThan(0)

    // 对齐前：叠加层隐藏，完成提示隐藏
    const pre = main.getSnapshot()
    expect(pre.ready).toBe(true)
    expect(pre.scanned).toBe(false)
    expect(main.overlay.getShownComponentCount()).toBe(0)
    expect(main.banner.isShown()).toBe(false)

    await t.alignBoard()
    await sleep(500)

    // 完成标准 1：全部元件已生成并显示，数值文字取自板子数据、不是位号
    const refs = main.overlay.getComponentRefs()
    expect(refs.length).toBe(total)
    expect(main.overlay.getShownComponentCount()).toBe(total)
    for (const c of board.components) {
      const info = main.overlay.getComponentInfo(c.ref)
      expect(info === null).toBe(false)
      expect(info!.shown).toBe(true)
      // 显示值 = 板子数据 value 去掉 "_" 之后的后缀（测试点显示 TP）
      expect(info!.label.length).toBeGreaterThan(0)
      expect(c.type === "testpoint" ? info!.label === "TP" : c.value.indexOf(info!.label) === 0).toBe(true)
      expect(info!.label === c.ref).toBe(false)
      // 位号标签默认关闭
      expect(info!.refLabelAlpha).toBe(0)
    }

    // 13.2：新手模式的数值显示规则
    const curRef = main.getSnapshot().currentRef!
    expect(main.overlay.getComponentInfo(curRef)!.labelAlpha).toBeGreaterThan(0)
    let shownLabels = 0
    for (const ref of refs) {
      if (main.overlay.getComponentInfo(ref)!.labelAlpha > 0) shownLabels++
    }
    expect(shownLabels).toBeGreaterThan(0)
    // 只显示当前分组：不会所有元件都显示数值
    expect(shownLabels).toBeLessThan(total)
    for (const ref of DEFAULT_HIDDEN_LABEL_REFS) {
      if (ref === curRef) continue
      const info = main.overlay.getComponentInfo(ref)
      if (info === null) continue // 换了别的板子数据时该位号可能不存在
      expect(info.labelAlpha).toBe(0)
    }

    // 完成标准 4：有 polarity 字段的元件、connector 类型与 U13（TF 卡座）有线框（4 条）+ 箭头（3 条）至少 7 个线片；其余没有线框
    let outlined = 0
    for (const c of board.components) {
      const info = main.overlay.getComponentInfo(c.ref)!
      const hasOutline = c.polarity !== undefined || c.type === "connector" || c.ref === "U13"
      if (hasOutline) {
        outlined++
        expect(info.lineCount).toBeGreaterThan(6)
      } else {
        expect(info.lineCount).toBeLessThan(7)
      }
    }
    expect(outlined).toBeGreaterThan(0)
  }
}
