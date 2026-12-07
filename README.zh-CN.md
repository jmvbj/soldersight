# SolderSight

SolderSight 是运行在 Snap Spectacles（SPECS）上的 AR 焊接助手，用 Lens Studio 开发。它把焊盘位置与焊接提示叠加在真实 PCB 上，并按顺序带你逐个焊盘完成焊接。

English version: [README.md](README.md)

**演示视频(Lens Studio 预览器录屏,1 分 11 秒):** https://youtu.be/B8eGUYDea3s

> 本文使用的状态标注
> - **logic proven**：有自动化测试证明（pytest、Jest、Lens Studio 预览器中的 LEAF 场景）。
> - **feel unproven**：依赖真机（舒适度、可读性、手部追踪、真实表面），尚未在真机验证。

## 1. 功能

1. 捏合真实板子的两个对角，把叠加层对齐到板子。
2. 叠加层在加色显示下绘制焊盘、轮廓线框与极性箭头。
3. 用 **Next** / **Back** 按焊接顺序（小件优先）逐个焊盘推进或撤销，当前元件显示中英双语提示卡。
4. 焊接进度按板子保存。

任何板子都可使用。Parser 从 `Edge.Cuts` 图层读取板框，板子尺寸与元件数量都不写死。

## 2. 环境要求

- Git
- Python 3.10 及以上（Parser 与其测试）
- Node.js 18 及以上与 npm（TypeScript 类型检查与 Jest 测试）
- KiCad（用于生成 `.kicad_pcb`）
- Lens Studio（能打开 `demo.esproj` 的版本），以及用你自己的 Snap 账号配对的 Spectacles 设备

## 3. 完整流程

### 3.1 克隆仓库并安装依赖

```powershell
git clone https://github.com/jmvbj/soldersight.git
cd soldersight
pip install -r requirements.txt   # pytest、hypothesis、Pillow
npm install                       # jest、ts-jest、fast-check、typescript
```

仓库为私有仓库，请用有访问权限的账号克隆。

### 3.2 在 KiCad 中准备 `.kicad_pcb`

1. 在 KiCad PCB 编辑器中打开你的板子，保存为 `.kicad_pcb` 文件。
2. 文件中**必须含 `Edge.Cuts` 图层的图形**（线段、矩形、圆、多边形或圆弧）。Parser 以所有 `Edge.Cuts` 图元的包围盒作为板框。没有该图层时 Parser 报错退出。
3. 选择要焊接的板面：`F.Cu`（正面）或 `B.Cu`（背面，缺省）。只导出该板面的元件。选 `B.Cu` 时会做水平镜像，与你看到的背面一致。
4. 把文件放在**仓库之外**（或依赖 `.gitignore`，它已排除 `*.kicad_pcb`）。见[隐私](#8-隐私)。

### 3.3 运行 Parser，生成 `board.json` 与 `board_data.ts`

方式 A：一键脚本（任务 20.2）

```powershell
# Windows PowerShell
.\scripts\setup.ps1 D:\boards\my.kicad_pcb -Side B.Cu
```

```bash
# macOS / Linux
./scripts/setup.sh /path/to/my.kicad_pcb --side B.Cu
```

脚本调用 Parser，先写入临时目录，成功后才替换 `board.json` 与 `board_data.ts`。PCB 路径不存在或 Parser 返回非零退出码时，脚本输出错误、以非零退出码结束，并且不覆盖已有文件。`Assets/SolderSight/config/remote_config.local.ts` 不存在时，脚本从 `remote_config.example.ts` 复制生成。

方式 B：直接调用 Parser

```powershell
python tools/parse_pcb.py D:\boards\my.kicad_pcb `
  -o Assets/SolderSight/data/board.json `
  --side B.Cu `
  --ts-out Assets/SolderSight/data/board_data.ts
```

Parser 参数（取自 `tools/parse_pcb.py`）：

| 参数 | 含义 | 缺省 |
|---|---|---|
| `pcb`（位置参数） | `.kicad_pcb` 文件路径 | 必填 |
| `-o`、`--output` | 输出的 `board.json` 路径 | `Assets/SolderSight/data/board.json` |
| `--side F.Cu\|B.Cu` | 导出的板面 | `B.Cu` |
| `--ts-out` | 同时输出同内容的 TypeScript 模块 `board_data.ts`（`board.json` 加载失败时的后备数据） | 不输出 |

退出码：`0` 成功；`1` 文件缺失、解析失败或无 `Edge.Cuts`；`2` `--side` 取值非法。成功时 Parser 会打印板框宽高、板面、元件总数、`board_id` 与各类型数量，请与你的板子核对。板框尺寸异常（不在 1 到 500 mm）、无法归类的元件、焊盘坐标越界时会打印警告。

> 注意：每次带 `--ts-out`（或用一键脚本）运行 Parser 都会重新生成 `board_data.ts`，请勿手工修改。

### 3.4 在 Lens Studio 中打开工程

1. 用 Lens Studio 打开仓库根目录的 `demo.esproj`。
2. 打开 `Assets/Scene.scene`。SolderSight 代码在 `Assets/SolderSight/` 下：`logic/` 是不依赖 Lens Studio API 的纯逻辑，`views/` 是场景脚本，`data/` 存放 `board.json`、`board_data.ts`、`sample_boards.ts`、`tips.json`。
3. 在 Preview 面板中运行 Lens。

### 3.5 选择当前板子

Lens 启动时先加载内置示例板 `esp-50`。当前板子由 `Assets/SolderSight/views/ActiveBoard.ts` 中的一个常量决定：

```ts
const ACTIVE_BOARD_ID = 'esp-50';
```

`getActiveBoard()` 用这个 id 在 `SAMPLE_BOARDS`（`Assets/SolderSight/data/sample_boards.ts`）中查找：

| id | 板子 | 来源 |
|---|---|---|
| `esp-50` | 50 × 50 mm 的 ESP 板，使用生成的 `board_data.ts` | 你的 Parser 输出 |
| `demo-small` | 40 × 30 mm，8 个元件，非正方形，合成数据 | `tools/fixtures/demo_small.kicad_pcb` |

- 用 Parser 生成**你自己的板子**后，保持 `ACTIVE_BOARD_ID = 'esp-50'` 即可，因为 `esp-50` 读取的正是刚重新生成的 `board_data.ts`。
- 要验证非正方形板，可临时改为 `ACTIVE_BOARD_ID = 'demo-small'`，验证后提交前必须改回 `'esp-50'`。id 找不到时，代码输出警告并回退到 `board_data.ts`。

### 3.6 推送到你自己的 SPECS

1. 用你自己的 Snap 账号把 Spectacles 与 Lens Studio 配对（配对与开发者模式请按官方 Spectacles 文档操作）。
2. 在 Lens Studio 中使用 **Send to Spectacles**（推送 Lens）发送到已连接的设备。
3. 按提示授予权限（表面检测 / WorldQuery、空间锚点、手部追踪；只有配置云端加载时才需要网络访问）。

把 Lens 正式发布到 Lens Explorer 不在本文范围，见 `devpost/publish-checklist.md`。

## 4. 使用方法

### 4.1 两角点对齐

1. 数据加载成功后，Lens 显示 **"Pinch corner 1 (top-left)"**。请捏合真实板子在导出视角下的左上角（选 `B.Cu` 时是背面视角）。
2. 命中点出现亮色标记，提示变为 **"Pinch the opposite corner"**。再捏合对角（右下角）。
3. 两点距离与板子对角线之比在 0.90 到 1.10 之间时，叠加层就位并播放扫描线动画作为反馈。叠加层按真实尺寸绘制（板面 1 mm 对应场景 0.1 cm），不做缩放。
4. 若检查失败（过小、过大、两点太近、不在同一平面），Lens 显示失败原因与实际比值，清除两个标记，回到等待 1 号角。
5. 板边的 **Re-align** 按钮清除当前位姿并回到等待 1 号角。
6. 对齐成功后位姿会被保存（真机用空间锚点，预览器用持久化存储），下次启动同一 `board_id` 时自动恢复。5 秒内恢复不成功则需要重新对齐。

对齐完成前不显示任何焊盘与元件提示。

### 4.2 Next / Back

- **Next**：把当前焊盘标记为完成，并推进到下一个未完成焊盘。顺序为小件优先，其后依次是二极管、IC、三极管、连接器、测试点、电解电容与通孔元件，其他类型最后。
- **Back**：撤销最近一次完成的焊盘；没有可撤销记录时不变。
- 全部完成后 Next 变灰不可用，并显示完成提示 "All N soldered"。
- **新手模式**：只能选当前焊盘。**老手模式**：捏合任意未完成焊盘即可将其设为当前目标。切换模式不会丢失已完成焊盘与撤销记录。
- Next、Back、Re-align、Clear progress 按钮位于板边之外，可捏合区域不小于 3 × 2 cm。
- 进度按 `board_id` 保存，清除进度只影响当前板子。
- 设置：语言（中英提示）、惯用手、"Show reference"（位号开关）、板子选择。

## 5. 预览器与真机的区别

| 项目 | Lens Studio 预览器 | Spectacles 真机 |
|---|---|---|
| 桌面 | 虚拟桌面（碰撞体） | 通过 WorldQuery 命中真实表面 |
| 角点来源 | 鼠标射线命中虚拟桌面 | 手部捏合射线命中真实表面；未命中时提示 "No surface found, move closer" |
| 烙铁 | 虚拟烙铁，停留在焊盘上即完成（与 Next 同一状态转换） | 不追踪烙铁，用 Next 确认 |
| 提示卡 | 挂在虚拟烙铁手柄一侧 | 跟随所选手的手腕；丢失手部 0.5 秒后停靠板边 |
| 对齐保存 | 持久化存储 | 空间锚点（AnchorModule） |
| 环境判定 | `deviceInfoSystem.isEditor()` 为真 | 其余情况；可用 `inputModeOverride` 强制 `preview` 或 `device` |

两种环境共用一套输入抽象，逻辑代码相同。

## 6. 验证状态

自行运行测试：

```powershell
python -m pytest tools/tests     # Parser 测试（pytest + hypothesis）
npm test                         # Jest + fast-check，Assets/SolderSight/logic 的纯逻辑
npm run typecheck                # tsc --noEmit
```

LEAF 场景在预览器中的结果记录在 `Assets/SolderSight/tests/leaf/RESULTS.md`（运行日期 2026-12-06，共 11 个场景：10 个通过，1 个已知限制，0 个非预期失败）。

| 范围 | 状态 |
|---|---|
| Parser 的板框、板面、坐标、归类、`board_id` | logic proven |
| 对齐几何、步骤顺序、Next/Back、进度存储、提示解析 | logic proven |
| 预览器流程：对齐、Next/Back、持久化路径、模式切换、提示卡跟随烙铁、完成提示 | logic proven（LEAF 场景在预览器中通过） |
| 真机上用 WorldQuery 在真实板子上捏角 | feel unproven |
| 真机重启后空间锚点恢复 | feel unproven |
| 手腕提示卡的位置与舒适度 | feel unproven |
| 加色显示的观感与约 0.42 m 处的可读性 | feel unproven |
| 叠加层是否落在真实焊盘上（需目视） | feel unproven |
| 真机上 Next / Back / 语言 / 模式控件的手感 | feel unproven |

## 7. 已知限制

- **不做相机识别 PCB。** 对齐靠两次捏合。
- **不追踪真实烙铁。** 真机上用 Next 确认，虚拟烙铁只在预览器中存在。
- **无语音命令。**
- **LEAF 场景 `solder-ik-reach` 失败（已知限制）。** 预览器中 IK 虚拟手够不到语言行与模式开关（4 次 `convergence_timeout`），这两个控件起始位置在相机视野之外；Next 与 Back 可达。这是预览器 IK 测试手的限制。真机使用真实手部追踪，不存在 IK 收敛过程，不会直接传导，但真机上语言与模式控件是否顺手好捏尚未验证（feel unproven）。详见 `Assets/SolderSight/tests/leaf/RESULTS.md`。
- 预览器中鼠标捏两角的真实输入路径、叠加层数值与真实焊盘的对齐程度没有自动化断言，需目视检查。
- `demo-small` 与云端板子没有板面贴图，预览器中显示中性灰板面。

## 8. 隐私

- 你的源 PCB **不入库**。`.gitignore` 已排除 `*.kicad_pcb` 与 `*.kicad_pcb-bak`，请勿强制添加。
- Parser **不输出网络名**。输出只含位号、数值、封装名、类型、焊盘编号、归一化焊盘坐标与焊盘尺寸。
- 上传网页工具（第 9 节）同样不上传 `.kicad_pcb` 原文件，只上传生成的板子数据。
- 密钥：不要提交任何令牌或密钥。`Assets/SolderSight/config/remote_config.local.ts` 已被 git 忽略，仓库只跟踪字段为空的 `remote_config.example.ts`。

## 9. 云端加载与上传网页工具

**目标：** 在运行中的 Lens 里输入 6 位短码加载板子，无需重新编译 Lens。

- 短码字符集 `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`，长度 6。非法短码提示 "Invalid code"，不发网络请求。
- 两种数据源：Snap Cloud（Supabase REST，使用匿名密钥）或含 `{code}` 占位符的 HTTPS URL 模板。
- 响应用与本地数据相同的规则校验（不超过 2 MB、500 个元件、4000 个焊盘，超时 8 秒）。任何失败都保留当前板子并提示 "Could not load board, using current board"。
- 加载成功后重建叠加层、重置对齐，并按新 `board_id` 恢复进度。
- 未配置远程配置时隐藏云端入口，只使用内置示例板。
- 离线演示：预览器网络不可用时，Mock 数据源对短码 `DEMK23` 返回 `demo-small`，界面显示 "Demo source"。

**配置**（不入库）：

1. 把 `Assets/SolderSight/config/remote_config.example.ts` 复制为 `Assets/SolderSight/config/remote_config.local.ts`（该文件不存在时一键脚本会自动复制）。
2. 填入你自己的值（数据源类型、地址、匿名密钥或 URL 模板）。不要提交该文件，它已被 git 忽略。
3. 加载方式：Lens 先对 `remote_config.local.ts` 做 `require`；失败（文件缺失或字段不全）时回退到 `remote_config.example.ts`（所有字段为空，表示未配置）。若 `remote_config.local.ts` 不存在，Lens Studio 构建日志会出现一行 "Failed to resolve dependency ... remote_config.local.ts"，这是正常现象，不影响使用。

**上传网页工具**（`tools/web/uploader/`，已完成）：无需服务端的静态网页。该目录下的文件：

- `index.html`：网页入口。
- `uploader.js`：页面逻辑（连接设置、上传、短码）。
- `parser.js`：浏览器端 `.kicad_pcb` Parser（输出与 Python Parser 一致；不上传源文件）。
- `schema.sql`：Supabase 表与行级安全策略。
- `selfcheck.js`：用 mock fetch 对 `uploader.js` 做自检，不联网。运行 `node tools/web/uploader/selfcheck.js [额外的 .kicad_pcb 路径]`。
- `node_check.js`：`parser.js` 的 Node 命令行包装，用于与 Python Parser 做一致性对比。从 stdin 读入 `.kicad_pcb`，输出 Board_Data JSON，例如 `node tools/web/uploader/node_check.js B.Cu < board.kicad_pcb`。

1. 创建 Supabase 项目并运行 `tools/web/uploader/schema.sql`（表 `boards`；行级安全策略只允许匿名 `select` 与 `insert`，不允许 `update` 与 `delete`）。
2. 在浏览器中打开 `tools/web/uploader/index.html`，在页面内填写 Supabase 地址与匿名密钥。它们只保存在页面内存中（可选写入浏览器 `localStorage`），不写入源码。只使用匿名密钥，绝不要使用服务密钥。
3. 选择 `.kicad_pcb` 与板面（浏览器端 Parser 与 Python Parser 输出一致），或选择已生成的 `board.json`。
4. 点击上传，页面显示短码，在 Lens 中输入该短码即可加载。

知道短码的人都能读取该板子的数据（设计前提：短码空间约 32^6 ≈ 10^9，且数据不含网络名）。

## 10. 目录说明

```
Assets/SolderSight/logic/    纯逻辑（不依赖 Lens Studio API），用 Jest 测试
Assets/SolderSight/views/    Lens Studio 脚本（ActiveBoard.ts、MainController.ts 等）
Assets/SolderSight/data/     board.json、board_data.ts、sample_boards.ts、tips.json
Assets/SolderSight/config/   remote_config.example.ts（本地配置被 git 忽略）
Assets/SolderSight/tests/leaf/  LEAF 场景测试与 RESULTS.md
tools/parse_pcb.py           Parser
tools/fixtures/              合成示例板
tools/tests/                 Parser 测试
tools/web/uploader/          上传网页工具
scripts/                     setup.ps1、setup.sh
tests/                       Jest 测试
devpost/                     参赛文档
```
