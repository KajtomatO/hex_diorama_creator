# Phase 9 · Step 5 — Editable Palette UI

- **Phase:** 9 — Palette-Based Color System + Colored 3MF Export/Import
- **Step:** 5
- **Status:** Planned
- **Depends on:** Step 4 (commands + session active-ref).
- **Architecture refs:** "GUI"; `ui/panels/color_palette.py`.

## Goal

Replace the fixed swatch grid with an **editable palette panel**: add / remove / recolor / rename /
reorder entries, a clear **default** marker on slot 0, and an **"imported"** badge on 3MF colors.
Wire wall/groove coloring to palette pickers, and make the Paint tool apply the active ref.

## Context

`ColorPalette` today builds buttons from the hardcoded `PRESET_SWATCHES` tuple at construction
([color_palette.py:27,58-66](src/hexdio/ui/panels/color_palette.py#L27)). It must become
data-driven off `project.palette`, rebuilding on `COLORS` events, and drive `Session.active_ref`.

## Design

`ColorPalette` (rebuilt):
- A scrollable list/grid of palette rows; each row = swatch + name + (optional) "3MF" badge for
  `IMPORTED`, with slot 0 flagged default (★ / border). Selecting a row sets `Session.active_ref`
  (and switches to Paint unless in Select mode — keep today's behavior).
- Toolbar buttons below: **＋ Add** (QColorDialog → `AddColor`), **－ Remove** (disabled when one
  entry; → `RemoveColor`), **Edit** (double-click swatch → QColorDialog → `SetColorRgb`, live-merge),
  **Rename** (inline edit → `RenameColor`), **↑ / ↓ Move** (→ `MoveColor`).
- Rebuild the list on the session's model/`COLORS` signal so external changes (undo, import,
  migration) reflect immediately. Preserve selection by id across rebuilds.
- All actions go through the Step-4 commands (undoable). No direct model mutation in the widget.

Wall & groove pickers:
- Add a small **wall-paint** affordance (e.g., a "paint walls" toggle on the palette or tool palette)
  so painting targets `wall_ref` instead of `face_ref`, plus a "walls inherit face" action
  (`ClearWall`). Right-click still paints `DEFAULT`.
- Groove color: a single palette picker + the existing enable/depth controls (wherever groove
  settings live today) now choose a `groove_ref` instead of a raw color.

Viewport/session:
- `EditController` PAINT applies `Session.active_ref` (face or wall sub-mode); already refs after
  Step 4 — this step wires the panel/toggles to it.

## Tasks

- [ ] Data-driven `ColorPalette` (rows from `project.palette`, rebuild on `COLORS`, preserve selection
      by id).
- [ ] Add/Remove/Edit/Rename/Move controls → Step-4 commands; default ★ + imported badge.
- [ ] Wall-paint toggle + "inherit" action; groove palette picker.
- [ ] Active selection drives `Session.active_ref`; keep "pick color → Paint (unless Select)".

## Verification

- **Automated** (`tests/ui/test_palette_panel.py`, offscreen Qt — **no viewport/GL**):
  - Panel renders one row per palette entry; slot 0 marked default; an `IMPORTED` entry shows the
    badge.
  - Add appends a row and selects it; Remove is disabled at one entry and removes otherwise; Edit
    changes the swatch; Move reorders rows; Rename updates the label — each reflected after the
    command and reversible via the session undo stack.
  - Selecting a row sets `Session.active_ref`; an external `COLORS` event (e.g., undo) rebuilds rows
    and keeps selection by id.
- **Manual:** paint faces/walls, recolor a palette entry and watch all its hexes update; reorder to
  change the default; confirm grooves follow their picker.

## Definition of Done

- [ ] All tasks checked.
- [ ] Verification passes (automated; manual paint/recolor pending user).
- [ ] `Status:` set to `Done`.
- [ ] File moved to `implementation/finished/phase-9/`.
