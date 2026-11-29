# Hex Diorama Creator — Design & Requirements Specification

**Purpose of this document.** A technology-neutral record of every requirement, design
decision, algorithm, and file format in the current Python desktop app (`hexdio` v1.1.0),
written so the app can be rebuilt as a web page (JavaScript/TypeScript or similar) without
re-reading the Python source.

**Sources.** `goal.md` (original brief), `ARCHITECTURE.md`, `CHANGELOG.md`,
`implementation/plan/phase-9/*`, and the code under `src/hexdio/`. Where those disagree,
**the code is treated as the truth** and the disagreement is listed in
[§13 Discrepancies](#13-discrepancies-between-docs-and-code).

Markers used below: **[REQ]** = user requirement, **[DEC]** = design decision (with its
reason), **[IMPL]** = how the current code does it (may change freely in a rewrite).

---

## 1. Product summary

A single-user, offline tool for designing a **hex-based, BattleTech-inspired terrain
diorama** — a display model, not game scale — by raising and lowering hexes, previewing
the result in 3D, optionally painting it, and exporting a **printable mesh** for slicers
such as PrusaSlicer.

- No server, no accounts, no database. All state is in memory and saved to a local file.
- Output: watertight single-color **STL**, and multi-color **3MF** (PrusaSlicer layout).
- Reference photo of the intended printed result: `reference/printed_hex_plate.jpg`.

---

## 2. Requirements

### 2.1 Original brief (`goal.md`)

| # | Requirement |
|---|---|
| R1 | GUI application (originally: runs on Windows). |
| R2 | Create or load a project; load / save a project. |
| R3 | Project has: name; size x,y in hexes; hex width in mm (distance between parallel walls); hex height in mm; plate minimum thickness in mm. |
| R4 | New terrain is a flat plate of x×y hexes, thickness = plate minimum thickness; all hexes at level 0. |
| R5 | Level can never go below 0. |
| R6 | Left-click adds 1 to a hex's level; right-click removes 1. |
| R7 | A hex sticks out of the plate by `level × hex height`. |
| R8 | Export an STL whose dimensions are easy for 3D-printing programs (PrusaSlicer) to parse. |
| R9 | 3D visualisation with zoom, rotate, etc.; exploring should be easy, "similar to PrusaSlicer". |

### 2.2 Requirements added during design and review

| # | Requirement | Origin |
|---|---|---|
| R10 | **Grid size is immutable after creation.** Every other parameter is editable at any time. | review 2026-06-03 |
| R11 | Hexes are **flat-top**, in an **offset-column** layout (matches BattleTech maps and the reference print). | review 2026-06-03 |
| R12 | The model is **one fused solid block**; hex outlines are a **shallow flat-bottom groove** around every hex top — not separate prisms on a plate. Grooves appear on all hex tops, including the outer border and raised hexes. | user clarification 2026-06-04 |
| R13 | Groove width and depth are user-editable project settings. | review |
| R14 | Footprint is the **jagged hex-tessellation border** (union of the outer hexes), not a rectangle. | review |
| R15 | **No maximum level.** Show total model height as information instead of capping. | review |
| R16 | Grid up to **50 × 50** must stay usable (interactive editing must not lag). | review |
| R17 | Drag to edit many hexes; a whole drag is **one undo step**. | review |
| R18 | Multi-select and box-select, with group operations (raise, lower, set level to N, paint). | review |
| R19 | Full **undo/redo** covering levels, colors, palette edits, and parameters. | review |
| R20 | Per-hex color for readability; separate face / wall / groove coloring. | review 2026-06-04 |
| R21 | Colors come from an **editable, ordered, named palette** that hexes reference (not raw RGB). | user 2026-06-13 |
| R22 | **Colored 3MF export** where each color maps to a slicer extruder/filament. | user 2026-06-13 |
| R23 | **Import colors from a 3MF** (slicer filament/extruder colors), and round-trip them back to the same extruder slots on export. | user 2026-06-13 |
| R24 | Old project files keep opening (auto-migration). | user 2026-06-13 |
| R25 | Unsaved-changes guard on New / Open / close; recent-files list; window layout remembered. | shell design |
| R26 | Show a "BattleTech scale" hint next to hex width (full scale = 32 mm flat-to-flat; 8 mm = 25%). | shell design |

### 2.3 Non-functional

- **Printability first:** an STL is never written unless the mesh is watertight and
  winding-consistent. A failure is shown to the user with diagnostics.
- **Units:** millimetres everywhere. **Z is up.** Exported models rest on the build plate
  (`min Z = 0`).
- **Responsiveness:** edits apply on mouse-down and feel immediate at 50×50 (2,500 hexes,
  145,000 display triangles).
- **Robust loading:** a damaged project file is repaired where possible (with a list of
  warnings shown to the user) rather than refused.
- **Testability:** the model, geometry, file I/O, and editing logic run with no GUI and no
  GPU.

---

## 3. Architecture

### 3.1 Layers

```
Presentation   GUI shell (menus, panels, dialogs, status bar)   3D viewport (render + picking)
     │                         │                                        │
Application    Session (current project, active tool/color)   Editing engine (undo stack, selection, strokes)
     │
Domain         Project model (grid, parameters, palette, levels, color refs)   Geometry builder (model → meshes)
     │
I/O            Project file (JSON)   STL exporter   3MF exporter   3MF color importer
```

**[DEC] Dependencies point downward only.** The domain layer imports no GUI or rendering
code. *Why:* geometry and model logic stay unit-testable and reusable (CLI/batch export).

**[DEC] The model is the single source of truth.** Meshes, the picking lookup, and undo
history are derived and never saved. *Why:* makes undo, incremental rebuild, and
save/load trivial to reason about.

**[DEC] The model announces changes through plain callbacks, not a UI framework's event
system.** An event carries a kind and the affected cells:

| Event kind | Carries | Consumers do |
|---|---|---|
| `LEVELS` | list of `(col,row)` | move those hexes' top vertices; update max-height readout |
| `COLORS` | list of `(col,row)`, or empty = "everything" | recolor faces; refresh palette panel |
| `PARAMETERS` | parameter name | rebuild the whole display mesh; refresh settings fields |

Every mutator emits exactly one event.

*[IMPL] Each mutator also sets a `dirty` flag on the project, which only save/load clear.
The UI ignores that flag and uses the undo-stack state instead (§6.1); the two disagree
after an edit followed by its undo. A rewrite should keep only the undo-stack definition.*

### 3.2 Data flow

User input → editing engine pushes an undoable command → command calls a model mutator →
model emits a change event → viewport patches the display mesh and redraws; panels and
status bar refresh. **Save** serialises the model. **Export** builds a separate export
mesh from the model on demand.

---

## 4. Domain model

### 4.1 Grid

- `cols`, `rows`: integers, each **1…50** inclusive. Fixed for the life of the project;
  there is no resize operation.
- Cell identity is `(col, row)`. Flat index: **`hex_id = col × rows + row`** (and back:
  `col = floor(hex_id / rows)`, `row = hex_id mod rows`). All per-hex arrays and all mesh
  blocks use this order.
- Per-hex arrays are dense and indexed `[col][row]`.

### 4.2 Parameters (all mm, all editable after creation)

| Field | Default | Meaning |
|---|---|---|
| `hex_width_mm` | 8.0 | flat-to-flat width of a hex |
| `hex_height_mm` | 5.5 | rise per level |
| `plate_min_thickness_mm` | 2.0 | solid thickness under a level-0 hex |
| `groove_width_mm` | 0.5 | width of the channel between two equal-level hexes |
| `groove_depth_mm` | 0.4 | how far the channel cuts below the hex's own top |

Validation (reject the change and keep the old values):

1. every value `> 0`;
2. `groove_width_mm < hex_width_mm`;
3. `groove_depth_mm < plate_min_thickness_mm` (so the plate stays solid).

The parameter set is immutable; changing one field builds and validates a whole new set.

### 4.3 Per-hex and global state

| Field | Shape | Values | Default |
|---|---|---|---|
| `levels` | cols×rows | integer ≥ 0, no upper bound | 0 |
| `face_ref` | cols×rows | `DEFAULT` or palette id | `DEFAULT` |
| `wall_ref` | cols×rows | `INHERIT`, `DEFAULT`, or palette id | `INHERIT` |
| `groove_ref` | one value | `DEFAULT` or palette id | id of the palette's 2nd color (Dark Grey); `DEFAULT` if the palette has only one |
| `groove_color_enabled` | bool | off → each hex's groove uses its face color | true |
| `groove_color_depth_mm` | number ≥ 0 | how far the groove color spills down the outer wall | 0.5 |
| `name` | string | | "Untitled" |
| `file_path`, `dirty` | | not saved in the file; `dirty` is not what the UI shows (see §3.1, §6.1) | none / false |

Level mutators: `set_level(cells, value)` and `adjust_level(cells, delta)`; both clamp at
0. Out-of-range cells are an error (never silently wrap).

### 4.4 Palette

An **ordered list** of colors; never empty.

```
PaletteColor { id, rgb (0–255 each), name, source: "builtin" | "imported", import_index? }
```

- **[DEC] `id` is stable and separate from position.** Ids increase monotonically and are
  never reused. *Why:* hex references survive reordering and editing.
- **[DEC] Position 0 is "the default color".** Reordering changes the default.
- `import_index` (imported colors only) = the extruder slot in the 3MF the color came
  from. It pins that color's slot on export regardless of palette position.

**References** stored on hexes and for the groove are integers:

| Value | Name | Resolves to |
|---|---|---|
| `0` | `DEFAULT` | whatever color is currently at palette position 0 |
| `-1` | `INHERIT` (walls only) | the same hex's resolved face color |
| `≥ 1` | palette id | that entry's rgb |

**[DEC] `DEFAULT` is a sentinel, not the id of the first color.** *Why:* unpainted hexes
follow the default when the palette is reordered, and hexes orphaned by a color removal
have somewhere to go.

Invariant: every stored reference is `DEFAULT`, `INHERIT` (walls), or an id that exists in
the palette.

Color resolution per hex:

```
face   = palette[face_ref]                       (DEFAULT → palette position 0)
wall   = face            if wall_ref == INHERIT  else palette[wall_ref]
groove = face            if !groove_color_enabled else palette[groove_ref]
```

Palette operations:

| Operation | Rule |
|---|---|
| add(rgb, name) | appended at the end with a fresh id |
| remove(id) | refused if it is the last color. Every face/wall/groove reference equal to `id` is rewritten to `DEFAULT` |
| set rgb / rename | in place; all referencing hexes repaint |
| move(id, position) | reorders; position clamped to the list |
| restore(color, position) | re-insert a removed entry with its original id (undo) |

Starting palette (ids 1–10, all builtin):

| Pos | Name | RGB |
|---|---|---|
| 0 | Green *(default)* | 63, 163, 77 |
| 1 | Dark Grey *(default groove)* | 70, 70, 70 |
| 2 | Light Grey | 200, 200, 200 |
| 3 | Light Green | 110, 160, 90 |
| 4 | Earth Brown | 150, 120, 80 |
| 5 | Dark Brown | 90, 70, 50 |
| 6 | Water Blue | 70, 110, 160 |
| 7 | Sand | 200, 180, 110 |
| 8 | Objective Red | 180, 70, 60 |
| 9 | Near White | 210, 210, 210 |

---

## 5. Geometry

All values in mm, Z up. This section is the core of the app and must be ported exactly.

### 5.1 Hex metrics (flat-top)

With `W = hex_width_mm`:

| Quantity | Formula | At W = 8 |
|---|---|---|
| apothem `a` (centre → edge) | `W / 2` | 4.0 |
| circumradius `R` (centre → corner) | `W / √3` | 4.6188 |
| column spacing (x) | `1.5 · R` | 6.9282 |
| row spacing (y) | `W` | 8.0 |

Corners are at angles **0°, 60°, …, 300°**: `corner_i = R · (cos θ_i, sin θ_i)`. So a hex
has points on ±x and flat edges on ±y.

### 5.2 Layout

Odd columns are shifted **+W/2 in y**. The grid is centred on the XY origin.

```
x(col)      = col · colSpacing − offX
y(col,row)  = row · W + (col mod 2) · W/2 − offY

offX = (cols − 1)/2 · colSpacing
offY = (rows − 1)/2 · W + (W/2) · floor(cols/2) / cols
```

(`offY` includes the average odd-column shift so the centroid of all hex centres is
exactly the origin.)

### 5.3 Heights

With `T` = plate thickness, `h` = hex height, `d` = groove depth, `gw` = groove width,
`s` = `groove_color_depth_mm`, and `L` = the hex's level:

```
z_top    = T + L · h          flat top of the hex
z_groove = z_top − d          channel floor, measured from THIS hex's top
z_band   = max(z_groove − s, 0)   bottom of the groove-colored wall band (display only)
z = 0                         underside
```

The flat top is the hexagon **inset by `gw/2` on every edge** — a uniform scale about the
centre: `R_inset = R · (a − gw/2) / a`.

**[DEC] Each hex is a full-width column from z = 0 to its top, with a shallow step cut
around its top edge.** Two equal-level neighbours' steps meet at the shared edge and form
a `gw`-wide, `d`-deep flat-bottom channel. Different-level neighbours form a vertical
cliff. The solid is unbroken below the channel. *Why:* this is what the user asked for
(R12) — one block with engraved outlines — and grooves stay visible even on a completely
flat plate.

### 5.4 Per-hex solid — export layout (25 vertices, 46 triangles)

| Ring | Indices | XY | Z |
|---|---|---|---|
| `T` | 0–5 | inset corners | `z_top` |
| `Gi` | 6–11 | inset corners | `z_groove` |
| `Gf` | 12–17 | full corners | `z_groove` |
| `B` | 18–23 | full corners | 0 |
| `C` | 24 | centre | `z_top` |

Triangles, with `i = 0…5`, `j = (i+1) mod 6` (outward normals; cap +Z, base −Z):

| Group | Count | Triangles |
|---|---|---|
| top cap fan | 6 | `[24, i, j]` |
| inset wall | 12 | `[i, 6+i, 6+j]`, `[i, 6+j, j]` |
| channel floor | 12 | `[6+i, 12+i, 12+j]`, `[6+i, 12+j, 6+j]` |
| outer wall | 12 | `[12+i, 18+i, 18+j]`, `[12+i, 18+j, 12+j]` |
| base fan | 4 | `[18, 18+k+1, 18+k]` for `k = 1…4` |

Each hex solid is closed and watertight on its own.

### 5.5 Per-hex solid — display layout (31 vertices, 58 triangles)

Same as the export layout plus a ring `M` that splits the outer wall so the groove color
can spill down it.

| Ring | Indices | XY | Z |
|---|---|---|---|
| `T` | 0–5 | inset | `z_top` |
| `Gi` | 6–11 | inset | `z_groove` |
| `Gf` | 12–17 | full | `z_groove` |
| `M` | 18–23 | full | `z_band` |
| `B` | 24–29 | full | 0 |
| `C` | 30 | centre | `z_top` |

| Group | Count | Triangles | Color slot |
|---|---|---|---|
| top cap fan | 6 | `[30, i, j]` | **face** |
| inset wall | 12 | `[i, 6+i, 6+j]`, `[i, 6+j, j]` | **face** |
| channel floor | 12 | `[6+i, 12+i, 12+j]`, `[6+i, 12+j, 6+j]` | **groove** |
| wall spill band | 12 | `[12+i, 18+i, 18+j]`, `[12+i, 18+j, 12+j]` | **groove** |
| lower wall | 12 | `[18+i, 24+i, 24+j]`, `[18+i, 24+j, 18+j]` | **wall** |
| base fan | 4 | `[24, 24+k+1, 24+k]` for `k = 1…4` | **wall** |

When `s = 0` the spill band is zero-height (degenerate triangles); that is allowed.

### 5.6 Two meshes, two strategies

**[DEC] Display mesh = all per-hex display solids concatenated, no welding.**
Hex `k` owns vertices `[31k, 31k+31)` and triangles `[58k, 58k+58)`.
*Why:* it is O(hexes), builds in milliseconds at 50×50, has a fixed topology (so edits
only move vertices), and maps every triangle to its hex by integer division — which makes
picking trivial. It is not watertight, but looks right because the coincident walls
between hexes are hidden inside the block.

**[DEC] Export mesh = boolean union of all per-hex export solids** into one watertight
manifold, then translated so `min Z = 0`, then verified watertight + winding-consistent.
*Why:* simply welding the shared walls leaves non-manifold T-junctions where three hexes
of different levels meet; a real union is the only reliable route. It takes seconds at
50×50 (2.5 s measured with random levels 0–4; the time depends on the machine and on how
varied the terrain is), acceptable for a one-off export. A single-hex project skips the
union.
*[IMPL] `manifold3d` via `trimesh`.*

### 5.7 Incremental display updates

| Event | Update |
|---|---|
| `LEVELS` | for each changed hex: set Z of `T` and `C` to `z_top`, `Gi` and `Gf` to `z_groove`, `M` to `z_band`. `B` stays at 0. No topology or color change. |
| `COLORS` | reposition every hex's `M` ring (covers a spill-depth change), then recompute all per-triangle colors. |
| `PARAMETERS` | full rebuild (vertex and triangle counts are unchanged, so buffers can be reused). |

Requirement: an incrementally patched mesh must be identical to a full rebuild of the same
state.

*[IMPL] On `PARAMETERS` the current viewport does more than refresh buffers: it discards
and recreates the whole scene object, which also refits the camera and drops the hover
highlight. So every step of a settings field resets the zoom (§13).*

### 5.8 Camera presets

Given the mesh bounding box: centre `c`, `r` = half the box diagonal, `D = 2.5 · r`.

| Preset | Camera position | Up |
|---|---|---|
| Top | `c + (0, 0, D)` | +Y |
| Front | `c + (0, −D, 0)` | +Z |
| Iso | `c + (D/√3)·(1, −1, 1)` | +Z |

All look at `c`. "Zoom to fit" reframes the model without changing direction.

---

## 6. Editing

### 6.1 Undo model

**[DEC] Every change to the project is a command on one undo stack.** A command captures
the exact prior values of what it touches and restores them on undo. *Why exact values
instead of inverse deltas:* lowering a level-0 hex is clamped, so "+1" would not undo
"−1"; likewise a color removal rewrites references.

| Command | Does | Undo restores |
|---|---|---|
| AdjustLevels(cells, delta) | add delta, clamp at 0 | prior level of each cell |
| SetLevels(cells, value) | set to value (≥ 0) | prior level of each cell |
| PaintFaceRef(cells, ref) | set face reference | prior face ref of each cell |
| PaintWallRef(cells, ref) | set wall reference (`INHERIT` = clear) | prior wall ref of each cell |
| AddColor(rgb, name, source, import_index) | append palette color | removes it; redo re-inserts with the **same id** and position |
| RemoveColor(id) | remove; referencing hexes → `DEFAULT` | re-inserts at the old position and restores every face/wall/groove reference that pointed at it |
| SetColorRgb(id, rgb) | recolor | prior rgb |
| RenameColor(id, name) | rename | prior name |
| MoveColor(id, position) | reorder | prior position |
| SetGrooveRef(ref) | set global groove color | prior ref |
| ChangeParameter(name, value) | change one parameter | prior value |

Rules:

- Duplicate cells in one command are collapsed (each hex captured once).
- `ChangeParameter` validates when it is created; an invalid value never reaches the stack.
- **Merging:** consecutive `ChangeParameter` on the same field, and consecutive
  `SetColorRgb` on the same color, merge into one undo step (so spinning a number box is
  one undo). **A command never merges into the one at the saved position:** the first
  change after a save starts a new undo step, so undoing it returns to the saved, clean
  state. (A stack that merged unconditionally would report "Saved" on a modified project.)
- **Macros:** a group of commands can be wrapped as one undo step. Used for drag strokes
  and for "import colors". Undo and redo are disabled while a macro is open, so Ctrl+Z
  during a drag stroke does nothing.
- **Dirty state** = "the undo stack is not at the position it had at the last
  save/load/new". Undoing back to the saved point makes the project clean again. This is
  the only dirty state the UI uses (see the note in §3.1).
- New / Open replaces the project **and** its undo stack and selection.

### 6.2 Tools

Exactly one tool is active. Intended default: Raise/Lower.

*[IMPL] The current app actually starts in Paint. The Colors panel re-selects its row
every time it rebuilds, and a row selection switches the tool to Paint (see "Other tool
rules"). The panel rebuilds at startup, on New/Open, and on every color change, so any
color event outside the Select tool — including undoing a paint stroke while in
Raise/Lower — switches the tool to Paint (§13).*

| Tool | Left button | Right button |
|---|---|---|
| **Raise / Lower** | +1 level | −1 level (clamped at 0) |
| **Paint** (target = face) | set face to the active color | reset face to `DEFAULT` |
| **Paint** (target = walls) | set wall to the active color | reset wall to `INHERIT` |
| **Select** | click: add hex · drag: box-add | click: remove hex · drag: box-remove |

**[DEC] Strokes apply immediately.** On press, the hex under the cursor is edited at once;
during the drag, each hex is edited **once, the first time the cursor enters it**; on
release the whole gesture is closed as **one undo step**. A press that misses the model
edits nothing by itself, but the stroke still starts: hexes the cursor enters later in the
same drag are edited. A gesture that touches no hex adds no undo step. *Why:* instant
feedback, no accidental double-raise from wobbling over one hex, and one Ctrl+Z per
gesture.

Other tool rules:

- Leaving the Select tool clears the selection.
- Clicking a color in the palette makes it the active color and switches to the Paint
  tool (unless the Select tool is active, so "Paint Selection" stays usable).
- Selecting the color at palette position 0 paints with `DEFAULT`, not its id — so those
  hexes keep tracking the default.
- If the active color is removed from the palette, the active color falls back to
  `DEFAULT`.
- "Paint walls" checkbox switches the paint target between face and walls.

### 6.3 Selection

A set of cells; not part of the project file and not undoable.

- **Box select:** project each hex's centroid (mean of its 31 display vertices, §5.5 — the
  indexed layout, not a per-triangle GPU buffer) to screen
  space; hexes whose projected centre lies inside the rectangle are picked. The rectangle
  corners may come in any order. A press counts as a drag once the cursor moves more than
  **4 px**.
- Group operations (each is one command over the whole selection; no-op when empty):
  Raise Selection (+1), Lower Selection (−1), Set Level… (integer 0–9999), Paint Selection
  (faces, with the active color), Clear Selection (`Esc`).

---

## 7. 3D viewport

### 7.1 Rendering

- Flat-shaded triangles colored per triangle from the face/groove/wall rules; no edge
  lines; no smoothing.
- Vertical-gradient dark background (`#3a3f44` / `#23262a`), an axes gizmo, soft
  multi-light rig.
- **Hover highlight:** all triangles of the hovered hex redrawn as a translucent overlay,
  `#ffd000` at 55% opacity.
- **Selection highlight:** same technique, `#22d3ee` at 45% opacity.
- Overlays are depth-biased toward the camera to avoid z-fighting, are not pickable, and
  are rebuilt after every model change so they follow a hex as it moves.
- A new or opened project resets the camera to fit. *[IMPL] So does every parameter
  change (§5.7, §13).*

### 7.2 Picking

**[DEC] Pick a triangle, then map triangle → hex by index** (`hex_id = floor(triangle /
58)`), never by coordinate math. *Why:* exact at grazing angles and on walls; clicking any
face of a hex (top, groove, wall) selects that hex. A miss yields "no hex".

### 7.3 Mouse and keyboard

| Input | Action |
|---|---|
| Left / Right click or drag | active tool (primary / secondary) |
| `Shift` + left-drag | orbit |
| `Ctrl` + left-drag | pan |
| `Ctrl`+`Shift` + left-drag | spin (roll about the view axis) |
| Middle-drag | pan |
| Wheel | zoom |
| Ctrl+N / O / S / Shift+S | New / Open / Save / Save As |
| Ctrl+Z / Ctrl+Y (platform standard) | Undo / Redo |
| Esc | Clear selection |

**[DEC] The unmodified left and right buttons belong to the editing tool; the camera
needs a modifier or the middle button.** *Why:* R6 demands plain left/right click for
raise/lower, and editing must never fight the camera. This is the main deliberate
departure from PrusaSlicer's mouse scheme.

View commands: Top, Iso, Front, Zoom to Fit, and four 90° steps — rotate left/right
(azimuth ±90°) and tilt up/down (elevation ±90°).

---

## 8. User interface

### 8.1 Layout

```
┌ Menu: File · Edit · View · Help ─────────────────────────────────────────────┐
│ Toolbar: New Open Save ExportSTL Export3MF | Undo Redo | Top Iso Front Fit   │
├──────────────────┬───────────────────────────────────────────────────────────┤
│ Tools            │ [selection ops]                        [navigation panel] │
│ Colors           │                     3D viewport                           │
│ Project Settings │                                                           │
├──────────────────┴───────────────────────────────────────────────────────────┤
│ Hover: (c, r) · level n              Max height: x mm │ N hexes │ Saved      │
└──────────────────────────────────────────────────────────────────────────────┘
```

- The three left panels can be shown/hidden from the View menu.
- **Navigation panel** (always visible, top-right over the viewport): a mouse-controls
  legend, the four view buttons, and the four rotate/tilt arrows in a cross.
- **Selection panel** (top-left over the viewport, only while the Select tool is active):
  Raise / Lower / Set Level… / Paint / Clear.
- If the 3D view cannot start, the window still opens and shows the reason in its place.

### 8.2 Menus

- **File:** New Project… · Open… · Save · Save As… · Export STL… · Export 3MF (color)… ·
  Import colors from 3MF… · Open Recent ▸ · Quit
- **Edit:** Undo · Redo · Raise Selection · Lower Selection · Set Level… · Paint Selection
  · Clear Selection
- **View:** Top · Iso · Front · Zoom to Fit · ⟲ 90° · ⟳ 90° · ⮝ 90° · ⮟ 90° · panel toggles
- **Help:** About (name + version)

### 8.3 New Project dialog

Fields: Name ("Untitled"; blank → "Untitled"), Columns and Rows (1–50, **default 8 × 8**,
labelled "fixed after creation"), and the five parameters (0.01–1000 mm, 2 decimals, model
defaults). Validation errors show inline and keep the dialog open.

On launch the app opens with a default 8×8 project and immediately offers this dialog;
cancelling keeps the default project.

### 8.4 Tools panel

Three mutually exclusive buttons: "Raise / Lower", "Paint", "Select", each with a tooltip
describing its mouse behaviour.

### 8.5 Colors panel

- List of palette colors in order: swatch + name. Position 0 is prefixed **★**; imported
  colors are suffixed **[3MF]**.
- Buttons: Add (color picker; default name is the `#RRGGBB` code), Remove (disabled when
  one color is left), Edit… (color picker; also on double-click), Rename…, ↑, ↓.
- "Paint walls" checkbox.
- "Groove → selected" button: makes the selected color the global groove color.
- The list rebuilds on every color change and keeps the selection by id.

### 8.6 Project Settings panel

- One number field per parameter (0.01–1000 mm, 2 decimals; step 0.5 for the three
  sizes, 0.1 for the two groove values). Stepping commits immediately; typing commits on
  Enter or focus-out.
- An invalid value shows the validation message in red and the field snaps back.
- Under hex width: **"{W} mm = {W/32·100}% BattleTech scale"**, updating live. The
  percentage is rounded to a whole number.
- Grid size shown read-only: "cols × rows (fixed)".

### 8.7 Status bar and title

- Left: `Hover: (col, row) · level N`, or `Hover: —`.
- Right: `Max height: X.X mm` (= `max level · hex height + plate thickness`), `N hexes`,
  and `Modified *` / `Saved`.
- Window title: `{project name}{ *}{ — file name} — Hex Diorama Creator`.

### 8.8 File workflow

- **Unsaved-changes guard** on New, Open, Open Recent, and close: Save / Discard / Cancel.
  Choosing Save and then cancelling the save dialog cancels the whole action.
- Save with no file yet behaves as Save As.
- **Recent files:** up to 8, most recent first, de-duplicated by absolute path; entries
  whose file no longer exists are dropped.
- Window size/position and panel layout are remembered between runs.
- After a load that needed repairs, the warnings are listed in a message.
- After export, a summary is shown: file name, triangle count, size X × Y × Z mm, and
  volume in mm³ (STL) or color count (3MF).

---

## 9. Project file format (`.hexdio`)

Pretty-printed JSON (2-space indent), UTF-8. Current `format_version` is **2**.

```json
{
  "format_version": 2,
  "name": "My Diorama",
  "grid": { "cols": 5, "rows": 5 },
  "parameters": {
    "hex_width_mm": 8.0,
    "hex_height_mm": 5.5,
    "plate_min_thickness_mm": 2.0,
    "groove_width_mm": 0.5,
    "groove_depth_mm": 0.4
  },
  "palette": [
    { "id": 1, "rgb": "#3FA34D", "name": "Green", "source": "builtin" },
    { "id": 11, "rgb": "#FFFFFF", "name": "Extruder 1", "source": "imported", "import_index": 0 }
  ],
  "groove_ref": 2,
  "groove_color_enabled": true,
  "groove_color_depth_mm": 0.5,
  "levels":   [[0, 0, 1, 0, 0], "... cols arrays of rows ints ..."],
  "face_ref": [[0, 3, 0, 0, 0], "..."],
  "wall_ref": [[-1, -1, 7, -1, -1], "..."]
}
```

- Arrays are `[col][row]`. Colors are uppercase `#RRGGBB`. `import_index` is written only
  when present.
- **[DEC] JSON, human-readable.** *Why:* inspectable, diff-friendly, trivial to parse in
  any language — the web rewrite can read existing files unchanged.

### 9.1 Loading rules

Fatal (refuse the file, with a message): unreadable; not JSON; top level not an object;
`format_version` not 1 or 2; missing/invalid `grid`; missing/invalid `parameters`
(including unknown parameter names and broken invariants); `levels` shape ≠ cols×rows.

Repaired, with a warning per kind:

| Problem | Repair |
|---|---|
| negative levels | clamp to 0 |
| malformed palette entry | skip it |
| palette missing or empty | use the starting palette |
| `face_ref` / `wall_ref` wrong shape | all defaults (`DEFAULT` / `INHERIT`) |
| a reference that is not a valid id / sentinel | default for that slot |
| invalid `groove_ref` | `DEFAULT` (silent) |
| negative `groove_color_depth_mm` | 0 |

Missing optional fields take defaults: name "Untitled", refs default, groove enabled,
spill 0.5. After load the id counter continues from `max(id) + 1`, and the project is clean.

**Not validated by the current loader** — a rewrite must choose a rule for each:

| Input | Current behaviour |
|---|---|
| palette entry with `id` 0 or −1 | accepted, although the id collides with the `DEFAULT` / `INHERIT` sentinels and can never be referenced |
| two palette entries with the same `id` | both kept; references resolve to the first |
| non-integer level (e.g. `1.7`) | silently truncated toward zero |
| `levels` that is ragged, or holds strings or `null` | crashes with an unhandled error instead of the "refuse the file" message |

### 9.2 Version 1 migration

Version 1 stored raw colors: `colors` (cols×rows `#RRGGBB`), `wall_colors` (cols×rows
`#RRGGBB` or `null` = inherit), `groove_color` (`#RRGGBB`), plus the same
`groove_color_enabled` / `groove_color_depth_mm`.

1. Start a palette with one entry: id 1, **(200, 200, 200)**, "Default" — the v1 default
   fill — so untouched hexes map to `DEFAULT`.
2. For each hex: a face color equal to (200,200,200) → `DEFAULT`; any other color → find
   or create a palette entry named "Color N" (N = its 1-based palette position, so the
   first created entry is "Color 2") and reference it. A non-null wall color →
   find or create and reference; null → `INHERIT`.
3. `groove_color` → find or create and reference (unparseable → use (70,70,70)); absent →
   `DEFAULT`.
4. Unparseable face colors count as the default; unparseable wall colors count as
   `INHERIT`. *[IMPL] Neither is reported: the code has a "repaired N invalid hex
   color(s)" warning, but its counter is never incremented.*
5. Always add the warning "migrated v1 project to palette format (N colors)".

Saving always writes version 2.

---

## 10. STL export

1. Build the export mesh (§5.6): union, drop to `min Z = 0`, verify.
2. If not watertight or not winding-consistent → abort with diagnostics (watertight,
   winding, open-edge count, body count, Euler number). **Never write a bad STL.**
3. Write **binary STL**, millimetres, Z up. No color.
4. Report triangle count, volume, and bounding-box size.

**[DEC] Binary STL, mm, Z-up, on the plate.** *Why:* smallest file and drops straight
onto the slicer bed with no scaling or rotation.

---

## 11. Colored 3MF export and color import

### 11.1 Export geometry

**[DEC] The colored export reuses the display mesh** (concatenated per-hex solids,
dropped to `min Z = 0`), not the unioned mesh. *Why:* per-triangle colors are already
known there; after a boolean union the face-to-color mapping is lost. The user is told
after export that the slicer has to union/repair the mesh.

**Caution — the color volumes are open shells, not solids.** Each per-hex solid is closed,
but §11.2 splits its triangles by color slot, and each slot on its own is an open surface
(face = cap + inset wall; groove = channel floor + spill band; wall = lower wall + base).
In a default 3×3 project both exported volumes have 76 open edges. The export therefore
relies on the slicer's mesh repair, and the spec does not define how deep each color is
printed. This has not been re-verified in PrusaSlicer for this document. A robust
alternative for a rewrite: cap every hex at `z_band` and `z_groove`, so each hex becomes
three closed prisms (wall body `0…z_band`, groove slab `z_band…z_groove`, face cap
`z_groove…z_top`) and every color volume is a set of closed solids.

The export uses the indexed 31-vertex layout of §5.5 computed in double precision — not a
GPU vertex buffer.

**Materials list (order matters):**

1. every **imported** palette color, sorted by `import_index` — included even if unused,
   so slot numbering is stable;
2. then every **used** non-imported color, in palette order. Unused builtin colors are
   left out to keep extruder numbering compact.

"Used" = referenced by any resolved face or wall, plus the groove color when enabled.
Each triangle gets the material of its slot (face / groove / wall) for its hex.

### 11.2 File layout

**[DEC] Write PrusaSlicer's native multi-material layout, not core-spec
`<basematerials>`.** *Why:* PrusaSlicer does not read base materials as per-triangle
color. It represents a multi-color object as one mesh split into **volumes** (contiguous
triangle ranges), each assigned an extruder.

So: triangles are **stably sorted by material**, giving one contiguous range per color.
The 3MF (a ZIP) contains:

| Entry | Content |
|---|---|
| `[Content_Types].xml` | `rels` and `model` content types |
| `_rels/.rels` | relationship to `/3D/3dmodel.model` |
| `3D/3dmodel.model` | `<model unit="millimeter">` with the slic3rpe namespace and `<metadata name="slic3rpe:Version3mf">1</metadata>`; one `<object id="1" type="model">` holding all vertices (`%.6g`) and the sorted triangles; `<build><item objectid="1"/></build>` |
| `Metadata/Slic3r_PE_model.config` | `<config><object id="1" instances_count="1">` with the project name, then per color a `<volume firstid lastid>` with metadata `name` (color name), `volume_type = ModelPart`, `extruder = N` |
| `Metadata/Slic3r_PE.config` | `; extruder_colour = #..;#..` and `; filament_colour = #..;#..` (standalone mode only) |

Two modes:

- **Standalone** (no colors were imported this session): extruders are `1…N` in material
  order, and the config lists those colors. The user picks a multi-material printer in
  the slicer.
- **Template** (colors were imported from a 3MF this session): copy the source 3MF
  **entry for entry**, replacing only `3D/3dmodel.model` and
  `Metadata/Slic3r_PE_model.config`, and dropping `Metadata/thumbnail.png`. Imported
  colors go to extruder `import_index + 1`; every non-imported color goes to the
  **nearest imported color's extruder** (squared RGB distance), or to extruder 1 if the
  palette holds no imported color. If the template file no longer exists at export time,
  standalone mode is used instead.

  *[IMPL] Known defect: a palette color that already had the same RGB as a template color
  is not marked imported by §11.3, so it is sent to the nearest **other** imported color
  rather than to its own slot. Example: template grey / green / red, palette default
  Green identical to the template's green → Green is exported on extruder 3 (red), not
  extruder 2.*

**[DEC] Template mode exists to preserve the source printer profile**, filament settings,
and PrusaSlicer "full spectrum" virtual (color-mixing) extruders, which cannot be
recreated from colors alone. Mapping leftovers to the nearest imported extruder
guarantees every volume uses an extruder the profile actually defines.

The template path is remembered **for the session only** — it is not saved in the project
and is cleared on New/Open.

### 11.3 Import colors from 3MF

Read colors from the first source that yields any:

1. **PrusaSlicer full spectrum** — any entry ending `full_spectrum.json`: take
   `physical_extruders` and `virtual_extruders` (each with `id`, `color`), sort by `id`;
   slot = position in that sorted list; names "Extruder {id}" / "Virtual {id}".
2. **Slicer config** — any `Metadata/*config*` entry: candidates are `extruder_colour =`
   and `filament_colour =` lines (`;`-separated, possibly prefixed `; `) and a JSON
   `"filament_colour": [...]` array (Bambu/Orca). Take the candidate with the **most
   distinct colors**. Names "Filament {n}", slot = index.
3. **Core 3MF** — `displaycolor` of `<base>` elements in `3dmodel.model`.

`#RRGGBBAA` is accepted (alpha dropped); unparseable values are skipped; duplicate colors
keep the first occurrence and its slot.

**Merge into the palette (one undo step):**

1. Remove every palette color that is **not** at position 0 and **not** referenced by any
   face, wall, or the groove.
2. Append each imported color whose RGB is not already in the palette, marked imported
   with `import_index = slot`.
3. Remember the file as the export template.
4. Report: colors found, added, and removed.

*[IMPL] Two defects in the current code (§13):*

- *"Already in the palette" is evaluated **before** step 1. An imported color with the
  same RGB as an unused palette color is therefore removed in step 1 and not re-added in
  step 2 — it disappears.*
- *The undo step is pushed even when nothing is removed or added, leaving an empty undo
  entry and a "Modified" project.*

---

## 12. Decision log (summary)

| Decision | Reason | Rejected alternatives |
|---|---|---|
| Model is the single source of truth; meshes derived | clean undo, testable geometry | view-owned state |
| Flat-top hexes, odd columns shifted | matches BattleTech and the reference print | pointy-top |
| Grid immutable; other parameters live | levels are dimensionless multipliers, so geometry simply rescales | locking all parameters; resizable grid |
| One fused block with shallow top grooves | user's stated intent | separate inset prisms on a plate; no outlines |
| Groove depth measured from each hex's own top | outline visible on raised hexes too | one global groove floor |
| Display = concatenated solids; export = boolean union | speed and stable topology vs guaranteed manifold | analytic welding (non-manifold T-junctions) |
| Triangle → hex by index for picking | exact, cheap | coordinate-based hit testing |
| Commands store exact prior values | clamping makes inverse deltas wrong | inverse-operation undo |
| Edit on press, once per hex per drag, one undo per gesture | responsiveness; no double-apply | apply on release |
| Unmodified mouse buttons = tool; modifiers = camera | required click-to-raise must not fight the camera | PrusaSlicer-identical mouse scheme |
| Palette references with `DEFAULT` / `INHERIT` sentinels | recolor-everywhere, safe removal, reorder-proof | raw RGB per hex (v1) |
| Stable ids separate from palette position | references survive reordering | position-based references |
| Imported colors pinned to source slot on export | slicer round-trip keeps extruder assignments | palette order = extruder order |
| 3MF in PrusaSlicer volume layout, template reuse | the slicer ignores base materials; keeps printer profile | core-spec base materials; per-color STLs; paint-on (`mmu_segmentation`) encoding |
| JSON project file with version + migration | readable, portable to the web | binary, SQLite |
| Binary STL, mm, Z-up, min Z = 0 | slicer-ready | ASCII STL |
| No level cap; show max height | user requirement | hard limit |

Explicitly out of scope so far: per-hex groove color, watertight colored export, slicer
paint-on encoding, resizing a grid, pointy-top hexes.

---

## 13. Discrepancies between docs and code

Things a rewrite should decide on deliberately rather than inherit by accident. The last
column is a **proposal, not yet confirmed** — replace each entry with the actual decision.

### 13.1 Docs versus code

| Topic | Brief / docs say | Code does | Proposed for the rewrite |
|---|---|---|---|
| Plate thickness default | `goal.md`: 5 mm | 2.0 mm | keep 2.0 mm |
| Default grid | `goal.md`: 5 × 5 | 8 × 8 | keep 8 × 8 |
| 3MF material encoding | `CHANGELOG.md` and the phase-9 plan: core-spec base materials | PrusaSlicer volumes + extruder config (base materials are only *read* on import) | keep the code's layout; correct the changelog |
| Right mouse button | viewport module header: "right-drag pans" | right is the tool's secondary action; pan is Ctrl+left or middle | keep the code's scheme |
| Camera scheme | "similar to PrusaSlicer" | orbit needs Shift; see §7.3 | keep §7.3 |
| Groove color toggle and spill depth | described as user settings | stored, saved, and rendered, but there is **no UI control and no undo command** for either | add both controls, each with an undo command |
| Project name | a project property | set only in the New Project dialog; cannot be renamed later | add an undoable rename in Project Settings |
| "Zoom to cursor" | mentioned in `ARCHITECTURE.md` | plain wheel zoom | implement zoom to cursor |
| Paint Selection | "color applies to the selection" | paints faces only, ignoring the "Paint walls" toggle | honour the "Paint walls" toggle |
| Colors "viewport-only" | `ARCHITECTURE.md` | true for STL; 3MF export now carries them | no decision needed (stale doc) |
| Export template | — | session-only; reopening a project loses the link to the source 3MF, so export falls back to standalone numbering | keep session-only; warn at export when imported colors exist but no template is loaded |
| Generic stroke API on the editing engine (`begin_stroke` / `stroke_touch` / `end_stroke`) | the planned drag mechanism | unused by the viewport, which uses undo macros instead | do not port it |

### 13.2 Intended behaviour versus actual behaviour

Places where the code does something nobody specified. Each was confirmed by running the
current code.

| Topic | Intended | Code does | Proposed for the rewrite |
|---|---|---|---|
| Default tool (§6.2) | Raise/Lower | starts in Paint; any color event outside Select switches the tool to Paint | start in Raise/Lower; switch to Paint only when the user clicks a palette row |
| Camera on parameter change (§5.7) | buffers refreshed in place | scene rebuilt: camera refits, hover highlight dropped | keep the camera and the highlight |
| Press that misses the model (§6.2) | "does nothing" | the stroke starts anyway; dragging onto the model edits | keep the code's behaviour |
| Dirty state (§3.1, §6.1) | one definition | two flags that disagree after edit + undo | undo-stack definition only |
| Import colors: duplicate of an unused color (§11.3) | color ends up in the palette | removed and not re-added | evaluate "already in the palette" after the removal step |
| Import colors: duplicate of a kept color (§11.2) | color exports on its own template slot | exports on the nearest *other* imported color's extruder | mark the existing entry imported with the template slot (or match exact RGB before nearest) |
| Import colors with nothing to change (§11.3) | no effect | empty undo step; project marked modified | push nothing |
| v1 unparseable colors (§9.2) | reported as a warning | silently defaulted | report them |
| Loader validation (§9.1) | damaged files repaired or refused | bad palette ids accepted; fractional levels truncated; malformed `levels` crashes | skip palette entries with `id < 1` or a duplicate id (with a warning); refuse non-integer or malformed `levels` |
| 3MF color volumes (§11.1) | printable colored bodies | open shells that depend on slicer repair | verify in PrusaSlicer; otherwise export three closed prisms per hex |

---

## 14. Notes for a web rewrite

Nothing in §4–§11 depends on Python. The parts that need a real replacement:

| Current | Role | Web equivalent to choose |
|---|---|---|
| PySide6 widgets | shell, panels, dialogs | any UI framework or plain DOM |
| PyVista / VTK | render, camera, picking | three.js (or similar) with one `BufferGeometry`. Colors are per triangle and rings are shared between color slots, so use a non-indexed geometry (3 vertices per triangle, 174 per hex) with a per-vertex color attribute; a level edit then rewrites Z for that hex's fixed vertex range. Keep the indexed 31-vertex layout of §5.5 as a separate CPU-side structure in double precision: box-select centroids (§6.3) and the 3MF export (§11.1) are defined on it, not on the 32-bit GPU buffers |
| VTK cell picker | triangle under cursor | raycast → `faceIndex` → `floor(faceIndex / 58)` |
| numpy | array math | typed arrays (`Float32Array`, `Int32Array`) |
| `manifold3d` union | watertight export | `manifold-3d` (the same library, compiled to WASM) |
| trimesh validation | watertight / winding check | Manifold's own status, or an edge-pair count (every edge used exactly twice, in opposite directions) |
| trimesh STL writer | binary STL | ~30 lines over an `ArrayBuffer` (80-byte header, uint32 count, 50 bytes per triangle) |
| `zipfile` | 3MF read/write | JSZip or fflate |
| QUndoStack | undo, merge, macros, clean state | a small custom stack (commands with `redo`/`undo`, optional `mergeWith`, macro grouping, a saved-index marker) |
| QSettings | recent files, layout | `localStorage` |
| File dialogs | open/save/export | File System Access API where available, otherwise `<input type="file">` and download links |

Things that change character in a browser:

- **Recent files** cannot be reopened by path without the File System Access API (handles
  can be kept in IndexedDB); otherwise drop the feature or keep recent *projects* in
  browser storage.
- **Unsaved-changes guard on close** becomes a `beforeunload` prompt.
- **Right-click** must suppress the browser context menu over the viewport.
- **3MF template reuse** means holding the imported file's bytes in memory for the session.
- The 50×50 union runs in WASM; do it in a Web Worker so the page stays responsive.

Suggested port order (each stage is testable on its own): model + palette → file
load/save incl. v1 migration (existing `.hexdio` files are ready-made test fixtures) →
hex math + display mesh → viewport with picking → commands/undo + tools → panels → STL
export → 3MF export/import.

The existing test suite (`tests/`) is the best executable description of edge cases; its
model, geometry, io, and editing tests translate almost one-to-one.
