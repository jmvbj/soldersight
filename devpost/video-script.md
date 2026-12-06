# SolderSight v2 演示视频脚本(目标 2:30,上限 3:00)

> 评委不克隆、不运行工程,3 分钟内的 YouTube 视频是唯一依据。评分维度:Design、Technical Implementation、Innovation、Presentation。
> 本脚本只写 v2 已实现、且能在 Lens Studio 预览器里录出来的内容。依据:`Assets/SolderSight/tests/leaf/RESULTS.md`(2026-12-06,11 个场景,10 通过,1 个已知限制)与实际代码。
> 中文为脚本说明,英文旁白供录制使用(建议英文旁白 + 英文字幕)。
> 本版取代 v1 脚本(v1 的 "Scan board" 按钮与 Beginner/Expert 开关画面已不存在)。

## 总览与时间轴

| 时间 | 段落 | 内容 | 对应评分维度 |
|---|---|---|---|
| 0:00–0:30 | 痛点 | 用户手机实拍真实焊接素材 + 旁白 | Presentation、Innovation |
| 0:30–2:00 | 预览器操作 | 11 个镜头(B1–B11),见第二段 | Design、Technical Implementation |
| 2:00–2:30 | 设计思考 | 三原则、四个设计取舍、验证状态、开发流程 | Design、Technical Implementation |

总计 2:30,留 30 秒余量,不超过 3:00。

## 如实声明(必须出现在旁白和字幕中)

1. 预览器里用**虚拟板**代替真实板,用**鼠标**代替真实的手(点击 = 捏合)。
2. **未做**相机识别 PCB:v2 用"两角对齐"让用户自己告诉系统板子在哪,不是自动识别。
3. **未做**追踪真实烙铁:预览器里的虚拟烙铁只用于预览演示;真机用 Next 按钮推进。
4. **未做**语音命令。
5. **真机手感未验证**(feel unproven):作者没有 Spectacles 真机。
6. "Demo source" 板子来自预览器内置的模拟数据源,不是真实云端;真机走云端短码。
7. 板子数据来自作者自己用 KiCad 设计的 PCB,由 Python 解析器自动生成,只含背面元件。
8. 全部完成的过程会剪辑或加速,字幕标注 "sped up"。

## 第一段 0:00–0:30 痛点(用户手机拍的真实焊接素材)

| 镜头 | 时间 | 画面 | 旁白(中文要点) | English narration |
|---|---|---|---|---|
| A1 | 0:00–0:08 | 手机实拍:右手握烙铁,视线低头看电脑上的原理图 | 焊板子时,我要先低头看原理图,找到这个元件的数值。 | When I solder a board, I first look down at the schematic to find the value of the part. |
| A2 | 0:08–0:18 | 手机实拍:抬头回到板子,找位号丝印,来回切换(可加快) | 然后抬头,在板子上找位号。一个元件要来回看好几次,二十多个元件就是几十次。 | Then I look up and hunt for the designator on the board. One part means several round trips. Twenty-four parts means dozens. |
| A3 | 0:18–0:25 | 手机实拍:一手烙铁、一手镊子夹元件,腾不出手翻手机 | 我一手拿烙铁,一手拿元件,没有手去翻手机或电脑。 | One hand holds the iron, the other holds the part. No hand is free for a phone or laptop. |
| A4 | 0:25–0:30 | 标题卡 "SolderSight",副标题 "AR solder assistant for Snap Spectacles" | SolderSight 把元件数值直接画在焊盘上,眼睛不用离开板子。 | SolderSight draws each part's value right on its pad, so your eyes never leave the board. |

## 第二段 0:30–2:00 预览器操作(90 秒,Lens Studio Interactive Preview 真实录屏)

每个镜头标注验证状态:**logic proven** = 有自动化测试(LEAF 场景或单元/属性测试)证明逻辑;**feel unproven** = 只有真机才能判断手感和显示效果。

| 镜头 | 时间(时长) | 画面 | 操作 | 中文旁白要点 | English narration | 验证状态 |
|---|---|---|---|---|---|---|
| B1 | 0:30–0:36(6 秒) | 预览器全景:虚拟桌面上一块 5×5 cm 虚拟板,板旁出现提示 "Pinch corner 1 (top-left)"。字幕 "Virtual board + mouse stand in for real board + hand" | 不操作,缓慢拉近视角 | 预览器里没有真机,所以用虚拟板代替真实板,用鼠标代替我的手。 | There is no device in the preview, so a virtual board stands in for the real board, and the mouse stands in for my hand. | — |
| B2 | 0:36–0:48(12 秒) | 板子近景。鼠标在虚拟板左上角点一次,出现亮色标记,提示变为 "Pinch the opposite corner";再在右下角点一次;随后扫描线扫过,叠加层出现 | 点左上角 → 点右下角 → 等待扫描线 | 我不做假的扫描按钮。我捏合板子的两个对角,系统由此算出板子的位置和朝向,然后扫描线扫过,元件信息出现。相机自动识别 PCB 这一步没有做。 | I do not fake a scan button. I pinch two opposite corners, and the lens works out where the board is and how it is rotated. Then the scan line sweeps across. Camera recognition of the PCB is not built. | 对齐逻辑 logic proven(`solder-align`,用测试替身给角点);鼠标射线命中虚拟桌面这条真实输入路径需人工确认;真机两角捏合 feel unproven |
| B3 | 0:48–0:56(8 秒) | 新手模式:当前分组的元件亮色描边,数值压在焊盘上(如 "100k"),没有位号;其余元件不抢眼;进度条数字 | 不操作,镜头缓慢平移,在进度条处停留 | 新手模式一次只亮一组元件。亮色描边加数值,直接压在焊盘上。我不用再找丝印。 | Beginner mode lights up one group at a time. A bright outline and the value sit right on the pads, so I never hunt for silkscreen. | 显示逻辑 logic proven(`solder-scan-overlay`、`solder-mode-display`);数值是否精确对齐焊盘需人工目视;加色显示观感 feel unproven |
| B4 | 0:56–1:04(8 秒) | 板子近端 Next / Back 按钮:点 Next,高亮跳到下一组,进度增加;点 Back,回到上一组 | 点 Next 两次,点 Back 一次 | 真机上我无法追踪真实烙铁,所以用 Next 和 Back 推进。点 Next 去下一组,点 Back 退回,进度不丢。 | On real glasses I cannot track the real iron, so I move on with Next and Back. Next goes forward, Back goes back, and progress is kept. | 逻辑 logic proven(`solder-next-back`、进度保存);真机按钮手感 feel unproven |
| B5 | 1:04–1:14(10 秒) | 近景:鼠标抓起虚拟烙铁,烙铁尖停在高亮焊盘上,停留环走满约 1.5 秒,焊盘闪绿,高亮跳到下一个。字幕 "Preview only: virtual iron" | 抓烙铁 → 移到焊盘 → 静止约 1.5 秒 | 预览器里我还可以抓虚拟烙铁,停在焊盘上 1.5 秒算完成。这只是预览专用,真机用 Next,不追踪真实烙铁。 | In the preview I can also grab a virtual iron and hold it on a pad for 1.5 seconds. That is preview only. On real glasses I use Next. The real iron is not tracked. | 停留逻辑 logic proven(`solder-step-advance`、DwellTracker 测试);真机不使用,烙铁手感不适用 |
| B6 | 1:14–1:22(8 秒) | 提示卡:英文 Temp / Tip / 要点三行;再切到 D2,多一行极性说明 | 拖动烙铁,再把当前目标切到 D2(用 Next) | 提示卡显示烙铁温度、烙铁头和防虚焊要点。焊 D2 时,多一条极性提示。 | The tip card shows iron temperature, tip type and a cold-joint tip. For D2, it adds a polarity note. | 内容与跟随 logic proven(`solder-step-advance`、`solder-tipcard-follows-iron`);是否遮挡烙铁尖需人工目视;真机手腕卡 feel unproven;温度为占位值,须作者核对 |
| B7 | 1:22–1:29(7 秒) | 设置面板:点 Language 行,提示卡和文字切换为中文 | 点 Language | 设置面板里一键切换中文。提示卡立刻变成中文,英文和中文都能用。 | One tap in the settings panel switches to Chinese. The tip card updates right away. Both languages work. | 语言切换逻辑属 v2 需求;预览器 IK 手够不到此控件(`solder-ik-reach` 已知限制),手感 feel unproven。录制用鼠标点击 |
| B8 | 1:29–1:36(7 秒) | 切换到老手模式:显示全部未完成元件;鼠标点选任意一个元件作为当前目标 | 切老手模式 → 点选一个元件 | 老手模式显示全部元件,我可以直接点选下一个要焊的。 | Expert mode shows every part, and I can pick any one to solder next. | 切换不丢进度 logic proven(`solder-mode-toggle-keeps-progress`);真机模式开关手感 feel unproven |
| B9 | 1:36–1:46(10 秒) | 板子选择器:点 DEMK23,加载另一块 40×30 的板,状态文字 "Demo source";随后重新对齐新板 | 点 DEMK23 → 等待加载 → 两角对齐新板 | 板子选择器里点 DEMK23,加载另一块 40 乘 30 的板子。这里是预览器内置的 Demo source。真机上,同样的流程是输入云端短码。 | In the board selector I tap DEMK23 and a different 40 by 30 board loads. This is the built-in Demo source. On real glasses, the same step takes a cloud short code. | 加载与切换逻辑 logic proven(远程加载器测试、Mock 加载流程);真实云端未在视频中展示;真机输入短码 feel unproven |
| B10 | 1:46–1:52(6 秒) | 浏览器打开上传网页:选 .kicad_pcb 文件,页面本地解析并显示元件数量与板子信息。**不要拍到 URL/密钥输入框内容** | 选择文件 → 等待解析结果 | 新板子通过一个网页上传。文件在浏览器里本地解析,不经过服务器。 | New boards come in through a web page. The file is parsed locally in the browser. | 解析逻辑 logic proven(Python 与 JS 解析器测试);云端上传本身不在视频中展示 |
| B11 | 1:52–2:00(8 秒) | 回到 esp-50:剪辑或加速("sped up" 字幕)剩余元件;出现 "All 24 soldered",板上不再有虚拟元件 | 提前录好快进素材后剪入 | 全部焊完,出现 "All 24 soldered",板上只剩一块真实的 PCBA。 | When the last part is done, "All 24 soldered" appears, and only the real PCBA remains. | logic proven(`solder-all-done-v2`) |

镜头时长核对:6 + 12 + 8 + 8 + 10 + 8 + 7 + 7 + 10 + 6 + 8 = 90 秒。

## 第三段 2:00–2:30 设计思考(30 秒)

| 镜头 | 时间 | 画面 | 旁白(中文要点) | English narration |
|---|---|---|---|---|
| C1 | 2:00–2:10 | 三原则字幕卡:Shares your view / Draws in the world / Leaves your body free,叠加板子画面 | 三个原则:板子是眼镜看到的真实物体;数值按真实尺寸压在焊盘上;一手烙铁一手元件,眼睛始终在板子上。手机或电脑做不到,因为要么低头,要么占手。 | Three principles. The board is a real object in view. Values sit on the pads at real size. One hand holds the iron, the other the part, and my eyes stay on the board. A phone or laptop needs my eyes or my hands. |
| C2 | 2:10–2:22 | 文字卡四行(逐行出现):1 假 Scan → 两角对齐;2 加色显示不用暗色;3 Next 按钮;4 logic proven / feel unproven | 四个取舍。一,我把假的 Scan 按钮改成真实可用的两角对齐,因为它不依赖相机识别,真机上也能用。二,显示是加色的,黑色是透明,所以我用亮色描边,不用暗色遮罩。三,真机无法追踪烙铁,所以加了 Next 按钮。四,我分清两件事:逻辑有测试,已证明;真机手感没验证,我不假装。 | Four trade-offs. One: I replaced a fake Scan button with a two-corner alignment that works without camera recognition, so it can work on real glasses. Two: the display is additive and black is transparent, so I use bright outlines, not dark masks. Three: a real iron cannot be tracked, so I added a Next button. Four: the logic is proven by tests, and the feel on real glasses is unproven. I do not pretend otherwise. |
| C3 | 2:22–2:30 | 开发流程字幕:plan-lens → CLAD + Lens Studio MCP → LEAF;结尾卡 "Not built: camera PCB recognition, real iron tracking, voice" 与仓库地址 | 开发用 plan-lens 规划,CLAD 加 Lens Studio MCP 构建,LEAF 测试验证。相机识别 PCB、追踪真实烙铁和语音命令没有做。谢谢观看。 | I planned with plan-lens, built with CLAD and the Lens Studio MCP, and tested with LEAF. Camera PCB recognition, real iron tracking and voice commands are not built. Thanks for watching. |

## 功能验证状态汇总(与简报、描述保持一致)

| 功能 | 状态 | 依据 |
|---|---|---|
| 两角对齐与扫描 | logic proven;真实鼠标射线路径需人工;真机两角捏合 feel unproven | `solder-align` |
| 对齐后叠加层、数值与线框 | logic proven;数值对齐焊盘需人工目视 | `solder-scan-overlay` |
| 新手/老手模式显示与切换不丢进度 | logic proven | `solder-mode-display`、`solder-mode-toggle-keeps-progress` |
| Next / Back | logic proven;真机手感 feel unproven | `solder-next-back` |
| 停留 1.5 s 完成(预览专用) | logic proven;真机不使用 | `solder-step-advance` |
| 手动确认后备(Done) | logic proven | `solder-confirm-fallback` |
| 提示卡内容、跟随烙铁 | logic proven;手腕卡位置与遮挡 feel unproven | `solder-tipcard-follows-iron` |
| 进度恢复 | 预览器内只验证存储与恢复分支;真机锚点恢复 feel unproven | `solder-persistence-restore` |
| 全部完成 "All N soldered" | logic proven | `solder-all-done-v2` |
| 控件可达性(语言、模式开关) | 预览器 IK 手够不到,已知限制;真机 feel unproven | `solder-ik-reach` 失败(需求 25.7) |
| 云端短码加载(Mock 演示) | logic proven;真实云端与真机输入未在视频展示 | 远程加载器测试 |
| 加色显示观感、舒适度 | feel unproven | 需真机 |

## 录制清单

### 一、录制前检查

- [ ] 默认板为 esp-50。
- [ ] 语言为 en(设置面板 Language 显示 English)。
- [ ] 调试开关全部关闭(debugLog、debugDwell、AI 提示等不要开)。
- [ ] 预览存储里若已有对齐记录,启动会自动恢复并扫描。想录对齐流程(B1、B2),先点 Re-align。
- [ ] 如需从头录,先点 Clear progress,让进度回到 0。
- [ ] 核对 B6 提示卡的烙铁温度(tips 数值为占位,需作者审核)。
- [ ] B10 上传网页不要露出 URL、anon key;不展示 `.kicad_pcb` 源文件内容和正面数据。
- [ ] 关闭无关面板、通知和个人信息。

### 二、已知的预览器录制注意事项

- **默认预览相机视角**下,近端 Next/Back 按钮与板面可能落在画面底边以下。录制前按住右键拖动,把视角向下压;或用 WASD 平移、Q/E 升降调整。
- **建议观察位置**:相机在板子正上方偏近端约 40–45 cm,俯视角度略向下,使板面、近端 Next/Back 与进度条同时落在画面中,板子占画面宽度的一半以上。以实际画面为准,录制前先试录 10 秒确认。
- **Preview 面板比例**:若为竖长比例,先调成横向 16:9 再录,避免成片出现黑边或内容被裁。
- 点击相当于捏合;WASD 平移,Q/E 下降和上升,按住右键拖动(或按住 Shift)环视。
- 录屏 1920×1080,至少 30 fps。鼠标指针保持可见,便于观众理解"鼠标 = 手"。
- 分镜头分别录制,每段头尾留 2 秒余量。B5 的停留要慢、完整。
- B9 切换板子后需重新对齐新板;B11 要在 esp-50 上单独录一段"全部完成"快进素材,剪辑时放在 B10 之后,加 "sped up" 字幕。
- 加色显示下黑色即透明,字幕和叠加文字要在深色与亮色背景下都能读。

### 三、需用户手动准备的素材

- [ ] 手机实拍真实焊接片段(A1、A2、A3),横屏 1080p 或以上,光线充足,不拍摄人脸和无关人员。
- [ ] 实物板背面特写 1 到 2 段(A4 或 C1 衬底用)。
- [ ] 英文旁白录音与英文字幕文件。
- [ ] 剪辑软件:拼接 A、B、C 三段,标注 "sped up"。

### 四、YouTube 上传与提交

- [ ] 总长小于 3:00(目标 2:30)。
- [ ] 可见性设为 **Public**,上传后用无痕窗口确认可打开。
- [ ] 标题含 SolderSight 与 Learn AR with SPECS 字样,描述中附仓库地址。
- [ ] 视频包含 Lens Studio 预览器真实录屏,并说明虚拟板与鼠标是替代,未做相机识别、未追踪真实烙铁、未做语音,真机手感未验证。
- [ ] **北京时间 2026-12-08 04:00 前上传,最晚不超过 06:00**(截止为 PST 2026-12-07 2:00pm)。
- [ ] 仓库含 Lens Studio 工程和 `devpost/` 文件夹;私有仓库需添加 testing@devpost.com 与 jholmes@devpost.com。

## 评分维度自检

| 维度 | 本视频如何体现 |
|---|---|
| Design | B2–B6 展示完整连贯的体验;C2 讲清为什么放弃假 Scan、为什么用亮色而非暗色、为什么加 Next |
| Technical Implementation | B9、B10 展示板子数据来源(KiCad 解析、Mock/云端短码、本地解析上传页);C3 说明 plan-lens、CLAD + Lens Studio MCP、LEAF 的使用;C2 区分 logic proven 与 feel unproven |
| Innovation | A 段痛点与"数值直接压在焊盘上"的做法;两角对齐不依赖相机识别 |
| Presentation | 痛点、演示、思考三段结构;如实声明替代方式与未做项 |
