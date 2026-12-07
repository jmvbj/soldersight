# SolderSight

SolderSight is an AR soldering assistant for Snap Spectacles (SPECS), built with Lens Studio. It overlays pad positions and soldering tips on a real PCB, and walks you through the pads one by one.

中文说明见 [README.zh-CN.md](README.zh-CN.md).

**Demo video (Lens Studio preview, 1:11):** https://youtu.be/B8eGUYDea3s

> Status legend used in this document
> - **logic proven**: covered by automated tests (pytest, Jest, LEAF scenes in the Lens Studio preview).
> - **feel unproven**: depends on real hardware (comfort, readability, hand tracking, real surfaces). Not verified on a device.

## 1. What it does

1. You align the overlay to a real board by pinching two opposite corners.
2. The overlay shows pads, outlines and polarity arrows in additive-display colors.
3. You press **Next** / **Back** to move through pads in soldering order (small parts first). A bilingual (EN/ZH) tip card is shown for the current part.
4. Progress is saved per board.

Any board can be used. The Parser reads the board outline from the `Edge.Cuts` layer, so board size and component count are not hard-coded.

## 2. Requirements

- Git
- Python 3.10+ (Parser and Parser tests)
- Node.js 18+ and npm (TypeScript type check and Jest tests)
- KiCad (to produce your `.kicad_pcb`)
- Lens Studio (the version that opens `demo.esproj`) and a Snap Spectacles device paired with your own Snap account

## 3. Quick start (full flow)

### 3.1 Clone and install

```powershell
git clone https://github.com/jmvbj/soldersight.git
cd soldersight
pip install -r requirements.txt   # pytest, hypothesis, Pillow
npm install                       # jest, ts-jest, fast-check, typescript
```

The repository is private. Clone it with an account that has access.

### 3.2 Prepare your `.kicad_pcb` in KiCad

1. Open your board in KiCad's PCB Editor and save it as a `.kicad_pcb` file.
2. The file **must contain graphics on the `Edge.Cuts` layer** (lines, rectangle, circle, polygon or arcs). The Parser takes the bounding box of all `Edge.Cuts` items as the board outline. Without it the Parser exits with an error.
3. Decide which side you want to solder: `F.Cu` (front) or `B.Cu` (back, the default). Only footprints on that side are exported. For `B.Cu` the layout is mirrored horizontally so that it matches looking at the back of the board.
4. Keep the file **outside the repository** (or rely on `.gitignore`, which excludes `*.kicad_pcb`). See [Privacy](#8-privacy).

### 3.3 Run the Parser to generate `board.json` and `board_data.ts`

Option A, one-step script (task 20.2):

```powershell
# Windows PowerShell
.\scripts\setup.ps1 D:\boards\my.kicad_pcb -Side B.Cu
```

```bash
# macOS / Linux
./scripts/setup.sh /path/to/my.kicad_pcb --side B.Cu
```

The script calls the Parser, writes through a temporary directory and replaces `board.json` and `board_data.ts` only on success. If the PCB path does not exist or the Parser fails, it prints an error, exits non-zero and leaves the existing files untouched. If `Assets/SolderSight/config/remote_config.local.ts` does not exist, the script copies it from `remote_config.example.ts`.

Option B, call the Parser directly:

```powershell
python tools/parse_pcb.py D:\boards\my.kicad_pcb `
  -o Assets/SolderSight/data/board.json `
  --side B.Cu `
  --ts-out Assets/SolderSight/data/board_data.ts
```

Parser arguments (from `tools/parse_pcb.py`):

| Argument | Meaning | Default |
|---|---|---|
| `pcb` (positional) | Path to the `.kicad_pcb` file | required |
| `-o`, `--output` | Output `board.json` path | `Assets/SolderSight/data/board.json` |
| `--side F.Cu\|B.Cu` | Board side to export | `B.Cu` |
| `--ts-out` | Also write the same content as a TypeScript module (`board_data.ts`, the fallback when loading `board.json` fails) | not written |

Exit codes: `0` success, `1` file missing / parse failure / no `Edge.Cuts`, `2` invalid `--side`. On success the Parser prints the board width and height, side, component count, `board_id` and the count per component type. Check these numbers against your board. It also prints warnings for an unusual board size (outside 1 to 500 mm), unclassified parts and out-of-range pads.

> Note: `board_data.ts` is regenerated every time you run the Parser with `--ts-out` (or the setup script). Do not edit it by hand.

### 3.4 Open the project in Lens Studio

1. Open `demo.esproj` (repository root) in Lens Studio.
2. Open `Assets/Scene.scene`. The SolderSight code is under `Assets/SolderSight/` (`logic/` is pure logic without Lens Studio APIs, `views/` is the scene scripts, `data/` holds `board.json`, `board_data.ts`, `sample_boards.ts`, `tips.json`).
3. Run the Lens in the Preview panel.

### 3.5 Choose the active board

The Lens starts on the built-in sample board `esp-50`. The active board is chosen by one constant in `Assets/SolderSight/views/ActiveBoard.ts`:

```ts
const ACTIVE_BOARD_ID = 'esp-50';
```

`getActiveBoard()` looks this id up in `SAMPLE_BOARDS` (`Assets/SolderSight/data/sample_boards.ts`):

| id | Board | Source |
|---|---|---|
| `esp-50` | 50 x 50 mm, ESP board, uses the generated `board_data.ts` | your Parser output |
| `demo-small` | 40 x 30 mm, 8 components, non-square, synthetic | `tools/fixtures/demo_small.kicad_pcb` |

- To use **your own board** after running the Parser, keep `ACTIVE_BOARD_ID = 'esp-50'`. `esp-50` reads `board_data.ts`, which the Parser just regenerated.
- To check a non-square board, temporarily set `ACTIVE_BOARD_ID = 'demo-small'`, then change it back to `'esp-50'` before committing. If the id is not found, the code logs a warning and falls back to `board_data.ts`.

### 3.6 Push to your own SPECS

1. Pair your Spectacles with Lens Studio using your own Snap account (follow the official Spectacles documentation for pairing and developer mode).
2. In Lens Studio, use **Send to Spectacles** (push lens) for the connected device.
3. Allow the permissions the Lens asks for (surface detection / WorldQuery, spatial anchors, hand tracking; network access only if you configure cloud loading).

Publishing the Lens to the Lens Explorer is out of scope here; see `devpost/publish-checklist.md`.

## 4. Using the Lens

### 4.1 Two-corner alignment

1. When data is loaded the Lens shows **"Pinch corner 1 (top-left)"**. Pinch the top-left corner of the real board, as seen in the exported view (for `B.Cu` this is the view of the back side).
2. A bright marker appears at the hit point and the hint changes to **"Pinch the opposite corner"**. Pinch the diagonal (bottom-right) corner.
3. If the distance between the two corners matches the board diagonal within about 10 percent (ratio 0.90 to 1.10), the overlay is placed and a scan line plays as feedback. The overlay is drawn at real size (1 mm = 0.1 cm in the scene), it is never scaled.
4. If the check fails (too small, too large, points too close, not on the same plane), the Lens shows the reason and the ratio, clears both markers and waits for corner 1 again.
5. **Re-align** (button beside the board) clears the pose and goes back to corner 1.
6. After a successful alignment the pose is saved (spatial anchor on device, persistent storage in preview) and restored at the next start for the same `board_id`. If restoring does not succeed within 5 seconds, you align again.

Until alignment is finished no pad or component hint is shown.

### 4.2 Next / Back

- **Next**: marks the current pad as done and moves to the next unfinished pad (small parts first, then diodes, ICs, transistors, connectors, test points, electrolytic and through-hole parts, others last).
- **Back**: undoes the last completed pad. Nothing happens if there is nothing to undo.
- When all pads are done, Next is greyed out and a completion message "All N soldered" is shown.
- **Beginner mode**: only the current pad can be targeted. **Expert mode**: pinching any unfinished pad makes it the current target. Switching modes keeps completed pads and the undo history.
- Next, Back, Re-align and Clear progress sit outside the board edge, with pinch areas of at least 3 x 2 cm.
- Progress is saved per `board_id`. Clearing progress only affects the current board.
- Settings: language (English / Chinese tips), dominant hand, "Show reference" (reference designators on/off), board selection.

## 5. Preview vs. device

| Aspect | Lens Studio preview | Spectacles device |
|---|---|---|
| Surface | Virtual table (collider) | Real surfaces through WorldQuery |
| Corner points | Mouse ray hits the virtual table | Hand pinch ray hits a real surface; "No surface found, move closer" if nothing is hit |
| Soldering iron | Virtual iron; dwelling on a pad completes it (same transition as Next) | Not tracked. You confirm pads with Next |
| Tip card | Attached to the virtual iron handle | Follows the wrist of the chosen hand; docks at the board edge 0.5 s after the hand is lost |
| Alignment storage | Persistent storage | Spatial anchor (AnchorModule) |
| Input selection | `deviceInfoSystem.isEditor()` is true | Otherwise. The `inputModeOverride` input can force `preview` or `device` |

All of this runs through one input abstraction, so the same logic code is used in both environments.

## 6. Verification status

Run the tests yourself:

```powershell
python -m pytest tools/tests     # Parser tests (pytest + hypothesis)
npm test                         # Jest + fast-check, pure logic in Assets/SolderSight/logic
npm run typecheck                # tsc --noEmit
```

LEAF scene results in the Lens Studio preview are recorded in `Assets/SolderSight/tests/leaf/RESULTS.md` (run date 2026-12-06, 11 scenes: 10 passed, 1 known limitation, 0 unexpected failures).

| Area | Status |
|---|---|
| Parser outline, side, coordinates, classification, `board_id` | logic proven |
| Alignment geometry, step order, Next/Back, progress store, tip resolution | logic proven |
| Preview flow: alignment, Next/Back, persistence path, mode toggle, tip card follows iron, completion | logic proven (LEAF scenes pass in preview) |
| Real corner pinch through WorldQuery on a real board | feel unproven |
| Spatial-anchor restore after restarting on device | feel unproven |
| Wrist-card position and comfort | feel unproven |
| Additive-display look and readability at about 0.42 m | feel unproven |
| Whether the overlay lands on the real pads (visual check) | feel unproven |
| Hand-tracking feel of Next / Back / language / mode controls | feel unproven |

## 7. Known limitations

- **Not done: camera-based PCB recognition.** You align by two pinches.
- **Not done: real soldering-iron tracking.** On device you press Next. The virtual iron exists only in the preview.
- **Not done: voice commands.**
- **LEAF scene `solder-ik-reach` fails (known limitation).** In the preview the IK hand cannot reach the language row and the mode switch (4 `convergence_timeout` errors); the two controls start outside the camera's field of view. Next and Back are reachable. This is a limit of the preview's IK test hand. Real hand tracking has no IK convergence, so it does not transfer directly, but how comfortably the language and mode controls can be pinched on a device is unverified (feel unproven). Details: `Assets/SolderSight/tests/leaf/RESULTS.md`.
- The mouse-based two-corner path in the preview and the numeric alignment of the overlay onto real pads have no automated assertion (checked by eye).
- The preview has no board texture for `demo-small` and cloud boards; it shows a neutral grey board instead.

## 8. Privacy

- Your source PCB is **not stored in this repository**. `.gitignore` excludes `*.kicad_pcb` and `*.kicad_pcb-bak`. Do not force-add them.
- The Parser outputs **no net names**. The output contains only reference designators, values, footprint names, types, pad ids, normalized pad coordinates and pad sizes.
- The upload tool (section 9) does not upload the `.kicad_pcb` file either, only the generated board data.
- Secrets: never commit tokens or keys. `Assets/SolderSight/config/remote_config.local.ts` is git-ignored; only `remote_config.example.ts` (empty values) is tracked.

## 9. Cloud loading and Upload Tool

**Goal:** load a board in the running Lens by typing a 6-character short code, without rebuilding the Lens.

- Short code alphabet: `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, length 6. An invalid code shows "Invalid code" and sends no request.
- Two data sources: Snap Cloud (Supabase REST with the anonymous key) or an HTTPS URL template containing `{code}`.
- The response is validated with the same rules as the local data (max 2 MB, 500 components, 4000 pads, 8 s timeout). On any failure the Lens keeps the current board and shows "Could not load board, using current board".
- On success the overlay is rebuilt, alignment is reset and progress for the new `board_id` is restored.
- If no remote config exists, the cloud entry is hidden and only the built-in sample boards are used.
- Offline demo: in the preview, when the network is unavailable, a mock source answers the code `DEMK23` with the `demo-small` board and the UI shows "Demo source".

**Configuration** (not in the repository):

1. Copy `Assets/SolderSight/config/remote_config.example.ts` to `Assets/SolderSight/config/remote_config.local.ts` (the setup script does this when the file is missing).
2. Fill in your own values (provider, base URL, anonymous key or URL template). Do not commit this file; it is git-ignored.
3. How it is loaded: the Lens first tries `require` on `remote_config.local.ts`; if that fails (file missing or fields incomplete) it falls back to `remote_config.example.ts` (all values empty, meaning "not configured"). If `remote_config.local.ts` does not exist, the Lens Studio build log shows one line "Failed to resolve dependency ... remote_config.local.ts". This is expected and harmless.

**Upload Tool** (`tools/web/uploader/`, done): a static web page that runs without a server. Files in this folder:

- `index.html`: the page.
- `uploader.js`: page logic (connection settings, upload, short code).
- `parser.js`: browser-side `.kicad_pcb` parser (same output as the Python Parser; the source file is not uploaded).
- `schema.sql`: Supabase table and row-level security policies.
- `selfcheck.js`: self-check of `uploader.js` with a mock fetch, no network. Run `node tools/web/uploader/selfcheck.js [extra .kicad_pcb paths]`.
- `node_check.js`: Node command-line wrapper of `parser.js`, used for consistency comparison with the Python Parser. Reads a `.kicad_pcb` from stdin and prints Board_Data JSON, e.g. `node tools/web/uploader/node_check.js B.Cu < board.kicad_pcb`.

1. Create a Supabase project and run `tools/web/uploader/schema.sql` (table `boards`, row-level security allows only anonymous `select` and `insert`, no `update` or `delete`).
2. Open `tools/web/uploader/index.html` in a browser and enter your Supabase URL and anonymous key in the page. They are kept in page memory (optionally in browser `localStorage`) and are not written to source files. Use only the anonymous key, never a service key.
3. Choose a `.kicad_pcb` and a side (the browser-side parser matches the Python Parser), or choose an existing `board.json`.
4. Click Upload. The page shows a short code. Type it in the Lens.

Anyone who knows a short code can read that board's data (design assumption: 32^6, about 10^9 possible codes, and the data has no net names).

## 10. Repository layout

```
Assets/SolderSight/logic/    pure logic (no Lens Studio API), tested with Jest
Assets/SolderSight/views/    Lens Studio scripts (ActiveBoard.ts, MainController.ts, ...)
Assets/SolderSight/data/     board.json, board_data.ts, sample_boards.ts, tips.json
Assets/SolderSight/config/   remote_config.example.ts (local config is git-ignored)
Assets/SolderSight/tests/leaf/  LEAF scene tests and RESULTS.md
tools/parse_pcb.py           Parser
tools/fixtures/              synthetic demo board
tools/tests/                 Parser tests
tools/web/uploader/          Upload Tool
scripts/                     setup.ps1, setup.sh
tests/                       Jest tests
devpost/                     submission documents
```
