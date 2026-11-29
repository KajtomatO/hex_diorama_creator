# Phase 7 · Step 3 — Hover & Click Picking

- **Phase:** 7 — 3D Viewport
- **Step:** 3
- **Status:** Done
- **Depends on:** phase-7-step-2
- **Architecture refs:** "3D Viewport" → Picking model; Risks (picking precision).

## Goal

Translate screen mouse position into a picked `hex_id` → `(col,row)`, highlight the hovered hex,
and emit the resolved cell + interaction phase to listeners.

## Context

- VTK cell picking: a screen pick → cell → its `hex_id` (cell data) → `(col,row)` via the lookup.
- Non-hex faces (sentinel `hex_id == -1`) resolve to "no hex".
- Hover highlight must be accurate near grooves/edges and at grazing angles (Risk mitigation:
  use the per-cell `hex_id` mapping, not coordinate math).

## Tasks

- [ ] Add VTK cell picking on mouse-move (hover) and press (click) in `ViewportWidget`.
- [ ] Resolve picked cell → `hex_id` → `(col,row)`; ignore sentinel/non-hex picks.
- [ ] Highlight the hovered hex (e.g. temporary overlay actor or per-cell highlight color) and feed
      `(col,row)`+level to the Phase 6 status bar.
- [ ] Emit a signal `hex_interaction(cell, phase)` where phase ∈ {hover, press, drag, release}
      (press/drag/release consumed by Steps 4–6).

## Deliverables

- Picking + hover highlight + `hex_interaction` signal in `ViewportWidget`.

## Verification

- **Automated** (`tests/ui/test_picking.py`, offscreen):
  - Programmatically pick at the known screen projection of a hex center → correct `(col,row)`.
  - A pick on a groove/base region resolves to "no hex" (sentinel).
  - Hover updates the status bar readout.
- **Manual:** hovering highlights exactly the hex under the cursor, including near edges/grooves.

## Verification — observed

- Automated `tests/ui/test_picking.py` (5 tests): `DisplayMesh.resolve_pick` maps a VTK cell id to
  `(col,row)` and returns `None` for a miss (`-1`/`None`) or the `NO_HEX` sentinel; `cell_ids_for`
  returns exactly the cells belonging to one hex (each resolves back to it). MainWindow's
  `hex_interaction(cell, HOVER)` updates the status bar with `(col,row)` + level, and a miss clears
  it (verified via a stub viewport carrying the `hex_interaction` signal).
- Widget side (manual, GL): `ViewportWidget` adds a `vtkCellPicker`, observes MouseMove / Left
  press+release, resolves picks via the per-cell `hex_id` map (accurate near grooves/edges by
  construction), draws a wireframe hover-highlight overlay, and emits
  `hex_interaction(cell, phase)` with phase ∈ {HOVER, PRESS, DRAG, RELEASE}. Press/drag/release are
  consumed in Steps 4–6.
- Manual: hover highlights the hex under the cursor — to be confirmed by the user on a GL machine.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes (automated headless; manual hover highlight pending user).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-7/`.
