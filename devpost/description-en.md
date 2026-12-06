# SolderSight: an AR soldering assistant for Spectacles

**Pitch:** While you solder a PCB, SolderSight puts each component's value directly on the pad it belongs to, so you can keep your eyes on the board instead of flipping back to a schematic.

## What it does

SolderSight is an overlay for a real 5 × 5 cm PCB (the back of a board I designed in KiCad). In Lens Studio's preview, you press **Scan board** and 24 component values (for example "100k") appear on their pads, at real size and without reference designators. The board starts under a dark mask that stands for an unsoldered board.

- **Beginner mode** highlights one component at a time and shows a progress bar (x/56 pads). **Expert mode** shows everything, and finished parts stay marked as done.
- D2, U11, Q1 and the TF card socket get a wireframe outline and a direction arrow.
- You grab a 17 cm virtual soldering iron with the mouse. Hold its tip on a pad for 1.5 s. A magenta ring fills, the pad flashes green, and the value fades out to reveal the real component. A **Done** button is the fallback.
- A tip card next to the iron's handle follows the iron. It shows iron temperature, tip type, a note on avoiding cold joints, and diode polarity.
- When all parts are done, the lens shows "All 24 soldered".

## Who it's for

Hobbyists and students who solder their first boards, and makers who build small batches. Both hands are busy (iron in one, part in the other), so looking up at a laptop or phone for a schematic costs time and causes mistakes. Beginner mode guides step by step. Expert mode lets experienced people pick any part.

## What I learned about AR design

- **Place information where the work is.** Values sit on the pads. A card that follows the iron works better than one fixed in a corner of the view.
- **Less is clearer.** I removed reference designators because values alone were enough, and extra text added visual noise.
- **Design for a comfortable distance.** I first wanted the board 20 cm from the eyes. I moved it to about 40 cm, which is more realistic for glasses.
- **Be honest about stand-ins.** A visible "Scan board" button and animation stand in for camera recognition. I did not fake recognition.
- **Keep the card out of the way.** It sits beside the handle so it does not cover the tip or the pad.

## How it was built

I used the plan-lens skill to write an approved design brief (`devpost/design-brief.md`). Then CLAD with the Lens Studio MCP built the scene, and LEAF tests checked it against the done criteria. A Python parser reads the `.kicad_pcb` file and generates the board data, exporting only the back side. The pure-logic modules have property-based tests (Jest with fast-check, and pytest with hypothesis).

## Limitations and next steps

- Recognition of the board and the real iron is **not implemented**. The preview uses the scan animation and a mouse-grabbed virtual iron. On real glasses, camera recognition is future work.
- Voice control is not implemented. It is planned for later.
- The logic is proven in tests and the preview. Comfort, hand occlusion and the 1.5 s dwell on real Spectacles are **feel unproven**, because I had no device.
- Only the back of the board is covered.

---

## 提交核对清单(中文,不随英文说明粘贴到 Devpost)

- [ ] 仓库包含 Lens Studio 工程,且根目录有 `devpost/`
- [ ] 仓库不含 `esp.kicad_pcb`、`.mcp.json`、`.kiro/settings/mcp.json` 等令牌或源文件
- [ ] 若为私有仓库,已添加两位协作者:testing@devpost.com 与 jholmes@devpost.com
- [ ] YouTube 视频为 Public,时长 < 3 分钟
- [ ] 北京时间 2026-12-08 04:00 前完成上传(最晚截止 06:00)
- [ ] 上方英文说明(核对清单之前的部分)已粘贴到 Devpost
