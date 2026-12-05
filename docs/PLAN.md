# Hex Diorama Creator — web rewrite plan

The spec is `../DESIGN.md` (repository root), written from the Python desktop app (1.x), which was removed
in 2.0.0. This file records the **decisions the web version makes** where
DESIGN.md leaves a choice open (§13 proposals, §14 open decisions), the stack, and the module layout every
part is built against. When this file and DESIGN.md disagree, this file wins; otherwise DESIGN.md is the spec.

## Stack

- **No back-end.** The app is a static site: all state lives in the browser, files are opened with
  `<input type="file">` and saved through a Blob download link. It is served by any static server
  (`scripts/serve.sh` on the LAN, GitHub Pages for releases). No secure-context API is used, so plain
  `http://` on a LAN address works (same rule as the sibling project casting-form-generator).
- **Front-end:** Vite 8 + TypeScript (strict) + Preact + `@preact/signals`, three.js for the viewport,
  `three-mesh-bvh` for picking, `manifold-3d` (WASM) in a module Web Worker for the export union, `fflate`
  for 3MF zip read/write.
- **Tests:** Vitest (node environment) for everything under `src/core` and `src/app` logic; Playwright
  (Chromium with SwiftShader, Firefox when available) for the browser.
- GUI look and CI are modelled on the sibling project casting-form-generator (dark theme with light toggle, header with
  name + version + undo/redo + theme, collapsible right-hand sidebar of uppercase-titled sections, status
  strip under the viewport, view tools over the viewport; `scripts/ci.sh`, `scripts/install.sh`,
  `scripts/serve.sh`, `scripts/build-pages.sh`, GitHub Pages workflow with release + beta sites).

## Layout of the repository

```
src/core/            pure TypeScript, no DOM, no three.js (typechecked by tsconfig.core.json)
  model/             params.ts palette.ts project.ts events.ts cells.ts errors.ts
  geometry/          hexmath.ts solids.ts displayMesh.ts exportMesh.ts meshCheck.ts
  io/                projectFile.ts (load/save/v1 migration) stl.ts threemfRead.ts threemfWrite.ts zip.ts
  editing/           history.ts commands.ts selection.ts importMerge.ts
src/workers/         export.worker.ts (manifold union + check + STL bytes), protocol.ts
src/app/             store.ts (signals, session), strokes.ts, files.ts, download.ts, storage.ts
                     (autosave, recent projects, layout), buildInfo.ts, version.ts, testHooks.ts
src/view/            scene.ts (three.js renderer, camera, lights, background), picking.ts (BVH),
                     overlays.ts (hover/selection), controls.ts (camera mouse scheme), presets.ts
src/ui/              main.tsx App.tsx Header.tsx Sidebar/*.tsx StatusStrip.tsx ViewTools.tsx
                     dialogs/*.tsx style.css icons.tsx
test/unit/           *.test.ts (Vitest)   test/fixtures/  golden files generated from the Python app
e2e/                 *.spec.ts (Playwright)
```

Dependencies point downward only: `ui → app → (view, core)`, `view → core`, `workers → core`.
`src/core` imports nothing from `app`, `view`, `ui`, the DOM, or three.js.

## Decisions (resolving DESIGN.md §13 and §14)

| # | Topic | Decision |
|---|---|---|
| D1 | Defaults | plate 2.0 mm, grid 8×8, all §4.2 defaults kept |
| D2 | 3MF encoding | PrusaSlicer volumes + extruder config (§11.2) |
| D3 | Mouse | §7.3 scheme. Secondary action = right button **or Alt+left** (trackpads/macOS). Orbit = Shift+left, pan = Ctrl/Cmd+left or middle, spin = Ctrl+Shift+left, wheel = **zoom to cursor**. Context menu, middle-click autoscroll, page scroll and Ctrl+wheel page zoom are suppressed over the viewport. A press in the viewport takes the keyboard focus (a sidebar field commits first). A tool drag that leaves the canvas picks nothing out there, and a Select box is clipped to the canvas. |
| D4 | Groove color toggle + spill depth | UI controls in Project Settings; undoable commands `SetGrooveColorEnabled`, `SetGrooveColorDepth` (consecutive depth changes merge, like ChangeParameter) |
| D5 | Project rename | undoable `RenameProject` command; new event kind `METADATA` (no payload) consumed by title/header |
| D6 | Paint Selection | honours the "Paint walls" toggle |
| D7 | Export template across sessions | session-only (bytes held in memory). Export warns when the palette holds imported colors but no template is loaded |
| D8 | Generic stroke API | not ported; strokes are undo macros driven by `src/app/strokes.ts` |
| D9 | Import layering | `threemfRead.ts` is pure (bytes → `ImportedColor[]`); the merge is `editing/importMerge.ts` (builds commands) |
| D10 | Default tool | Raise/Lower; switch to Paint **only** when the user clicks a palette row (not when the list rebuilds) |
| D11 | Parameter change | display buffers rebuilt in place; camera and hover highlight kept |
| D12 | Press that misses the model | stroke still starts (code behaviour kept) |
| D13 | Dirty state | undo-stack position only (`history.isClean()`); the project has no dirty flag. A save while a Raise/Paint stroke is held closes the stroke first, so the clean position is the state saved |
| D14 | Import duplicates | "already in palette" evaluated **after** removing unused colors; an existing entry with the RGB of an imported color is marked imported and pinned to that slot |
| D15 | No-op edits | a command or stroke that changes nothing is not pushed (no undo step, project stays clean). Applies to import too |
| D16 | v1 unparseable colors | reported as a warning with a count; v1 file without `groove_color` gets (70,70,70) |
| D17 | Loader validation | skip palette entries with `id < 1` or duplicate id (warning); refuse non-integer/malformed `levels`, levels that are not safe integers, non-integer or non-number `cols`/`rows`; repair malformed / non-integer / ragged references to the slot default (warning); require finite parameters; non-boolean `groove_color_enabled` → true with warning; non-string `name` → "Untitled" with warning; non-numeric `groove_color_depth_mm` → 0.5 with warning; imported entry without `import_index` → loaded as builtin (warning) |
| D18 | 3MF color volumes | open shells taken from the display mesh as in the Python app (the user confirmed those print), **zero-area triangles dropped** on export |
| D19 | Camera presets | preset = direction + up vector, then fit-to-view (whole bounding sphere visible) |
| D20 | Hover readout | refreshed whenever the hovered hex's level changes |
| D21 | Import, no colors | change nothing, report "No colors found in <file>"; template not set |
| D22 | Import read failure | every failure (not a zip, bad XML, …) reported to the user |
| D23 | Import slots | slot = position in the slicer's original list, holes kept |
| D24 | Import from a second file | every surviving imported color loses its pin unless its RGB occurs in the new file (then re-pinned to the new slot); unpinned → becomes `builtin` |
| D25 | Undo of import / template | template is used only while the palette holds ≥ 1 imported color. Switching the template is part of the import's undo step: undoing an import brings back the template in effect before it (so pins restored per D24 export onto their own file's extruders) |
| D26 | Template export mapping | export summary lists color → extruder and warns when several colors share an extruder |
| D27 | Template contents | template mode only for sources in PrusaSlicer layout (has `Metadata/Slic3r_PE.config`); copy every entry except `3D/3dmodel.model`, `Metadata/Slic3r_PE_model.config` and thumbnails (`Metadata/thumbnail*.png`) and replace the two; the relationships (`*.rels`) and content-type overrides that name a dropped thumbnail are removed with it; other sources → standalone |
| D28 | Export summary | reports the mode the exporter actually used |
| D29 | Target browsers | current desktop Chromium and Firefox. No File System Access API. |
| D30 | Losing work | autosave to `localStorage` (debounced, ~1 s after each change, compact JSON). On launch an autosave is restored silently (status says "Restored from autosave", next to the hover readout, never in its place); otherwise the default 8×8 project opens and the New Project dialog is offered. `beforeunload` asks while the project is dirty. An autosave that does not fit first takes the room of Recent snapshots (oldest first); if it still fails, the old autosave is removed, so an older project is never restored as current. Where storage is blocked there is no autosave, and an info message says so on launch. |
| D31 | Recent files | "Recent projects": up to 8 snapshots of opened/saved projects in browser storage (name, date, JSON), most recent first, de-duplicated by file name; reopening loads the snapshot. Where storage is blocked the list lives in page memory for the session |
| D32 | Very tall models | no level cap; CPU geometry in Float64; levels must be safe integers; "Set level" dialog accepts 0–9999 |
| D33 | Keyboard | Ctrl/Cmd+O open, Ctrl/Cmd+S save, Ctrl/Cmd+Shift+S save as, Ctrl/Cmd+Z undo, Ctrl/Cmd+Y and Ctrl/Cmd+Shift+Z redo, Esc clear selection, 1/2/3 = Raise/Lower, Paint, Select (leaving Select during a held Select click or box drops that gesture); W toggles paint walls. New project has no shortcut (browser owns Ctrl+N). Ctrl+Z inside a text field is the field's own undo. |
| D34 | Stroke parameters | tool, paint target and active color are fixed at press for the whole stroke |
| D35 | Undo during a stroke | ignored (macro open) |
| D36 | Picking | `three-mesh-bvh` on the display geometry, refitted after level edits; triangle index → hex = `floor(tri / 58)` |
| D37 | Union | `manifold-3d` in a module worker; result checked by edge-pair test (every edge twice, opposite directions) **and** Manifold status; failure diagnostics shown; STL never written when the check fails |
| D38 | Files | open `.hexdio` (JSON) and `.3mf` via file input / drag-and-drop on the window (a drop is ignored while a modal dialog is open, as the shortcuts are); save as download `<name>.hexdio`; exports `<name>.stl`, `<name>.3mf` |

## Core contracts (names every part uses)

```ts
// model/cells.ts
type Cell = readonly [col: number, row: number];
hexId(col,row,rows) = col*rows + row;  cellOf(id, rows) -> [floor(id/rows), id % rows]

// model/params.ts
interface Parameters { hex_width_mm; hex_height_mm; plate_min_thickness_mm; groove_width_mm; groove_depth_mm }
type ParamName = keyof Parameters;  DEFAULT_PARAMETERS;  validateParameters(p): string | null;
withChange(p, name, value): Parameters  // throws ValidationError

// model/palette.ts
const DEFAULT_REF = 0, INHERIT_REF = -1;  type RGB = readonly [number, number, number];
interface PaletteColor { id; rgb; name; source: 'builtin'|'imported'; importIndex?: number }
class Palette { colors (ordered, readonly view); nextId; add(); insert(color,pos); remove(id) -> {color, position};
  setRgb; rename; move(id,pos); byId; indexOf; contains; rgbOf(ref); defaultColor(); hasRgb(rgb); clone() }
STARTING_PALETTE (§4.4)

// model/events.ts
type ChangeEvent = {kind:'LEVELS', cells: Cell[]} | {kind:'COLORS', cells: Cell[]} /* empty = all */
                 | {kind:'PARAMETERS', name: string} | {kind:'METADATA'}

// model/project.ts
class Project { name; cols; rows; params; palette; levels: Int32Array? (Float64Array of safe ints, index hexId);
  faceRef/wallRef: Int32Array (hexId order); grooveRef; grooveColorEnabled; grooveColorDepthMm;
  subscribe(cb) -> unsubscribe; setLevel(cells,v); adjustLevel(cells,d); setFaceRef; setWallRef; addColor;
  removeColor(id) -> {color, position, faceCells, wallCells, grooveWasRef}; restoreColor; setColorRgb;
  renameColor; moveColor; setGrooveRef; setGrooveColorEnabled; setGrooveColorDepth; setParameter; setName;
  faceRgb(hexId); wallRgb(hexId); grooveRgb(hexId); maxLevel(); maxHeightMm() }
```

Exact signatures are whatever `src/core/model` exports; later parts read that code rather than this sketch.
