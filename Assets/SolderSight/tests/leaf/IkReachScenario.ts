// 可达性检查（IK 交互器）：用带手臂的 IK 虚拟用户去点 Scan board 按钮和模式开关。
// 够不到、被遮挡或只能走远场射线都会让 trigger 失败，这是真实的摆放问题而不是测试问题。

import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {findInteractableByName} from "Leaf.lspkg/Interactors/InteractableUtils"
import {createIKInteractor} from "Leaf.lspkg/Interactors/interactor/ik/visualizer/BitmojiAvatar"
import {SolderSightLeafInteractor} from "./SolderSightLeafInteractor"

@component
export class IkReachScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500)
    const helper = new SolderSightLeafInteractor()
    const main = helper.main()

    // IK 交互器必须在 run() 内创建
    const ik = createIKInteractor()
    const scanButton = findInteractableByName("ScanButton", undefined, true)
    expect(scanButton === undefined).toBe(false)
    await ik.trigger(scanButton!)
    await helper.waitUntil(() => main.getSnapshot().scanned, 8000, "IK 点击 Scan 后扫描完成")
    await sleep(700)

    const modeSwitch = findInteractableByName("ModeSwitch", undefined, true)
    expect(modeSwitch === undefined).toBe(false)
    await ik.trigger(modeSwitch!)
    await sleep(500)
    expect(main.getSnapshot().mode).toBe("expert")
  }
}
