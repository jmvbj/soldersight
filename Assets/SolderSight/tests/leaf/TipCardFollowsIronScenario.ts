// 完成标准 5（跟随与显隐部分）：提示卡跟着烙铁移动，烙铁离开板子时收起。
// 卡片是否贴在手柄一侧、是否遮挡烙铁尖属于视觉判断，不在此断言（需人工检查）。

import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {SolderSightLeafInteractor} from "./SolderSightLeafInteractor"

@component
export class TipCardFollowsIronScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500)
    const t = new SolderSightLeafInteractor()
    const main = t.main()
    await t.resetBoardState()
    t.resetSettings()
    await t.alignBoard()

    const cur = main.getSnapshot().current!
    t.placeTipAtPad(cur)
    await sleep(500)
    expect(main.tipCard.isShown()).toBe(true)
    const cardObj = main.tipCard.getSceneObject()
    const p0 = cardObj.getTransform().getWorldPosition()

    // 把烙铁沿板面水平平移 3 厘米（仍在"靠近板子"范围内）：卡片跟着动
    const tip0 = main.iron.ironTip.getTransform().getWorldPosition()
    t.placeTipAtWorld(tip0.add(new vec3(3, 0, 0)))
    await sleep(500)
    expect(main.tipCard.isShown()).toBe(true)
    const p1 = cardObj.getTransform().getWorldPosition()
    expect(p1.distance(p0)).toBeGreaterThan(2)

    // 烙铁离开板子：卡片收起
    t.placeTipAtWorld(new vec3(0, 80, 0))
    await sleep(500)
    expect(main.tipCard.isShown()).toBe(false)
  }
}
