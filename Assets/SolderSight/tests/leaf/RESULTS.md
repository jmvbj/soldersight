# LEAF 场景运行结果（任务 18.4）

- 运行日期：2026-12-06
- 执行目标：Lens Studio 预览器（可见面板 Preview 1），`set_leaf_execution_target(onDevice=false)`
- 运行方式：按 `specs-leaf-run-in-preview` 技能，11 个已注册场景逐个串行运行一遍（共 11 次，无并行）
- 产品代码与场景文件未修改；未修改任何测试。唯一的临时操作是为 `solder-ik-reach` 调整预览相机，运行后已恢复
- 注册来源：`LeafIndex.ts`（`solder-all-done`，即 `AllDoneScenario.ts`，已由 `solder-all-done-v2` 替代，不再注册，文件保留在磁盘上，本次不运行）

## 汇总

| 结果 | 数量 |
|---|---|
| 通过 | 10 |
| 失败（已知限制） | 1（`solder-ik-reach`，需求 25.7） |
| 非预期失败 | 0 |

## 逐场景结果

| 场景 id | 对应需求 / 完成标准 | 结果 | 失败原因 | 已知限制 |
|---|---|---|---|---|
| `solder-scan-overlay` | 25.5；v1 完成标准 1 与 4（对齐后叠加层出现、数值与线框） | 通过 | — | 否 |
| `solder-mode-display` | 25.5；v1 完成标准 2（新手/老手显示） | 通过 | — | 否 |
| `solder-step-advance` | 25.5；v1 完成标准 3 与 5 内容部分（停留完成焊盘、提示卡内容） | 通过 | — | 否 |
| `solder-tipcard-follows-iron` | 25.5；v1 完成标准 5 跟随与显隐部分 | 通过 | — | 否 |
| `solder-mode-toggle-keeps-progress` | 25.5；需求 5.5 / 1.5（切换模式不丢进度） | 通过 | — | 否 |
| `solder-confirm-fallback` | 25.5；简报风险项后备方案（Done 按钮确认） | 通过 | — | 否 |
| `solder-ik-reach` | 25.6、25.7 | **失败** | 见下节 | **是（需求 25.7）** |
| `solder-align` | 25.1 | 通过 | — | 否 |
| `solder-next-back` | 25.2 | 通过 | — | 否 |
| `solder-persistence-restore` | 25.3 | 通过 | — | 否 |
| `solder-all-done-v2` | 25.4 | 通过 | — | 否 |

18.3 修改 `ModeToggle` 后又还原，因此 6 个 v1 场景（前 6 行）在还原后重新运行，均通过。
除 `solder-ik-reach` 外，其余场景全部通过，满足 tasks.md 18.4 的要求。

## 已知限制：`solder-ik-reach`（需求 25.7）

场景最终状态：failed。Lens 侧管理器 FAILED 行摘要：`IK 不可达的控件： SettingsRow_language … ModeSwitch …`。
LEAF 汇总行：4 个错误，均为 `[IK right]` 的 `convergence_timeout`：

- `hoverEnter timed out for "SettingsRow_language": convergence_timeout`（28.970 s）
- `triggerEnd timed out for "SettingsRow_language": convergence_timeout`（37.442 s）
- `hoverEnter timed out for "ModeSwitch": convergence_timeout`（46.554 s）
- `triggerEnd timed out for "ModeSwitch": convergence_timeout`（50.065 s）

运行前提：预览相机临时放到 (0, 10, -10) 并看向 (0, -20, -40)，运行后已恢复为原姿势
（位置 (0.74, 0, -21.02)，旋转 (316.94, 1.2, 360)，与运行前读到的一致）。

### 控件可达性

| 控件 | 位置（世界，cm） | 起始 inFoV | 距相机 | 结果 |
|---|---|---|---|---|
| `StepButton_next` | (2.75, -18.1, -29.9) | true | 34.5 cm | 可达，捏合成功，进度 +1 |
| `StepButton_back` | (-2.75, -18.1, -29.9) | true | 34.5 cm | 可达，捏合成功，进度回到起点 |
| `SettingsRow_language` | (-6, 4.1, -38) | false | 29.2 cm | 不可达：15000 ms 内未完成，hoverEnter / triggerEnd convergence_timeout |
| `ModeSwitch` | (-8.5, -18.4, -40) | false | 42.2 cm | 不可达：hoverEnter / triggerEnd convergence_timeout；模式未变为 expert（等待 3000 ms 超时） |

四个控件的 indirect 均为 false（在手臂直接可达范围内）。

### 推测原因（【推测/需验证】，未证实）

两个失败控件在出手前都不在相机视野内（inFoV=false），两个成功控件都在视野内（inFoV=true）。
推测 IK 手的直接触碰路径依赖目标在相机视野内才能收敛。脚本无法改写预览相机，写入会被预览覆盖，所以没有在场景里预先转头。
此外，v1 的失败发生在倾斜 60° 的 ModeSwitch 上（见 `IkReachScenario.ts` 注释）；18.3 调整朝向后，失败仍然出现，【推测/需验证】朝向不是主因。

### 对真机的影响（feel unproven）

- 这是预览器中 IK 虚拟手的可达性测试限制。真机用真实手部追踪，没有 IK 收敛过程，该限制不会直接传导到真机。
- 语言按钮与模式开关在真机上能否顺手捏到（位置、距离、舒适度）未验证，标注 **feel unproven**。
- 模式切换的逻辑由 `solder-mode-toggle-keeps-progress` 覆盖；语言切换逻辑是否有其他自动化测试，本次未核对。这里未证明的是"IK 手能否在预览器里够到"这两个控件。
- 控件碰撞体已满足需求 25.6 的尺寸要求（≥ 3 cm × 2 cm），本限制不是尺寸问题。

## 没有自动化测试、需人工检查的完成标准

以下内容 LEAF 场景无法断言，需要人工或真机验证：

| 项目 | 说明 | 标注 |
|---|---|---|
| 鼠标在桌面真实捏两角对齐 | `solder-align` 用测试替身直接给两角点（见 `SolderSightLeafInteractor` 顶部说明），没有走"鼠标射线命中虚拟桌面碰撞体"的路径（需求 25.1 的真实输入路径） | 需人工 |
| 叠加层数值是否对齐真实焊盘 | `solder-scan-overlay` 只断言是否生成并显示、文字内容、线框数量，不断言数值位置是否对齐焊盘 | 需人工目视 |
| 提示卡是否贴在手柄一侧、是否遮挡烙铁尖 | `solder-tipcard-follows-iron` 只断言跟随与收起 | 需人工目视 |
| 真机空间锚点恢复（需求 9.1~9.3） | `solder-persistence-restore` 在预览器内只验证进度存储与 `AnchorService.restore` 预览分支，没有真正重启 Lens，也没有调用 AnchorModule | 需真机，feel unproven |
| 整体重启 Lens 后进度恢复 | 场景内无法真正重启，只做"只读预演"与恢复路径触发 | 需人工重启预览器确认 |
| 真机手腕提示卡位置与舒适度（需求 17.1、17.2、17.6） | 预览器只走 `preview` 分支（挂在虚拟烙铁手柄侧），手腕跟随与丢失手部后停靠板边不可测 | 需真机，feel unproven |
| 加色显示观感（需求 13、14.7） | 黑色透明、线宽可辨、0.42 m 处可读性只能在真机显示器上判断 | 需真机，feel unproven |
| 真机 Next/Back、语言、模式控件的手感 | 预览器 IK 手不等于真机手部追踪；`solder-ik-reach` 的已知限制使两个控件的可达性也未在预览器验证 | 需真机，feel unproven |
| 真机 WorldQuery 两角捏合 | `Device_Input` 的 hitTest、"No surface found, move closer" 提示只能在真机验证 | 需真机，feel unproven |

## 任务 28.2 复测（烙铁吸附加入后）

- 日期：2026-12-07；执行目标：可见 Preview 1；11 个场景逐个串行运行一遍
- 结果与上文一致：10 通过，`solder-ik-reach` 失败（已知限制，需求 25.7，失败原因同为 `[IK right]` 对 `SettingsRow_language` 与 `ModeSwitch` 的 `convergence_timeout`），无非预期失败
- `solder-ik-reach` 运行时相机临时放到 (0, 10, -10)，旋转 (-45, 0, 0)（看向 (0, -20, -40) 附近），运行后恢复。场景中该相机原本地变换读数为位置 (0, 0, 0)、旋转 (0, 0, 0)，已按此值恢复（与 git 中保存的场景一致）；运行时的 (0.74, 0, -21.02) 是预览器设备跟踪写入的运行时位姿，不是场景保存值
- 本次 `MainController` 增加了"完全吸附时（含吸附后松手）允许停留计时"；`solder-step-advance`、`solder-confirm-fallback`、`solder-tipcard-follows-iron` 均通过，未受影响
