// 可达性检查（IK 交互器，v2 版，任务 18.3）：用带手臂的 IK 虚拟用户依次捏
//   StepButtons 的 Next / Back、SettingsPanel 的 language 按钮、ModeToggle 的 ModeSwitch。
// 够不到、被遮挡或只能走远场射线都会让 trigger 失败，这是真实的摆放问题而不是测试问题；
// 不得用 DefaultLeafInteractor 之类的非 IK 交互器替代。
// v1 失败原因：IK 手捏倾斜 60° 的 ModeSwitch 时 hoverEnter convergence_timeout。
// 注意：IK 可达性（能否捏到）与画面可见性（预览相机画面里是否看得到）是两件事；
//   每个目标开始前输出 inFoV（画面可见性）与 indirect（是否超出手臂直接可达），分别记录。

import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {findSceneObjectByName, sleep} from "Leaf.lspkg/Utils/common/Utils"
import {findInteractableByName} from "Leaf.lspkg/Interactors/InteractableUtils"
import {createIKInteractor} from "Leaf.lspkg/Interactors/interactor/ik/visualizer/BitmojiAvatar"
import {IKBodyInteractor} from "Leaf.lspkg/Interactors/interactor/ik/IKBodyInteractor"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {SolderSightLeafInteractor} from "./SolderSightLeafInteractor"

/** 单个 IK trigger 的上限；LEAF 的直接触碰路径在目标不在相机视野内时会无限等待，这里给出明确的失败原因 */
const TRIGGER_LIMIT_MS = 15000
/** IK 虚拟人头部相对板中心的位置（厘米）：上方 30、向用户一侧 30，距板中心约 42 cm */
const HEAD_UP_CM = 30
const HEAD_BACK_CM = 30

@component
export class IkReachScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500)
    const helper = new SolderSightLeafInteractor()
    const main = helper.main()
    await helper.resetBoardState()
    helper.resetSettings()
    // 对齐用测试替身（见 SolderSightLeafInteractor 顶部说明）；对齐之后才有 Next/Back/模式开关。
    // 必须把板子对齐到场景里虚拟桌面的真实位置（VirtualTable 世界坐标，场景中为 (0, -20, -40)），
    // 不能用辅助的缺省中心（世界原点）：那里靠近默认相机，板子和按钮会落在 IK 虚拟人的身后（实测 unreachable_behind）。
    const table = findSceneObjectByName("VirtualTable")
    expect(table === undefined || table === null).toBe(false)
    const tp = table!.getTransform().getWorldPosition()
    await helper.alignBoard({x: tp.x, y: tp.y, z: tp.z})

    // IK 虚拟人的头就是世界相机，其位置由预览面板的交互相机决定（脚本写相机位置会被预览覆盖，实测无效）。
    // 运行前需把预览相机放到符合设计观看距离的坐姿位置：板中心上方约 HEAD_UP_CM、向用户一侧（+Z，近端）约 HEAD_BACK_CM，
    // 距板中心约 42 cm（OverlayView 观看距离 0.42 m）。这里只检查并输出，不满足时给出警告。
    const boardCenter = new vec3(tp.x, tp.y, tp.z)
    const camPos = WorldCameraFinderProvider.getInstance().getTransform().getWorldPosition()
    const rel = camPos.sub(boardCenter)
    print(`[IkReach] 头部（相机）相对板中心：${rel.toString()}，距离 ${rel.length.toFixed(1)} cm；建议约 (0, ${HEAD_UP_CM}, ${HEAD_BACK_CM})`)
    if (rel.y < HEAD_UP_CM * 0.7 || rel.z < HEAD_BACK_CM * 0.5) {
      print("[IkReach] 警告：预览相机离板子过近或过低，IK 手可能无法收敛到贴身的近端按钮（这是测试环境问题，不是产品摆放问题）")
    }

    // IK 交互器必须在 run() 内创建；等虚拟人骨骼加载完成再出手
    const ik = createIKInteractor()
    await ik.ready
    await this.reachAll(ik, helper, main)
  }

  private async reachAll(
    ik: IKBodyInteractor,
    helper: SolderSightLeafInteractor,
    main: ReturnType<SolderSightLeafInteractor["main"]>,
  ): Promise<void> {
    // 每个控件单独记录结果，一个失败不影响检查后面的控件；最后汇总，任一失败则场景失败
    const failures: string[] = []
    const check = async (name: string, effect: () => boolean, what: string): Promise<void> => {
      try {
        await this.reach(ik, name)
        await helper.waitUntil(effect, 3000, what)
        print(`[IkReach] 结果 ${name}：通过`)
      } catch (e) {
        print(`[IkReach] 结果 ${name}：失败 —— ${String(e)}`)
        failures.push(`${name}: ${String(e)}`)
      }
      await sleep(500)
    }

    // 1) Next：进度 +1
    const d0 = main.getSnapshot().doneCount
    await check("StepButton_next", () => main.getSnapshot().doneCount === d0 + 1, "IK 点击 Next 后进度 +1")

    // 2) Back：进度回到 d0（Next 未生效时 Back 不可用，此项随之失败）
    await check("StepButton_back", () => main.getSnapshot().doneCount === d0, "IK 点击 Back 后进度回到 " + d0)

    // 3) SettingsPanel 的 language 按钮：语言 en → zh
    const settings = main.settings
    expect(settings.getLanguage()).toBe("en")
    await check("SettingsRow_language", () => settings.getLanguage() === "zh", "IK 点击 language 后语言切换为 zh")

    // 4) ModeToggle：新手 → 老手
    await check("ModeSwitch", () => main.getSnapshot().mode === "expert", "IK 点击 ModeSwitch 后进入老手模式")

    // 收尾：恢复缺省设置与新手模式（不影响后续场景；这一步不是可达性检查）
    helper.resetSettings()
    if (main.getSnapshot().mode !== "beginner") await helper.ensureMode("beginner")

    if (failures.length > 0) {
      throw new Error("IK 不可达的控件：\n" + failures.join("\n"))
    }
  }

  /** 用 IK 右手捏一个目标；先输出可见性与可达性诊断，超过 TRIGGER_LIMIT_MS 未完成则带诊断信息失败 */
  private async reach(ik: IKBodyInteractor, name: string): Promise<void> {
    const it = findInteractableByName(name, undefined, true)
    if (it === undefined) throw new Error(`找不到可交互且已启用的 "${name}"`)
    const cam = WorldCameraFinderProvider.getInstance()
    const describe = (): string => {
      const p = it.getSceneObject().getTransform().getWorldPosition()
      const ct = cam.getTransform()
      const c = ct.getWorldPosition()
      return `位置 ${p.toString()}，相机 ${c.toString()} 前向 ${ct.back.toString()}，距相机 ${p.distance(c).toFixed(1)} cm，` +
        `inFoV=${cam.inFoV(p)}，indirect=${ik.right.isIndirect(it)}`
    }
    print(`[IkReach] IK 捏 ${name}：${describe()}`)
    // 实测（18.3）：起始 inFoV=true 的 Next/Back 均能捏到；起始 inFoV=false 的 SettingsRow_language 与 ModeSwitch
    // 出现 hoverEnter convergence_timeout。脚本无法改写预览相机的位置与朝向（写入被预览覆盖），因此不在此预先转头。
    let finished = false
    const run = ik.trigger(it).then(() => {
      finished = true
    })
    const start = getTime()
    while (!finished) {
      if ((getTime() - start) * 1000 > TRIGGER_LIMIT_MS) {
        throw new Error(`IK 捏 "${name}" ${TRIGGER_LIMIT_MS} ms 内未完成：${describe()}`)
      }
      await sleep(100)
    }
    await run
    print(`[IkReach] IK 捏 ${name} 完成`)
  }
}
