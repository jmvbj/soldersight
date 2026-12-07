# SolderSight: an AR soldering assistant for Spectacles

**Pitch:** Pinch two corners of any KiCad board, and SolderSight walks you pad by pad through the soldering order, with each component's value drawn on its pad. Your eyes stay on the board.

**Demo video:** https://youtu.be/B8eGUYDea3s · **Code:** https://github.com/jmvbj/soldersight

## What it does

SolderSight is a Lens Studio project for Snap Spectacles. The status labels below follow one rule: **logic proven** means automated tests cover it; **feel unproven** means it needs real glasses, which I did not have.

- **Any KiCad board.** A Python parser reads a `.kicad_pcb` file and exports one side. A browser upload page does the same parsing locally. Neither tool uploads the source file or outputs net names. (logic proven)
- **Two-corner alignment.** You pinch two opposite corners of the real board. The Lens checks the distance against the board diagonal and places the overlay at real size. The pose is saved as a spatial anchor and restored at the next start. (alignment geometry: logic proven; real-surface pinch and anchor restore on device: feel unproven)
- **Next / Back on device, dwell in preview.** On Spectacles you press **Next** or **Back** to move through pads, small parts first. In the preview, a virtual iron completes a pad by dwelling 1.5 s. (logic proven in preview)
- **Additive-display colors.** Bright outlines with readable line width, no dark fills. (feel unproven)
- **Progress and settings** persist across sessions, per board: language, dominant hand, reference designators on or off. (logic proven)
- **Bilingual tip card** (English and Chinese) attached to the wrist of the soldering hand. In the preview it sits beside the virtual iron handle. (content: logic proven; wrist position and comfort: feel unproven)
- **Board selector and cloud short codes.** Pick a built-in board or type a 6-character code. The preview uses a mock source for the demo code, so no network is needed. (logic proven)
- **Developer kit.** README in English and Chinese, a one-step setup script, and a publishing checklist.

Tests: pytest for the parser, Jest with fast-check property tests for the logic, and 11 LEAF scenes in the preview. 10 pass. `solder-ik-reach` fails as a documented known limitation: the preview's IK hand cannot reach two controls that start outside its field of view.

## Who it's for

Hobbyists, students and small-batch makers who solder their own boards. Both hands are busy, so checking a schematic means putting something down and looking away. Beginner mode shows one pad at a time. Expert mode lets you pick any pad.

## What I learned about AR design

- **A fake button is not a feature.** My first version used a "Scan board" button as a stand-in for recognition. In v2 I replaced it with something that works on real glasses: two pinched corners and a distance check.
- **Dark means transparent.** On an additive display, black shows nothing. I switched to bright outlines and stopped relying on dark masks.
- **Design for what the hardware can sense.** Spectacles cannot track a real soldering iron. So the real-device flow uses Next and Back, and the dwell interaction stays in the preview.
- **Put text on the pad, not in a floating panel.** Values sit where the work happens, and the tip card follows the hand that holds the iron.
- **Show things only when needed.** Beginner mode shows the current pad. Designators are off by default. The tip card hides when everything is done.
- **Be honest about evidence.** Tests prove the logic. They do not prove how it feels in the eye. I label every feature either way.

## Limitations and next steps

- Not implemented: camera recognition of the PCB, tracking the real iron, voice commands.
- Next: test on real Spectacles, covering corner pinch on real surfaces, anchor restore, wrist card comfort, readability at about 0.42 m, and the feel of the controls.
- The preview shows a plain grey board for non-default boards.

---

## 提交核对清单(中文,不随英文说明粘贴到 Devpost)

- [ ] 仓库公开;若为私有,已添加两位协作者:testing@devpost.com 与 jholmes@devpost.com
- [ ] 仓库包含 Lens Studio 工程,且根目录有 `devpost/`
- [ ] 仓库不含任何密钥或令牌(`.mcp.json`、`remote_config.local.ts` 等),不含源 PCB(`*.kicad_pcb`)
- [ ] YouTube 视频为 Public,时长 < 3 分钟
- [ ] 北京时间 2026-12-08 04:00 前完成上传(最晚 06:00)
- [ ] 上方英文说明(核对清单之前的部分)已粘贴到 Devpost
