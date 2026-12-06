# SolderSight 发布材料清单（Publish Checklist）

> 依据：`demo/agent/skills/specs-publish/SKILL.md` 及其 `references/`（project-setup.md、review-input.md、preview-image-capture.md）。
> **本规格不执行发布**：不调用任何发布工具，不生成签名密钥，不上传任何文件。本文只列材料与步骤，供取得 Specs 开发者账号后使用。
> 标注说明：【已具备】= 仓库内已有；【需用户提供】= 必须由用户完成；【发布时自动】= 技能在发布流程中生成并经用户确认。

---

## 1. 材料总表

| 项目 | 技能规定 | 本项目现状 | 状态 |
|---|---|---|---|
| Specs 开发者账号 / 组织 | 发布需登录并有所属组织；无账号返回 `SPECS_ACCOUNT_REQUIRED`，无组织返回 `ORG_REQUIRED`，多组织需选择 `orgId` | 无 | 【需用户提供】 |
| 发布渠道 | Public→`production`、Beta→`beta`、Internal→`internal`；未指定默认 `production` | 未选择 | 【需用户提供】（建议首次用 Internal 试发） |
| Package ID（包名） | 至少两段小写点分，每段字母开头，仅字母/数字/下划线，≤128 字符；空或 `mylens` 视为无效 | `demo.esproj` 中 `packageId` 为空 | 【发布时自动】由技能提议（形如 `com.lens.<项目名>.p<后缀>`）并经确认；也可用户指定 |
| Build Version（`packageVersion`） | 严格 `major.minor.patch`，每段为无符号 32 位；空或格式错误时技能检查 `1.0.0`，或采用后端建议的更高版本 | `packageVersion` 为空 | 【发布时自动】 |
| Lens 名称 | ≤30 字符（开发者门户限制，`freeze-plan` 会拒绝超长）；空或 `Untitled` 视为缺失 | `demo.esproj` 中 `lensName: Untitled` | 【需用户确认】建议 `SolderSight`（10 字符）；技能也会提议 |
| Lens 描述 | ≥10 字符，须真实、非宣传式 | 英文描述草稿见 `devpost/description-en.md`（需精简为商店描述） | 【需用户确认】 |
| 标签 | 1–3 个（最多 5 个），只能从固定集合选：`#Outdoors` `#Active` `#Offline Mode` `#Beginner Lenses` `#Educational` `#Tabletop` `#Productivity` `#Wellness` `#Holiday` `#Travel` `#Creative` `#World-Based` `#Watch` `#Music` `#Lifestyle` `#Tools` `#Developer Tool` | 未定 | 建议 `#Tools`、`#Educational`、`#World-Based`（最终由用户确认） |
| 分类（category） | 从后端返回的可选分类中选最贴切的；排除 Featured/Favorites；不得自造 ID | 未选 | 【发布时自动】提议，经确认；建议选工具/教育类 |
| 内容评级 | 开发者自行声明 15 项答案（8 项严重度 + 7 项能力），年龄分级由 SPECS 据此计算，技能不计算也不展示 | 未填 | 【发布时自动】提议，用户确认；本项目建议答案见第 4 节 |
| Lens 图标 | 随 SnapOS Package 内置为 `icon.png`，**320×320 PNG**；缺失时后端拒绝（`SPK_ICON_MISSING`）；不单独上传 | 项目未设置图标 | 【需用户提供】最终版图标；未提供时技能可自动生成占位图标，但仅为占位 |
| 商店 Tile（浏览页缩略图） | 技能由一张 Preview 截图裁剪生成四种：primary 1056×1056（1:1）、default 504×672（3:4）、square 504×504（1:1）、hero 1056×792（4:3）；已有则复用 | 无 | 【发布时自动】由一张 Preview 截图生成；用户需认可截图内容 |
| 详情页预览媒体 | 2–10 个，至少 1 张图，视频不超过 3 个；图片 ≤15 MB、视频 ≤100 MB（1 MB=1024²字节） | `devpost/screenshots/` 下有截图（尺寸需核对） | 见下方"预览媒体规格" |
| 签名密钥（生产） | 发布需生产签名密钥；技能先探测 `<项目根>/specs_signing_key.pem`，缺失时在确认后才生成并分配；不覆盖、不上传、不打印私钥 | 项目根只有 `spk_debug_key.pem`（调试用，已被 `.gitignore` 的 `*.pem` 忽略）；无生产密钥 | 【需用户提供】或在发布确认时授权自动生成；**本规格未生成** |
| 法律文件（隐私政策、服务条款） | Beta 与 Production 必需，Internal 可不填；只接受用户提供的 HTTPS 链接或纯文本；技能不起草、不猜测 | 无 | 【需用户提供】（发 Beta/Public 时） |
| 推广视频 | 提交后技能可自动生成，可选配乐路径；无则跳过 | 无 | 可选 |

### 预览媒体规格（来自技能）

- 图片：技能会居中裁剪为 **1080×1440 PNG**，且**原图不得小于 1080×1440**，否则报 `preview_image_invalid`。
- 视频：必须 3:4、不小于 1080×1440、时长 15–30 秒，否则报 `preview_video_invalid`。
- 自动截图：由技能通过 Lens Studio 预览面板截两张图（至少 2 个预览、其中 ≥1 张图）；也可由用户提供自己的文件。
- 技能不接受插画、项目素材、Lens 图标或桌面截图代替预览媒体。
- 本项目建议：用预览器录制的真实使用画面（对齐、逐步高亮、提示卡），**注意：真机手感无法在预览器验证，描述中不得宣称已在真机验证的能力**（见第 6 节）。

---

## 2. 权限与能力说明（与本项目实际代码一致）

本 Lens **不使用相机帧**，不做相机识别、不读取相机画面像素。以下是项目实际使用的能力及用途，供填写权限说明与审核答疑。

| 能力 | 代码依据 | 用途 | 是否必需 |
|---|---|---|---|
| WorldQueryModule（世界查询） | `Assets/SolderSight/views/input/DeviceInput.ts`：`require('LensStudio:WorldQueryModule')`，`createHitTestSessionWithOptions` | 真机上，手部捏合射线与真实桌面/表面做命中检测，得到 PCB 对齐用的两个角点位置与桌面法线 | 真机对齐必需；预览器中不可用，代码已捕获异常并降级 |
| AnchorModule（空间锚点） | `Assets/SolderSight/views/AnchorService.ts`：`require('LensStudio:AnchorModule')`，创建、保存、恢复世界锚点 | 对齐成功后保存世界锚点，下次启动恢复叠加层位置，免重复对齐；失败时退化为每次重新对齐 | 可选增强；不可用时降级 |
| persistentStorageSystem（持久化存储） | `AnchorService.ts`、`views/PersistentStore.ts`：`global.persistentStorageSystem.store` | 本地保存对齐记录、焊接进度、语言/模式等设置；数据只存在设备本地 | 可选；不可用时仅不保存 |
| 手部追踪（Hand Tracking，经 InteractionKit） | `views/input/DeviceInput.ts`：`HandInputData`、`hand.isTracked()`、`hand.wrist.position`；`InteractorPinchWatcher.ts` | 手部捏合选角点、点击 Next/Back 按钮、抓取虚拟烙铁、手腕位置显示提示卡 | 真机交互必需 |
| InternetModule（网络访问） | `views/AiHintService.ts`：`require('LensStudio:InternetModule')`；云端加载（任务 21~23）读取 Board_Data | ① 运行时按短码从云端读取别人上传的板子数据（Board_Data，纯 JSON，不含用户个人信息）；② 可选的 AI 提示（默认关闭，需自行配置密钥与地址） | 云端加载与 AI 提示才需要；内置示例板可完全离线使用 |
| 相机帧 / 相机识别 | 无 | 不使用 | 不适用 |

要点：

- 工程中存在资产 `Assets/Render/Device Camera Texture.deviceCameraTexture`（模板自带）。发布前需确认场景中没有任何脚本或材质读取它；如无引用，权限说明按"不使用相机帧"填写。【发布前检查，见第 5 节】
- 若审核询问网络用途：只发 Board_Data 读取请求（云端加载）和可选 AI 提示请求；AI 提示请求只携带元件位号、类型与烙铁参数文字，不含图像（依据 `AiHintService.ts` 中的提示词拼装，发布前需对照任务 21~23 完成后的最终代码复核）。
- InternetModule 为受限能力，真机运行与发布时可能需要相应权限或资质说明。具体要求以 Specs 开发者门户及 `specs-internet` 技能为准。【需验证】

---

## 3. 内容评级建议答案（发布时由技能提议，用户须确认）

按 `references/review-input.md` 的 15 项问卷，依据本项目实际行为的建议答案如下（最终以发布时本地检查结果与用户确认为准）：

- 严重度 8 项（卡通/幻想暴力、写实暴力、写实血腥、恐怖、粗口/低俗幽默、性内容/裸露、酒精烟草毒品、医疗/治疗信息）：**全部 `None`**。
  - 说明：焊接建议属于工艺提示，不属于医疗或治疗信息。【建议发布时确认，保守起见可评估"烙铁高温/烫伤"提示的归类】
- 无限制网页访问：**No**（InternetModule 仅用于固定的数据读取，不是浏览器）。
- 赌博/比赛：**No**。随机付费物品：**No**。
- AI 生成内容：**默认 No**（AI 提示模块默认关闭）。若发布时保留 AI 提示功能并启用，则改为 **Yes**，并需回答 AI 输出审核一项（有输出长度限制与固定提示词，但无专门安全过滤，建议答 **No**）。
- 消息/社交：**No**。广告：**No**（因此无需回答年龄合适广告一项）。位置共享：**No**。

---

## 4. 提交步骤

以下步骤按 specs-publish 技能的状态机整理。标注【需账号】的步骤必须使用用户的 Specs 开发者账号，**本规格不执行**。

1. **准备（本地，可提前完成）**
   - 完成第 5 节全部发布前检查。
   - 准备最终版图标（320×320 PNG）、至少 2 张 ≥1080×1440 的预览图（或 15–30 秒、3:4 的视频）、商店描述、标签。
   - 若发 Beta/Public：准备隐私政策与服务条款的 HTTPS 链接或文本。
2. **登录并打开工程**【需账号】：在 Lens Studio 中登录 Specs 开发者账号，打开 `demo/demo.esproj`。
3. **预检与发现**【需账号】：技能执行 `begin-context` → Preflight → 发现脚本 → `stage-context`，检查登录、组织、包名可用性与版本策略。
4. **整理发布计划**：技能补齐缺失项（包名、Lens 名称、图标、生产签名密钥、Build Version）、提议分类/描述/标签/内容评级、截取预览图与商店 Tile，并做本地审核检查（元数据、图标、预览媒体）。
5. **单次综合确认**【需用户逐项确认】：确认窗口会展示图标、Tile、预览图、元数据、评级答案以及"将自动生成并分配签名密钥"等持久改动。选项为"确认并提交 / 编辑 / 取消"。**只有用户明确确认后才会改动工程或生成密钥。**
6. **应用已确认的工程设置**：依次为包名、Lens 名称、图标、签名密钥；随后重新预检并核对审核指纹。
7. **打包 Package**【需账号】：用生产密钥导出 SnapOS Package 并计算校验和（Build Version 的更新在此步一并完成）。
8. **注册并上传**【需账号】：注册发布条目，上传 SnapOS Package、预览媒体与商店 Tile。
9. **最终化并提交审核**【需账号】：写入预览、Tile 与内容评级，校验回读一致后提交（最多提交一次）；如缺法律文件会提示补充。
10. **完成**：技能生成（或跳过）推广视频，清理临时文件，返回目标渠道与门户链接。提交后平台仍会进行异步审核，本地检查通过不代表审核通过。

**本规格不执行第 2~10 步中任何一步。**

---

## 5. 发布前检查项

逐条确认后再启动发布（以下"现状"为本清单编写时的核对结果，任务 20~23 并行修改中的内容需在发布前重新核对）：

| # | 检查项 | 现状 | 状态 |
|---|---|---|---|
| 1 | 生产签名密钥未入库：`*.pem` 已在 `.gitignore`，`spk_debug_key.pem` 被忽略，不得提交；不得在任何文档或日志里出现密钥内容 | `.gitignore` 含 `*.pem` 与 `spk_debug_key.pem` | 已具备（提交前仍需 `git status` 复核） |
| 2 | 代码与场景中无密钥：`AiHintService.apiKey` 脚本默认值为空串；场景序列化数据里也必须为空（需在 Lens Studio 检查器中确认该输入框为空） | 脚本默认空 | 脚本已具备；场景值【需发布前人工核对】 |
| 3 | AI 模块默认关闭：`AiHintService.enabled` 默认 `false`，且 `apiKey` 为空时不会发请求 | 脚本默认 `false` | 脚本已具备；场景值【需核对】 |
| 4 | 云端配置默认为空的 example：云端加载的服务地址、访问密钥等字段只放 example/空值，不含真实地址或匿名密钥；README 中示例使用占位符 | 任务 21~23 已完成 | 【需在任务 21~23 完成后复核】 |
| 5 | 调试开关全部默认关闭：`CompletionBanner.debugShow`、`ProgressBarView.debugShow`、`MainController.debugCompleteAll`、`ModeToggle.debugLogChanges`、`InputService.debugLog`、`PreviewInput.debugLog`、`DwellIndicator.debugDemo`、`VirtualIronBehavior.debugDwell/debugLog`、`OverlayView.debugExpertMode/debugAutoPlay/debugPreComplete`（=0）等 | 脚本默认值均为关；但 **`OverlayView.debugAutoInit` 脚本默认值为 `true`**（注释说明在接入 MainController 后关闭） | 【需核对场景中该开关已关闭，或确认 MainController 接管后不重复初始化】 |
| 6 | 场景里各脚本输入的实际值与脚本默认值一致（调试开关在检查器中可被改成开） | 未核对 | 【需发布前人工核对】 |
| 7 | 不使用相机帧：确认没有脚本、材质或渲染目标读取 `Device Camera Texture`，权限说明按"无相机"填写 | 资产存在，代码中未检索到相机帧读取 | 【需在发布前再核对场景引用】 |
| 8 | 无源 PCB 文件入库：`*.kicad_pcb` 已在 `.gitignore` | 已忽略 | 已具备 |
| 9 | 测试全部通过：pytest、`tsc`、`npx jest`（检查点 C 执行） | 由任务 25 负责 | 【待检查点 C】 |
| 10 | 描述不夸大：真机交互（手部捏合、WorldQuery 命中、锚点恢复、手腕卡位置）标注"feel unproven / 真机待验证"；逻辑部分为"logic proven" | 与规格范围一致 | 【发布描述中需保持】 |
| 11 | 预览媒体来源真实：只用预览器实际录制的画面，不使用插画 | 截图在 `devpost/screenshots/` | 【需核对尺寸 ≥1080×1440 及内容】 |
| 12 | Lens 名称、描述、标签、预览图不含 URL 推广、第三方品牌宣传（本地审核会检查 `external_ads_or_promotions`） | 未检查 | 【发布时自动检查，建议提前自检】 |

---

## 6. 已具备 / 需用户提供 汇总

**已具备**
- 技能规定的材料清单与提交步骤（本文）。
- 权限用途说明（第 2 节），与代码一致。
- 密钥与源 PCB 的忽略规则（`.gitignore`）。
- AI 模块默认关闭、`apiKey` 默认空。
- 英文描述草稿（`devpost/description-en.md`）、设计简报、截图目录、视频脚本。

**需用户提供或决定**
1. Specs 开发者账号与所属组织（`orgId`），并选择发布渠道（建议先 Internal）。
2. 最终版 Lens 图标（320×320 PNG）。
3. 最终版商店描述（≥10 字符）与 1–3 个标签；确认 Lens 名称（≤30 字符，建议 `SolderSight`）。
4. 至少 2 个预览媒体（图片 ≥1080×1440；或 3:4、15–30 秒的视频）。
5. 生产签名密钥：自行提供，或在发布确认时授权自动生成（默认路径 `<项目根>/specs_signing_key.pem`）；务必自行备份，且不得入库。
6. Beta/Public 需要的隐私政策与服务条款链接或文本。
7. 第 5 节中标注【需核对】的场景值检查结果。

**本规格不执行**：登录、包名/名称/图标/密钥写入工程、导出 Package、注册、上传、提交审核，以及任何签名密钥生成。Lens 不会被实际发布。
