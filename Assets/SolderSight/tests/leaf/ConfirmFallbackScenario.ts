// 简报风险项的后备方案：烙铁靠近目标焊盘后，捏合烙铁旁的 "Done" 按钮即可确认完成当前焊盘。
// 同时验证按钮只在靠近目标时出现。

import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {findSceneObjectByName, sleep} from "Leaf.lspkg/Utils/common/Utils"
import {findInteractableByName} from "Leaf.lspkg/Interactors/InteractableUtils"
import {SolderSightLeafInteractor} from "./SolderSightLeafInteractor"

@component
export class ConfirmFallbackScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500)
    const t = new SolderSightLeafInteractor()
    const main = t.main()
    await t.resetBoardState()
    t.resetSettings()
    await t.alignBoard()

    const host = findSceneObjectByName("IronConfirmButton")
    expect(host === undefined).toBe(false)

    // 烙铁远离板子：按钮不出现
    t.placeTipAtWorld(new vec3(0, 60, 0))
    await sleep(400)
    expect(host!.enabled).toBe(false)

    // 烙铁靠近目标焊盘（不抓取）：按钮出现，捏合后完成当前焊盘
    const s0 = main.getSnapshot()
    t.placeTipAtPad(s0.current!)
    await sleep(500)
    expect(host!.enabled).toBe(true)
    const button = findInteractableByName("IronConfirmButton", undefined, true)
    expect(button === undefined).toBe(false)
    await t.trigger(button!)
    await t.waitUntil(() => main.getSnapshot().doneCount === s0.doneCount + 1, 3000, "后备按钮完成一个焊盘")
    expect(main.getSnapshot().current).not.toBe(s0.current)
  }
}
