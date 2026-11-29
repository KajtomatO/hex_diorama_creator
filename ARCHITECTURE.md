# Architecture: Hex Diorama Creator

## [TLDR]

**Purpose:** A Windows desktop GUI application that lets a user design a hex-based, BattleTech-inspired terrain diorama by raising/lowering hex elevations, preview it interactively in 3D, and export a clean, watertight STL ready for slicers like PrusaSlicer.

**Core components:**
- **GUI Shell (PySide6)** — Main window, menus/toolbars, project dialogs (new/open/save), parameter panel, undo/redo, and editing-mode controls. Hosts the 3D viewport widget.
- **3D Viewport (PyVista/VTK)** — Interactive scene with PrusaSlicer-like navigation (orbit, pan, zoom). Renders the live hex grid, highlights hover/selection, applies user-painted hex colors, and routes mouse picks (click, drag-paint, box-select) back to the editor.
- **Domain Model** — In-memory project state: grid dimensions, per-hex `level` and `color`, and physical parameters (hex width, hex height, plate thickness, groove sizes). Pure data + validation (e.g., level ≥ 0); independent of UI and rendering.
- **Editing Engine** — Applies edit operations (increment/decrement, paint-drag, set-level, recolor) to selected hexes through a command/undo stack, and emits change events the viewport listens to.
- **Geometry Builder** — Converts the domain model into a 3D mesh: flat-top hex prisms tessellated with decorative grooves between hexes, sitting on a minimum-thickness base plate. Produces both the display mesh (with per-hex colors) and the export mesh.
- **STL Exporter** — Takes the watertight export mesh and writes a binary STL in millimeters, Z-up, resting on the build plate (min Z = 0), validated as manifold.
- **Project Persistence** — Serializes/loads the project (parameters + per-hex level & color) as human-readable JSON.

**Technology choices:**
- Language: **Python 3.12** — strong geometry/mesh ecosystem, fast iteration.
- GUI: **PySide6 (Qt)** — mature native-feeling Windows widgets, official Qt binding, embeds a VTK render window.
- 3D view: **PyVista (over VTK)** — high-level interactive 3D with built-in camera controls and picking.
- Geometry/STL: **trimesh + numpy** — direct analytic manifold construction for performance at large grids; trimesh validates watertightness and writes binary STL. (`manifold3d` available as an optional boolean-union fallback / validation path.)
- Environment & dependencies: **`uv` (Astral)** — provisions the Python 3.12 toolchain and virtualenv, resolves the PEP 621 `pyproject.toml`, and pins everything in a `uv.lock` lockfile for byte-for-byte reproducible installs. A `pip`-installable `requirements.txt` is exported from the lock as a fallback. (PyInstaller still produces the exe, run via `uv run`.)
- Packaging: **PyInstaller** — single self-contained Windows `.exe`.

**Data flow:**
User actions in the GUI/viewport → Editing Engine mutates the Domain Model via undoable commands → model change events trigger the Geometry Builder to (incrementally) rebuild the display mesh → Viewport re-renders. On **Save**, Persistence serializes the model to JSON. On **Export**, the Geometry Builder produces the export mesh and the STL Exporter writes the file.

**Key architectural decisions:**
- **Model–View separation with a command/undo stack** — the domain model is the single source of truth; rendering and STL are derived artifacts. This cleanly supports undo/redo, drag-painting, and keeps geometry logic testable without a GUI.
- **Flat-top hex grid in offset coordinates** — matches classic BattleTech layout (confirmed by the reference plate); `hex width` = flat-to-flat distance drives all spacing math.
- **One fused solid block with shallow top-surface grooves** (revised 2026-06-04) — the hexes are **fused into a single contiguous solid** (adjacent hexes share full-hex walls), NOT separate prisms standing on a plate. The hex pattern is a **shallow flat-bottom channel** carved around every hex's top edge (`groove_width` wide × `groove_depth` deep, measured down from that hex's own top); the solid stays continuous below the channel. Elevation differences form natural vertical cliffs. The channel appears on **all** hex top edges, including the outer border and the tops of raised hexes.
- **Display = concatenation, export = boolean union (contiguous shared-wall mode)** — the interactive **display mesh** is per-hex closed solids simply concatenated (fast, ~3 ms at 50×50; not watertight, but renders correctly since internal shared walls are hidden). The **export mesh** fuses those solids with a **manifold3d boolean union** into one watertight solid (~0.76 s at 50×50 — acceptable since export is not the interactive hot path). This is the boolean path the original design earmarked for shared-wall mode.
- **Grid size (x,y) is immutable after creation; every other parameter is editable anytime** — levels are stored as dimensionless multipliers, so changing hex width/height, plate thickness, or groove sizes simply rescales the derived geometry while preserving the design.
- **Colors are a viewport-only readability aid** — stored in the project JSON but **not** in the STL (STL has no color); export geometry ignores color. Coloring is by face group: **top cap + inset ("groove") walls** = the per-hex **face color**; **channel floor + a wall spill band** = the configurable **groove color** (spill height = `groove_color_depth_mm`, default 0.5 mm, 0 allowed; the groove color can be **disabled** so those faces inherit the face color); **outer hex walls + base** = an optional per-hex **wall color** that inherits the face color when unset. Multi-color export (3MF) is **deferred to post-v1** but the model/builder stay color-ready.
- **Binary STL, mm units, Z-up, min Z = 0** — parses cleanly and drops directly onto the slicer build plate with no rescaling.

**Resolved design parameters (from review):**
- Color (viewport-only): per-hex **face color** (top cap + inset walls); optional per-hex **wall color** (outer walls + base, inherits face color when unset); global **groove color** for the channel floor + a configurable-depth wall spill band, with an enable/disable toggle. Multi-color 3MF export deferred to post-v1 (design kept color-ready).
- Groove dimensions: **fully customizable** project settings (defaults: 0.5 mm wide × 0.4 mm deep, "subtle" preset; channel measured down from each hex top).
- Footprint: **jagged hex-tessellation border** (the fused union of the outer hexes).
- Max level: **unlimited**.
- Max grid: **50 × 50** target ceiling — drives the direct-construction meshing choice.

---

## System Overview

The application is a **single-process desktop monolith** structured as layered modules with strict Model–View separation. There is no network, server, or database — all state lives in memory and is persisted to a local JSON file. This style fits a single-user, offline CAD-style tool: it keeps the geometry/domain logic pure and unit-testable, while the GUI and 3D rendering are thin layers on top.

```mermaid
flowchart TD
    subgraph UI["Presentation Layer"]
        Shell["GUI Shell<br/>(PySide6 main window,<br/>menus, panels, dialogs)"]
        Viewport["3D Viewport<br/>(PyVista/VTK widget)<br/>navigation + picking"]
    end

    subgraph App["Application Layer"]
        Editor["Editing Engine<br/>(commands + undo/redo stack,<br/>selection state, active tool)"]
    end

    subgraph Core["Domain / Core Layer"]
        Model["Domain Model<br/>(grid, per-hex level & color,<br/>parameters, validation)"]
        Geo["Geometry Builder<br/>(model → manifold mesh)"]
    end

    subgraph IO["I/O Layer"]
        Persist["Project Persistence<br/>(JSON load/save)"]
        STL["STL Exporter<br/>(binary STL writer)"]
    end

    Shell -->|tool & param changes| Editor
    Viewport -->|hover / click / drag / box-pick| Editor
    Editor -->|undoable mutations| Model
    Model -->|change events| Geo
    Geo -->|display mesh + colors| Viewport
    Model <-->|serialize / deserialize| Persist
    Model --> Geo
    Geo -->|export mesh| STL
    Shell -->|save / open| Persist
    Shell -->|export| STL
```

**Layering rules (dependency direction):** Presentation → Application → Domain → I/O. The Domain layer (Model, Geometry) has **no dependency on Qt or VTK**, so it can be exercised in headless tests and reused for batch/CLI export later.

---

## Components

### GUI Shell
- **Responsibility:** Top-level window and all non-3D UI. Hosts: menu bar & toolbar (New/Open/Save/Save As/Export, Undo/Redo), a **Project Settings panel** (editable parameters), a **Tool palette** (raise/lower, paint-color, select), a **color picker / palette**, a status bar (hex count, hover coordinates, current level), and modal dialogs for New Project and unsaved-changes prompts.
- **Technology:** PySide6 (Qt Widgets), `QUndoStack`-backed undo UI, `QSettings` for window layout & recent files.
- **Interfaces:** Emits user intents (tool selection, parameter edits, file actions) to the Editing Engine; subscribes to model/selection change signals to refresh the settings panel and title bar (dirty marker `*`).
- **Data:** Holds only transient UI state (active tool, selected color, recent-files list). No domain data.
- **Notes:** Grid size fields are **read-only after creation**; all other parameter fields are live-editable and push changes through the Editing Engine so they participate in undo.

### 3D Viewport
- **Responsibility:** Render the live diorama and handle all 3D interaction. PrusaSlicer-like controls: orbit (rotate), pan, zoom-to-cursor, and quick view presets (top, iso, front). Shows hover highlight, multi-/box-selection highlight, and per-hex user colors. Translates screen-space mouse events into hex picks.
- **Technology:** PyVista `QtInteractor` embedded in the Qt window; VTK cell picking for hover/click; rubber-band/area picking for box-select.
- **Interfaces:**
  - *In:* receives the display mesh (vertices, faces, per-cell `hex_id` array, per-cell RGB) from the Geometry Builder and swaps it on model changes.
  - *Out:* emits picked `hex_id`(s) plus interaction phase (press / drag-move / release) to the Editing Engine, enabling click, drag-paint, and box-select.
- **Data:** The current VTK mesh and a `cell_id → (col,row)` lookup. No authoritative state.
- **Picking model:** Each rendered cell carries the originating `hex_id`; a screen pick → `hex_id` → `(col,row)` resolves which hex was touched. Drag-paint accumulates a set of hex ids while the button is held and applies one coalesced command on release (so a stroke is a single undo step).

### Domain Model
- **Responsibility:** Authoritative, framework-free project state and its invariants.
- **Technology:** Plain Python (`dataclasses` + numpy arrays), no Qt/VTK imports.
- **Key structures:**
  - `GridSize(cols, rows)` — set at creation, **immutable**.
  - `Parameters` — `hex_width_mm`, `hex_height_mm`, `plate_min_thickness_mm`, `groove_width_mm`, `groove_depth_mm` (all editable post-creation).
  - `levels: np.ndarray[int]` shape `(cols, rows)` — elevation multiplier per hex, **≥ 0**, unbounded above.
  - `colors: np.ndarray` — per-hex RGB (or palette index), viewport-only.
  - `name`, `dirty` flag, `file_path`.
- **Interfaces:** Mutator methods (`set_level`, `adjust_level(delta)`, `set_color`) used by commands; getters used by the Geometry Builder; emits change notifications (which cells changed) so rebuilds can be incremental.
- **Validation:** Clamps level at 0 on decrement; rejects non-positive physical dimensions; guarantees groove width < hex width and groove depth < plate thickness (so the plate stays solid).

### Editing Engine
- **Responsibility:** Turn user intents into **undoable** model mutations; own selection and the active tool.
- **Technology:** Command pattern over Qt's `QUndoStack` (each command stores affected cells + previous values for exact undo).
- **Commands:** `AdjustLevels(cells, delta)`, `SetLevels(cells, value)`, `PaintColor(cells, rgb)`, `ChangeParameter(name, old, new)`. A drag-stroke is captured as a single `AdjustLevels`/`PaintColor` over the accumulated cell set.
- **Interfaces:** Receives intents from Shell and Viewport; pushes commands to the undo stack; the executed command mutates the Model, which then signals the Geometry Builder/Viewport.
- **Selection:** Maintains the current selection set (single, multi via modifier-click, or box-select) so level/color edits and "set to value" apply to groups.

### Geometry Builder
- **Responsibility:** Deterministically convert the Domain Model into a 3D mesh — both the **display mesh** (with per-cell colors, optimized for interactivity) and the **export mesh** (strictly watertight/manifold for printing).
- **Technology:** numpy vectorized vertex/face generation; trimesh for validation and as the mesh container.
- **Strategy:** Each hex is a closed **full-hex column** from `z=0` to its top, with a shallow flat-bottom **channel** carved around the top edge (inset cap + channel walls + channel floor). The **display mesh** concatenates these per-hex solids (fast, unwelded, not watertight but visually correct — internal shared walls are hidden). The **export mesh** fuses them with a **manifold3d boolean union** into one watertight solid. See *Geometry & Mesh Design* below.
- **Performance:** O(number of hexes); 50×50 ≈ 2,500 hexes → on the order of 10⁴–10⁵ triangles. Display build ≈ 3 ms; export union ≈ 0.76 s (one-time, not interactive). Supports **incremental display rebuild**: only changed hexes' top vertices (cap + channel) move in Z, keeping drag-paint responsive.
- **Interfaces:** `build_display_mesh(model) → (mesh, face_hex_id, face_rgb)` (per-face arrays; cap faces tagged with their hex), `build_export_mesh(model) → trimesh.Trimesh`, and `update_display_mesh(...)` for incremental patches.

### STL Exporter
- **Responsibility:** Persist the export mesh as a slicer-ready file.
- **Technology:** `trimesh.export(..., file_type='stl')` (binary STL).
- **Guarantees:** Units = millimeters; Z-up; geometry translated so `min Z = 0` (sits on the build plate); asserts `mesh.is_watertight` and `mesh.is_winding_consistent` before writing, surfacing a clear error if not.
- **Interfaces:** `export_stl(model, path)`.

### Project Persistence
- **Responsibility:** Load/save the full project losslessly in a human-readable, diff-friendly format.
- **Technology:** Python `json`; numpy arrays serialized as nested lists.
- **Interfaces:** `save(model, path)`, `load(path) → model`, with a `format_version` field for forward migration.

---

## Geometry & Mesh Design

This is the domain heart of the app, so the math is specified concretely. All values in millimetres.

### Hex metrics (flat-top)
Let `W` = `hex_width_mm` = distance between parallel walls (flat-to-flat), default **8**.
- Apothem (center→edge): `a = W / 2` → 4.0
- Circumradius (center→vertex): `R = W / √3` → ≈ 4.6188
- Point-to-point width (horizontal extent): `2R` ≈ 9.238
- Flat-to-flat height (vertical extent): `W` = 8.0
- **Column spacing** (horizontal between adjacent column centers): `1.5 · R = (√3/2)·W` ≈ 6.928
- **Row spacing** (vertical between centers in a column): `W` = 8.0
- Adjacent columns are offset vertically by `W/2` (classic flat-top offset layout).

### Vertical (Z) construction (fused solid block, revised 2026-06-04)
- `T = plate_min_thickness_mm` (default 2), `h = hex_height_mm` (default 5.5), `d = groove_depth_mm` (default 0.4), `gw = groove_width_mm` (default 0.5).
- A hex at level `L` is a solid full-hex column from `z = 0` up to its **top cap** at `z_top = T + L · h`. Level 0 → cap at `z = T`.
- **Channel (groove):** a shallow flat-bottom channel is carved around the hex's top edge. The flat top is the hexagon **inset** by `gw/2` per edge; the channel floor is at `z_groove = z_top − d` (measured down from *this hex's own top*). The solid continues unbroken below `z_groove`. Two equal-level neighbours' channels meet at the shared full-hex edge → a `gw`-wide flat-bottom channel that outlines every hex, even on a flat (all level-0) plate. Different-level neighbours form a vertical cliff (height = level difference).

```mermaid
flowchart LR
    subgraph Cross-section
    direction TB
    A["Hex A cap @ T + L_A·h"] --- G["channel floor @ z_top - d"] --- B["Hex B cap @ T + L_B·h"]
    P["Single fused solid below the channels, down to z = 0"]
    end
```

### Assembly (per build)
Each hex is emitted as a closed solid: inset **top cap** (`z_top`), **channel walls** (cap edge down to `z_groove`), flat **channel ring** (`z_groove`), **full-hex walls** (`z_groove` down to `z = 0`), and a **base fan** (`z = 0`).

- **Display mesh:** the per-hex solids are **concatenated** (unwelded, `process=False`). Not watertight, but renders correctly because the coincident shared walls between fused hexes sit inside the solid and are hidden. Only the top-cap faces are tagged with their `hex_id` (used for picking and the per-hex color); other faces use the groove color.
- **Export mesh:** the per-hex solids are fused with a **manifold3d boolean union** into a single watertight solid, then verified (`is_watertight`, `is_winding_consistent`) and translated so `min Z = 0`.

> This is the **contiguous shared-wall mode** that the original groove design earmarked for a boolean union (`manifold3d`). Because hexes are fused (no separating grooves) the export genuinely needs the union; analytic welding would leave non-manifold T-junctions where three different-level hexes meet. The union at 50×50 (~0.76 s) is acceptable since export is not the interactive hot path.

### Coordinate system & origin
- Model `(col, row)` → world `(x, y)` via the spacing formulas above; the grid is centered on the XY origin for pleasant orbiting, then the whole mesh is translated so `min Z = 0` at export.
- Y-up vs Z-up: the viewport orbits freely; export is **Z-up** (slicer convention).

---

## Data Architecture

### Entities
- **Project** 1—1 **Parameters**; **Project** 1—N **Hex** (a dense `cols × rows` grid, not sparse).
- **Hex**: `(col, row)` identity, `level: int ≥ 0`, `color: RGB`.

### Project file format (JSON, `.hexdio`)
```json
{
  "format_version": 1,
  "name": "My Diorama",
  "grid": { "cols": 5, "rows": 5 },
  "parameters": {
    "hex_width_mm": 8.0,
    "hex_height_mm": 5.5,
    "plate_min_thickness_mm": 2.0,
    "groove_width_mm": 0.5,
    "groove_depth_mm": 0.4
  },
  "groove_color": "#464646",
  "groove_color_enabled": true,
  "groove_color_depth_mm": 0.5,
  "levels": [[0,0,0,0,0], [0,1,1,0,0], "... cols×rows ..."],
  "colors": [["#3050C8", "..."], "..."],
  "wall_colors": [[null, "#804020", "..."], "..."]
}
```
- `levels`/`colors`/`wall_colors` are `cols × rows` arrays — compact, human-inspectable, and trivially mapped to numpy on load.
- `colors` are the per-hex **top-cap** (face) colors. `wall_colors` are the optional per-hex outer-wall colors; `null` (or omitted) means the wall inherits the face color. `groove_color` (+ `groove_color_enabled`, `groove_color_depth_mm`) is the global channel-floor / wall-spill color.
- `format_version` enables migration; loader validates dimensions match `grid` and clamps/repairs out-of-range values with a warning.

### Derived data (never persisted)
- Display mesh, export mesh, `cell→hex` lookup, undo history. All recomputed from the model.

---

## UI / UX Design

```mermaid
flowchart LR
    subgraph Window
    direction LR
        Left["Left dock:<br/>• Tool palette<br/>(Raise/Lower, Paint, Select)<br/>• Color palette<br/>• Project Settings<br/>(params, live-editable)<br/>• Grid size (read-only)"]
        Center["Center:<br/>3D Viewport<br/>(orbit/pan/zoom,<br/>view presets)"]
    end
    Top["Menu + Toolbar: New · Open · Save · Export · Undo · Redo"]
    Bottom["Status bar: hovered hex (col,row) · level · total hexes · dirty *"]
    Top --- Window --- Bottom
```

**Editing interactions (v1, confirmed):**
- **Left-click** a hex: +1 level. **Right-click**: −1 level (clamped at 0).
- **Click-drag (Raise/Lower tool):** paints level changes across all hexes the cursor crosses; the whole stroke is one undo step.
- **Multi-/box-select:** rubber-band select a group; then a level nudge, "set level to N", or color applies to the whole selection.
- **Paint-color tool:** assign a user color to hex(es) purely for on-screen readability (e.g., grouping zones); never affects geometry/STL.
- **Undo/Redo:** full history via the command stack (Ctrl+Z / Ctrl+Y), covering level, color, and parameter changes.

**Navigation:** mouse-driven orbit/pan/zoom tuned to feel like PrusaSlicer, plus toolbar view presets (Top / Iso / Front) and "zoom to fit".

---

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Export mesh not watertight (slicer errors) | H | M | Direct manifold construction + assert `is_watertight`/winding before writing; unit tests on representative grids; grooves avoid coincident faces. |
| Drag-paint feels laggy at 50×50 | M | M | Incremental rebuild of only changed columns; coalesce a stroke into one command; numpy-vectorized mesh gen. |
| PyInstaller misses VTK/PySide6 data files → broken `.exe` | M | M | Pin versions via `uv.lock` (reproducible env), use known hidden-import/hook recipes for VTK & PySide6, smoke-test the packaged build. |
| Picking precision (wrong hex selected near grooves/edges) | M | L | Per-cell `hex_id` mapping rather than coordinate math; test hover accuracy at grazing camera angles. |
| Parameter edit invalidates geometry (e.g., groove ≥ plate) | L | M | Model validation clamps/rejects; settings panel shows inline constraints. |
| Very tall stacks (unlimited level) exceed printer Z | L | L | Informational status readout of total height in mm; no hard cap per requirement. |

---

## Decision Log

| Decision | Rationale | Alternatives Considered | Date |
|----------|-----------|-------------------------|------|
| Python + PySide6 + PyVista/VTK | User preference; richest geometry/mesh ecosystem; Qt embeds VTK cleanly | C#/WPF+HelixToolkit; Electron+three.js | 2026-06-03 |
| Flat-top hex, offset layout | Matches BattleTech & reference print; `width` = flat-to-flat | Pointy-top | 2026-06-03 |
| ~~Grooved inset prisms on base plate~~ → **One fused solid block, shallow top-edge channels** | User clarified intent: a single contiguous block where hex outlines are a shallow flat-bottom channel on top, not separate raised prisms | Separate inset prisms (original); gapless/no outline | 2026-06-04 |
| ~~Direct analytic build (no booleans)~~ → **Display = concat, export = manifold3d union** | Fused/shared-wall mode needs a real union (analytic welding leaves non-manifold T-junctions); union at 50×50 ≈ 0.76 s is fine for one-time export; display stays a fast concat | Analytic manifold welding of cliffs | 2026-06-04 |
| Grid size immutable; other params live-editable | User requirement; levels are dimensionless so geometry just rescales | All params locked after creation | 2026-06-03 |
| Colors viewport-only, by face group | Face color (cap + inset walls); optional per-hex wall color (inherits face); global groove color for channel floor + configurable-depth wall spill, toggleable | single global groove color only; per-face colors everywhere | 2026-06-04 |
| Multi-color export (3MF) deferred to post-v1 | Finish single-color v1 first; model/builder already color-ready so it's a clean later add | build 3MF now; per-color STL parts | 2026-06-04 |
| JSON project file | Human-readable, diff-friendly, trivial numpy mapping | Binary/pickle; SQLite | 2026-06-03 |
| Binary STL, mm, Z-up, min Z=0 | Smallest file, slicer-ready with no rescaling | ASCII STL | 2026-06-03 |
| `uv` for environment & dependency management | Fast, reproducible installs via `uv.lock`; single tool for Python toolchain + venv + resolver; strengthens the packaging-reproducibility risk mitigation; keeps PEP 621 `pyproject.toml` | `pip` + `venv` (+ pip-tools); Poetry; PDM | 2026-06-04 |

> Scope note: per request this is **design only** — no implementation plan / phased build-out is included.
