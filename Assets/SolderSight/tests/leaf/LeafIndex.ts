// SolderSight LEAF 场景索引。场景里需有名为 "LeafIndex" 的节点挂载本脚本。
// 在设备上运行时需要 InternetModule 权限；预览运行不需要，真机运行前再加入下面的 require。

import {scenariosIndex} from "Leaf.lspkg/Scenarios/decorator/ScenarioIndexDecorator"
import {ScenarioMetadata} from "Leaf.lspkg/Scenarios/scenario/ScenarioMetadata"
import {ScanOverlayScenario} from "./ScanOverlayScenario"
import {ModeDisplayScenario} from "./ModeDisplayScenario"
import {StepAdvanceScenario} from "./StepAdvanceScenario"
import {TipCardFollowsIronScenario} from "./TipCardFollowsIronScenario"
import {ModeToggleKeepsProgressScenario} from "./ModeToggleKeepsProgressScenario"
import {ConfirmFallbackScenario} from "./ConfirmFallbackScenario"
import {IkReachScenario} from "./IkReachScenario"
import {AlignScenario} from "./AlignScenario"
import {NextBackScenario} from "./NextBackScenario"
import {PersistenceRestoreScenario} from "./PersistenceRestoreScenario"
import {AllDoneV2Scenario} from "./AllDoneV2Scenario"

@component
export class LeafIndex extends BaseScriptComponent {
  @scenariosIndex
  static scenariosIndex: ScenarioMetadata[] = [
    {id: "solder-scan-overlay", typename: ScanOverlayScenario.getTypeName()},
    {id: "solder-mode-display", typename: ModeDisplayScenario.getTypeName()},
    {id: "solder-step-advance", typename: StepAdvanceScenario.getTypeName()},
    {id: "solder-tipcard-follows-iron", typename: TipCardFollowsIronScenario.getTypeName()},
    {id: "solder-mode-toggle-keeps-progress", typename: ModeToggleKeepsProgressScenario.getTypeName()},
    {id: "solder-confirm-fallback", typename: ConfirmFallbackScenario.getTypeName()},
    // solder-all-done（AllDoneScenario.ts）已由 solder-all-done-v2 替代，不再注册；文件保留在磁盘上
    {id: "solder-ik-reach", typename: IkReachScenario.getTypeName()},
    {id: "solder-align", typename: AlignScenario.getTypeName()},
    {id: "solder-next-back", typename: NextBackScenario.getTypeName()},
    {id: "solder-persistence-restore", typename: PersistenceRestoreScenario.getTypeName()},
    {id: "solder-all-done-v2", typename: AllDoneV2Scenario.getTypeName()},
  ]
}
