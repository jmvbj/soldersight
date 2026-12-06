---
status: approved
---

# Design brief: SolderSight

<!-- 由 plan-lens 根据学习者的访谈填写。学习者没有决定的值标注 (default)。 -->

## The one spatial moment
我手里拿着电烙铁,眼睛一直看着桌上的板子,不用抬头看原理图。一块空板子上浮满了虚拟元件,每个元件的数值(如 "100k")直接压在它该焊的焊盘上。我把物料放上去焊好,这个元件的高亮和数值就消失,一个一个消失,最后摆在我面前的是一块真实的 PCBA。

## Why it belongs on glasses
- Uses: shares your view(板子是被"识别"的真实物体)/ draws in the world(元件信息按真实尺寸压在焊盘上)/ leaves your body free(一只手握烙铁,一只手拿物料,眼睛始终在板子上)
- Why it's better than the phone or laptop version: 焊接时双手被占用,手机或电脑需要低头抬头对照原理图,AR 眼镜把每个元件的位置直接画在板子上,眼睛不用离开。

## Product or overlay
- Type: overlay(叠加在真实板子上)
- What the real version would sense: 眼镜相机识别桌上的 PCB 并跟踪它的位置和朝向(通过银色焊盘定位);识别手里的烙铁位置。
- Stand-in for the preview: 虚拟桌子上放一块按真实尺寸(50×50 mm)制作的板子,板子上方有一个大按钮 "Scan board"(扫描板子)。按下后播放扫描动画,然后元件叠加层出现(代表"识别成功")。真实烙铁用一个可被鼠标抓取的 3D 烙铁模型代替,鼠标点击相当于一只手的捏合。

## Where things live
- Where the user is looking during the main task: 看着桌上的板子,板子中心离眼睛约 40 厘米(用户原先说 20 厘米,听取建议后改为舒适距离),略低于视线,板子平放在虚拟桌面上。
- 板子: 50×50 mm,按真实尺寸平放在虚拟桌面上,贴背面俯视图。
- 元件数值(如 "100k"、"0.1uf"): 只显示数值,不显示位号。压在对应的焊盘上,字号放大到容易读清(约 0.5 cm 高,(default)),浅色文字。
- 有极性或不规则元件(D2、U11、Q1、U13 TF 卡座): 用线框画出元件轮廓,再用一个箭头表示方向。
- 当前要焊的那一个: 高亮(黄色 (default)),其余变暗(新手模式)。
- 烙铁提示卡: 贴在握烙铁那只手的下半段,即烙铁手柄靠手的一侧,跟着烙铁移动,显示烙铁温度、烙铁头类型(尖头/刀头/马蹄头)和防虚焊要点。放在手柄一侧,避免遮住烙铁尖和焊盘。
- 进度条: 贴在板子边缘,显示 已完成/总数 (default)。
- 新手/老手模式开关: 板子旁边一个大开关 (default)。

## Hands and input
- 抓取烙铁: 用鼠标点击抓住虚拟烙铁并移动(鼠标 = 一只手的捏合)。
- 焊接一个焊盘: 烙铁尖靠近当前焊盘并停留约 1.5 秒,该焊盘算完成。
- 完成后: 该元件的高亮和数值消失,新手模式自动高亮下一个。
- 模式开关: 捏合板子旁边的开关。新手模式一次只高亮一组元件,老手模式显示全部元件,可任意选择下一个。
- Targets are big and highlight when aimed at.
- Voice (if any) and the button that does the same job: 语音控制(如"下一步")不在这一版实现,只写入文档作为后续规划。用户决定不配按钮。

## When things show
- 元件数值和高亮: 扫描后出现,该元件焊完后消失。
- 提示卡: 烙铁靠近板子或有当前目标时出现,烙铁离开板子时收起。
- 全部焊完: 板子上所有虚拟元件都消失,只剩一块完整的真实 PCBA,并出现一个简短的"完成"提示 (default)。
- If something needs attention out of view: none(所有内容都在板子上)

## Done criteria
Each one can be checked in Lens Studio's preview.
1. 按下 "Scan board" 后,空板子上出现全部 24 个元件的数值,每个数值压在它的焊盘上,没有位号。
2. 新手模式下,当前要焊的元件高亮,其他元件变暗;老手模式下,所有元件都显示。
3. 抓起虚拟烙铁,把烙铁尖停在高亮焊盘上约 1.5 秒,该元件的高亮和数值消失,新手模式下下一个元件高亮。
4. 有极性的元件(D2、U11、Q1)和 TF 卡座显示线框和方向箭头。
5. 烙铁提示卡跟着烙铁走,显示该元件的烙铁温度、烙铁头类型和要点。
6. 全部 24 个元件焊完后,板子上不再有虚拟元件,只剩真实 PCBA。

## Out of scope
- 语音控制(只在文档里作为后续规划)。
- 真实相机识别 PCB 和真实烙铁(预览器里无法展示)。
- 板子正面的元件(只演示背面)。
- 手的 3D 模型显示(用鼠标代替手)。
- 联网 AI 提示不是必做项:如果做,联网时提示卡多一行补充说明,断网时不显示,不影响主流程。

## Risks and open questions
- 用户希望一开始是"空板子",最后才是"真实 PCBA"。用户已决定(方案 B):只用现有的带元件完整图。起始时给每个元件盖一层半透明的暗色遮罩,表现为"待焊的空板";每焊完一个元件,该元件的遮罩淡出,露出真实元件。全部焊完后遮罩全部消失,就是真实 PCBA。
- 用户原本希望眼睛离板子 20 厘米,已改为约 40 厘米,这是为了符合眼镜的舒适显示距离。数值文字要足够大才能看清。
- 用户决定语音控制不配按钮。预览器里语音可能无法使用,因此这一版不做语音。
- 停留 1.5 秒的判定在预览器里是否稳定是未知的。如果不稳定,备选做法是烙铁靠近后捏合烙铁上的大按钮确认 (default)。
- 烙铁提示卡贴在手握的一侧,真机上手部遮挡和舒适度需要真实眼镜验证("feel unproven")。
- 预览器里能否显示手的 3D 形状没有核实,设计不依赖它。

## Build notes for CLAD
- Build for SPECS so it runs and can be demonstrated in Lens Studio's preview. No SPECS device is available.
- Use Spectacles Interaction Kit (SIK) and UI Kit for all interactions, so they work with the mouse in Interactive Preview and with LEAF.
- Build any stand-in exactly as described above, and keep it obvious in the scene.
- Use real-world scale in centimeters. Keep content inside the user's view during the main task.
- The display is additive: black renders as transparent. Don't rely on black or very dark content to be seen; keep text light and readable from where the user stands.
- Get the basic flow working first, then add detail.
- Write LEAF scenarios for each done criterion, run them in preview, and report which pass. Say which criteria have no test.
- Don't record, identify, or follow people.
- Already tested pure-logic modules exist in `src/logic/` (StepController, DwellTracker, TipResolver, coords, repository) and data files in `data/` (board.json, tips.json, with fallback `board_data.ts` / `tips_data.ts`). Reuse them instead of rewriting. Board UV coordinates are normalized 0 to 1 over the 50 mm board, as seen from the back (already mirrored).

## After the build: judge it
This part is for you, after CLAD finishes.

1. **Does it work?** Ask your agent which LEAF tests passed and which done criteria have no test.
2. **Walk around it.** Open the preview in Interactive Preview. Use WASD to move, Q and E to go down and up, and right-drag (or hold Shift) to look around. Clicking acts as a pinch. Stand where a user would and look at the task.
3. **Ask the three questions.**
   - Does it use what I'm looking at?
   - Does it put something in my space, where it belongs?
   - Does it free my hands or let me keep my eyes up?
   - Would it be just as good on a phone? If so, what would make it need the glasses?
4. **Check comfort.**
   - Everything I need is in view while I do the task. Nothing sits at the edges, behind me, or stuck to my face.
   - Every control is within reach of someone standing there.
   - Text reads easily from where I stand. No dark UI disappearing.
   - Things show when needed and get out of the way.
5. **Label what you know.** Write "logic proven" next to anything the tests and preview show working, and "feel unproven" next to anything only real glasses could tell you (comfort over time, real hand tracking, real recognition).
6. **Fix with design notes, not code.** Tell your agent what to change in design terms, for example: "Move the step card 15 cm lower and next to the pan. Make the Next button twice as big. Re-run the tests." If a fix takes under a minute, like nudging a panel, do it yourself in the scene.
7. **Submit.** Record a video under 3 minutes of your Lens in the preview, public on YouTube. Make your repo public with your Lens Studio project and this `devpost/` folder. Details are on the hackathon site: https://learn-specs.devpost.com/resources

## v2 变更
<!-- 本节为 v2 追加,原简报各段保持原样不改。只记录已实现的内容,依据实际代码与 Assets/SolderSight/tests/leaf/RESULTS.md。 -->

v2 把 v1 演示升级为可用于任意 KiCad 板的版本。下面每一条都以实际代码为准;原文中被 v2 改变的决定在对应条目里标明"v2 中已被替代",原文不改。

### 已实现
- **任意 KiCad 板:** 由 Edge.Cuts 板框决定尺寸与外形,支持正面/背面,每块板有 `board_id`。不再固定为 50×50 mm 背面板。
- **中英双语:** 焊接建议提供英文和中文。
- **两角点对齐(替代 "Scan board" 按钮):** 用户依次指出板子的两个角点。真机用 WorldQuery 命中桌面,预览器命中虚拟桌面。对齐后做缩放校验,比例须在 0.90~1.10 之间。对齐结果由 AnchorModule 保存与恢复,并有 Re-align 重新对齐。**原简报中的 "Scan board" 按钮与扫描动画:v2 中已被替代。**
- **Next/Back 推进与撤销:** 真机上以 Next/Back 按钮为主输入,可前进也可撤销。虚拟烙铁停留判定只在预览器启用。老手模式下点选焊盘。**原简报中"只用虚拟烙铁停留约 1.5 秒推进":v2 中已被替代。**
- **加色显示友好的显示方式:** 去掉暗色遮罩,改用亮色描边和亮点标记当前焊盘。文字字高 5 mm,在 0.42 m 观看距离下最小 4.4 mm。**原简报风险项中的"方案 B 半透明暗色遮罩":v2 中已被替代**(暗色在加色显示器上不可见)。
- **跨会话保存:** 进度、模式、设置按板子分别保存,下次打开同一块板可恢复。
- **设置面板:** 语言(en/zh)、左右手、是否显示位号。位号默认仍不显示,可在设置里打开(原简报"不显示位号"为默认行为,未变)。
- **提示卡位置:** 真机上挂在握烙铁那只手的手腕旁;手丢失 0.5 s 后停靠在板子边缘。
- **板子选择与云端加载:** 板子选择器、运行时换板;用云端短码加载板子,数据源可为 Supabase 或 HTTPS;预览器用 Mock 源,预设短码 DEMK23。
- **浏览器上传页:** 在浏览器本地解析 `.kicad_pcb`,不上传源文件,只上传生成的板子数据;附 Supabase SQL。
- **交付材料:** README(中英文)、一键脚本、发布材料清单。

### 验证状态
- pytest 36 项通过;jest 118 项通过。
- LEAF 共 11 个场景,10 个通过。`solder-ik-reach` 为已知限制:在 IK 虚拟手下,SettingsPanel 的语言按钮和 ModeSwitch 不可达。原因【推测/需验证】:出手时这些控件不在视野内。真机上是否可达:feel unproven。
- logic proven:对齐、Next/Back、模式切换保留进度、跨会话恢复、全部完成流程、提示卡跟随(均有通过的 LEAF 场景或 Jest 测试)。
- feel unproven:手腕卡的舒适度与遮挡、字高 5 mm 的真机可读性、真机 WorldQuery 对齐、Next/Back 的真机手感、设置面板在真机上的可达性。

### 仍未做
- 相机识别 PCB。
- 追踪真实烙铁。
- 语音命令。
