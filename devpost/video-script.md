# SolderSight 演示视频脚本(目标 2:30,上限 3:00)

> 评委不会克隆或运行工程,视频是唯一依据。评分维度:Design、Technical Implementation、Innovation、Presentation。
> 本脚本只展示已实现的功能。语音控制未实现,不出现在画面中,只在旁白里作为"后续规划"一笔带过。AI 补充提示模块默认关闭,不展示。
> 中文为脚本说明,英文旁白供录制使用(视频建议用英文旁白 + 英文字幕)。

## 总览与时间轴

| 时间 | 段落 | 内容 | 对应评分维度 |
|---|---|---|---|
| 0:00–0:30 | 痛点 | 手机实拍焊接素材 + 旁白 | Presentation、Innovation |
| 0:30–2:00 | 预览器完整操作 | 8 个镜头,见下表 | Design、Technical Implementation |
| 2:00–2:30 | AR 设计思考 | 三原则、取舍、开发流程 | Design、Technical Implementation |

总计 2:30,留 30 秒余量,不超过 3:00。

## 如实声明(必须出现在旁白和字幕中)

1. 预览器里用 "Scan board" 扫描动画代替真机相机识别 PCB。真机上由眼镜相机识别并跟踪板子,属于后续工作,本次未实现。
2. 预览器里用鼠标抓取的虚拟烙铁代替真实烙铁和手。真机上由相机识别真实烙铁,属于后续工作,本次未实现。
3. 板子是 5×5 cm 真实尺寸的虚拟板,贴图为真实 PCB 背面。数据来自作者自己用 KiCad 设计的 .kicad_pcb 文件,由 Python 解析器自动生成,只导出背面。
4. 全部 24 个元件焊完的过程在视频中会加速或剪辑,需在字幕标注 "sped up"。

## 第一段 0:00–0:30 痛点(30 秒)

| 镜头 | 时间 | 画面 | 旁白(中文要点) | English narration |
|---|---|---|---|---|
| A1 | 0:00–0:08 | 用户手机实拍:右手握烙铁,视线低头看电脑上的原理图 | 焊板子时,我要先低头看原理图,找到这个元件的数值。 | When I solder a board, I first look down at the schematic to find the value of the part. |
| A2 | 0:08–0:18 | 手机实拍:抬头回到板子,在板上找位号丝印,来回切换(可加快) | 然后抬头,在板子上找位号。一个元件要来回看好几次,二十多个元件就是几十次。 | Then I look up and hunt for the designator on the board. One part means several round trips. Twenty-four parts means dozens. |
| A3 | 0:18–0:25 | 手机实拍:一手烙铁、一手镊子夹元件,腾不出手翻手机 | 我一手拿烙铁,一手拿元件,没有手去翻手机或电脑。 | One hand holds the iron, the other holds the part. No hand is free for a phone or laptop. |
| A4 | 0:25–0:30 | 切到标题卡 "SolderSight",副标题 "AR solder assistant for Snap Spectacles" | SolderSight 把元件数值直接画在焊盘上,眼睛不用离开板子。 | SolderSight draws each part's value right on its pad, so your eyes never leave the board. |

## 第二段 0:30–2:00 预览器完整操作(90 秒)

全程为 Lens Studio Interactive Preview 真实录屏。镜头 B1 到 B8 合计 90 秒。

| 镜头 | 时间(时长) | 画面 | 操作 | 旁白(中文要点) | English narration |
|---|---|---|---|---|---|
| B1 | 0:30–0:40(10 秒) | 俯视略前方视角:虚拟桌面上平放一块 5×5 cm 板子,离视角约 45 cm,板子上方有 "Scan board" 按钮,左侧有 Beginner/Expert 开关 | 不操作,缓慢拉近视角,让观众看清尺寸和位置 | 这是 Lens Studio 预览器。桌上是按 5 厘米真实尺寸做的板子,贴图是我自己设计的 PCB 背面。预览器里没有真机,所以用虚拟桌面代替真实桌子。 | This is Lens Studio's preview. On the table is a real-size 5 by 5 centimeter board, textured with the back of my own KiCad design. There is no device here, so a virtual table stands in for the real one. |
| B2 | 0:40–0:55(15 秒) | 板子近景,"Scan board" 按钮 | 鼠标点击按钮,扫描线从板子一端扫到另一端,字幕标注 "Stand-in for camera recognition" | 点击 Scan board。真机上,这一步由眼镜相机识别 PCB。预览器里用扫描动画代替,这部分是后续工作。扫描线扫过时,24 个元件的数值依次出现在各自的焊盘上。 | I press Scan board. On real glasses the camera would recognize the PCB. In the preview, a scan animation stands in for that. It is future work. As the line sweeps, the value of each of the 24 parts appears on its pad. |
| B3 | 0:55–1:05(10 秒) | 板子近景:数值压在焊盘上(如 "100k"、"0.1uf"),没有位号;每个元件盖暗色遮罩;当前元件黄色高亮,其余变暗;板子近端进度条 "0 / 56 pads" | 不操作,镜头缓慢平移,在进度条处停留 | 数值直接压在焊盘上,不显示位号,我不用再找丝印。每个元件盖着暗色遮罩,像一块待焊的空板。新手模式只高亮当前要焊的一个,近端进度条显示 0 / 56 个焊盘。 | Values sit right on the pads. No designators, so no more hunting for silkscreen. Each part is covered by a dark mask, like an empty board. Beginner mode highlights only the current part, and the progress bar reads 0 of 56 pads. |
| B4 | 1:05–1:15(10 秒) | 近景依次带过 D2、U11、Q1、TF 卡座 U13:线框轮廓加方向箭头 | 逐个移动视角对准这四个元件 | 有方向的元件,二极管 D2、U11、Q1 和 TF 卡座,画出线框和方向箭头,不会装反。 | Parts with orientation, the diode D2, U11, Q1 and the TF card holder, get a wireframe and an arrow, so they go in the right way round. |
| B5 | 1:15–1:35(20 秒) | 近景:鼠标抓起 17 cm 虚拟烙铁,移向高亮焊盘;烙铁尖停住,品红色停留环约 1.5 秒走满;焊盘闪绿;该元件数值和遮罩淡出,露出贴图里的真实元件;高亮自动跳到下一个;进度条数字增加。至少完整演示 2 个元件,第二个可适当加快 | 鼠标点击抓起烙铁,移到高亮焊盘,保持不动约 1.5 秒,再移到下一个 | 鼠标代替手来抓烙铁,真机上这里是相机识别的真实烙铁,同样属于后续工作。烙铁尖停在焊盘上,品红色的环走满,焊盘闪绿。这个元件的数值和遮罩消失,露出真实元件,高亮自动跳到下一个。 | The mouse stands in for my hand and the iron. On real glasses the camera would track the real iron, which is also future work. I hold the tip on the pad, the magenta ring fills, and the pad flashes green. The value and mask fade out to reveal the real part, and the highlight moves on by itself. |
| B6 | 1:35–1:45(10 秒) | 近景:烙铁手柄旁的提示卡,显示数值、烙铁温度、烙铁头类型(尖头/刀头/马蹄头)和防虚焊要点;移动烙铁,卡片跟随;切到 D2 时多一条极性说明 | 拖动烙铁在板子上移动,再移到 D2 | 提示卡贴在烙铁手柄旁边,跟着烙铁走,不挡烙铁尖。上面是烙铁温度、烙铁头类型和防虚焊要点。焊 D2 时还有极性说明。(温度为占位数值,录制前需作者核对) | The tip card rides beside the iron's handle and follows it, never covering the tip. It shows the iron temperature, the tip type and a cold-joint tip. For D2 it adds a polarity note. |
| B7 | 1:45–1:52(7 秒) | 烙铁靠近时出现的 "Done" 后备按钮;随后点击板子左侧 Beginner/Expert 开关,已完成的元件保持已完成,老手模式显示全部未完成元件 | 点击 Done 完成一个元件;点击开关切到 Expert,再切回 | 停留判定外还有 Done 按钮作后备。左边的开关可以在新手和老手模式间切换,已完成的状态保留,老手模式显示全部元件,可以任选下一个。 | A Done button is the fallback if dwell fails. The switch on the left toggles Beginner and Expert. Progress is kept, and Expert shows every part so I can pick any next one. |
| B8 | 1:52–2:00(8 秒) | 剪辑/加速("sped up" 字幕):剩余元件快速完成;最后板上不再有虚拟元件,出现 "All 24 soldered",板子只剩真实 PCBA | 提前录好快进素材,或剪辑拼接 | 全部焊完,板上没有任何虚拟元件,出现 "All 24 soldered",只剩一块真实的 PCBA。 | When the last part is done, no virtual part is left. "All 24 soldered" appears, and only the real PCBA remains. |

镜头时长核对:10 + 15 + 10 + 10 + 20 + 10 + 7 + 8 = 90 秒。

## 第三段 2:00–2:30 AR 设计思考(30 秒)

| 镜头 | 时间 | 画面 | 旁白(中文要点) | English narration |
|---|---|---|---|---|
| C1 | 2:00–2:12 | 三原则字幕卡:Shares your view / Anchored in the world / Hands free;叠加板子画面 | 三个原则:板子是眼镜看到的真实物体;数值按真实尺寸压在焊盘上;一手烙铁一手元件,眼睛始终在板子上。这个场景用手机或电脑做不到,因为要么低头,要么占手。 | Three principles. The board is a real object the glasses see. Values sit on pads at real size. One hand holds the iron, the other the part, and my eyes stay on the board. A phone or laptop cannot do this: it needs my eyes or my hands. |
| C2 | 2:12–2:24 | 对比画面:设计简报中 20 cm 改 40 cm 的说明(文字卡),不显示位号的前后对比,提示卡贴在烙铁旁 | 用 plan-lens 做了三个取舍:眼睛到板子的距离从 20 厘米改成 40 厘米左右,更舒适;不显示位号,只显示数值;提示卡跟着烙铁,而不是浮在眼前像网页。 | With plan-lens I made three trade-offs. Viewing distance went from 20 to about 40 centimeters, which is more comfortable. I show values, not designators. The tip card follows the iron instead of floating in front of me like a web page. |
| C3 | 2:24–2:30 | 开发流程字幕:plan-lens → CLAD + Lens Studio MCP → LEAF tests;结尾卡 "Voice control: future work" 与仓库地址 | 开发全程用 plan-lens 规划,CLAD 加 Lens Studio MCP 构建,LEAF 测试验证。语音控制和真机相机识别是下一步。谢谢观看。 | I planned with plan-lens, built with CLAD and the Lens Studio MCP, and tested with LEAF. Voice control and real camera recognition are next. Thanks for watching. |

## 三原则如何满足

| 原则 | SolderSight 如何满足 | 视频中的证据镜头 | 诚实标注 |
|---|---|---|---|
| 共享视野(Shares your view) | Lens 作用于用户正在看的真实物体,即桌上的 PCB。真机上,眼镜相机识别并跟踪板子位置与朝向(以银色焊盘定位),烙铁位置同理。 | B2、B5 | 预览器里用 "Scan board" 扫描动画和鼠标抓取的虚拟烙铁代替,真机识别是后续工作,不夸大。 |
| 锚定现实(Draws in the world) | 元件数值按 5×5 cm 真实尺寸压在对应焊盘上,不显示位号。D2、U11、Q1、U13 用线框和箭头标出轮廓与方向。内容不是浮在眼前的网页,而是贴在板上。板子离视角约 45 cm,略低于视线、平放。 | B1、B3、B4 | "feel unproven":真实眼镜下的舒适度、文字可读性需真机验证。 |
| 解放双手(Leaves your body free) | 一手烙铁、一手物料,眼睛一直在板子上。进度自动推进(停留 1.5 秒自动完成并跳到下一个),不需要手去点下一步。提示卡贴在烙铁手柄旁,不挡烙铁尖。 | B5、B6 | 停留判定在预览器里已验证,"logic proven"。Done 按钮只是后备。语音控制未实现,仅作后续规划。真机手部遮挡未验证,"feel unproven"。 |

为什么手机或电脑做不到:手机、电脑需要低头抬头对照,并占用一只手。眼镜把每个元件的位置画在板子上,眼睛不用离开。

## 后续规划(只在旁白里提及,画面不展示)

- 真机相机识别 PCB 并跟踪位置与朝向。
- 真机相机识别真实烙铁位置。
- 语音控制(如 "下一步"),本版未实现,也不配按钮。
- 板子正面元件(本版只做背面)。

## 录制清单

### 一、需要用户手动准备的素材

- [ ] 手机实拍真实焊接片段(第一段 A1、A2、A3 用),建议 3 段,每段 10 秒以上:
  - 低头看电脑上原理图的画面。
  - 抬头在板子上找位号丝印的来回切换画面(可后期加速)。
  - 一手烙铁、一手镊子夹元件的画面。
- [ ] 实物板特写 1 到 2 段:拍摄板子背面,用于与贴图对照,可在 A4 或 C1 衬底使用。
- [ ] 手机素材拍摄要求:横屏 1080p 或以上,光线充足,不拍摄人脸,不拍摄无关人员(设计简报要求不记录、不识别人)。
- [ ] 英文旁白录音(或用清晰的配音),另备英文字幕文件。
- [ ] 核对 B6 中提示卡的烙铁温度数值。tips 数值为占位,需用户审核后再录制。
- [ ] 视频剪辑软件(任意),用于拼接 A、B、C 三段、加字幕、标注 "sped up"。
- [ ] 不要在视频中展示 Source_PCB 文件或正面数据(需求 11.8)。

### 二、Lens Studio 录屏设置建议

- 使用 Interactive Preview 模式录制。
- 视角操作:WASD 平移,Q/E 下降和上升,按住右键拖动(或按住 Shift)环视。点击相当于捏合。
- 站在真实用户的位置:板子在视线下方约 45 cm,先用 B1 的视角让观众理解尺寸。
- 录屏分辨率:建议 1920×1080,60 fps 更好,至少 30 fps。预览窗口放大到全屏或接近全屏,避免缩略图式的小窗。
- 录屏前关闭无关面板和通知,隐藏个人信息。
- 鼠标指针保持可见,方便观众看出"鼠标 = 手的捏合"。
- 分镜头分别录制 B1 到 B8,每段留 2 秒头尾余量,便于剪辑。B5 的停留环动作要慢一点、完整。
- B8 的"全部焊完"可在预览器里先快速完成全部元件后录制,在剪辑中加 "sped up" 字幕。
- 录制前确认:文字在深色或亮色背景下都清晰可读(显示是加色的,黑色即透明)。
- 先试录 10 秒,检查画面、帧率和声音,再正式录制。

### 三、YouTube 上传与提交

- [ ] 总长小于 3:00(目标 2:30)。
- [ ] 可见性必须设为 Public(公开),上传后用无痕窗口确认可打开。
- [ ] 标题含 SolderSight 和 Learn AR with SPECS 字样,描述中附仓库地址。
- [ ] 视频包含 Lens Studio 预览器的真实录屏。
- [ ] 视频中说明了预览器用扫描动画和鼠标虚拟烙铁代替真机识别。
- [ ] 北京时间 2026-12-08 04:00 前完成上传,最晚不超过 06:00(截止为 PST 2026-12-07 2:00pm)。
- [ ] 仓库含 Lens Studio 完整工程和 `devpost/` 文件夹;若为私有仓库,已添加协作者 testing@devpost.com 和 jholmes@devpost.com。

## 评分维度自检

| 维度 | 本视频如何体现 |
|---|---|
| Design | B3、B4、B6 展示层级清晰的完整体验;C2 说明避开"浮在眼前的网页"的取舍 |
| Technical Implementation | B1 说明 KiCad 数据经 Python 解析器自动生成;C3 说明使用 plan-lens、CLAD + Lens Studio MCP、LEAF 测试 |
| Innovation | A 段痛点与 SolderSight 的"数值直接压在焊盘上"的新做法 |
| Presentation | 痛点、演示、思考三段结构完整,如实声明预览器的替代方式 |
