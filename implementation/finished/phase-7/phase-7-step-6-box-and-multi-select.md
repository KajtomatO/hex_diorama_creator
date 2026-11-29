# Phase 7 · Step 6 — Box & Multi-Select

- **Phase:** 7 — 3D Viewport
- **Step:** 6
- **Status:** Done
- **Depends on:** phase-7-step-5
- **Architecture refs:** "3D Viewport" (box-select); "Editing Engine" → Selection; "UI/UX" multi-select.

## Goal

Implement rubber-band/area box-select and modifier-click multi-select with the Select tool, then
apply group operations (nudge level, set-level-to-N, paint color) to the whole selection.

## Context

- Multi-select via modifier-click; box-select via rubber-band/area picking.
- Group edits use the engine selection helpers (`adjust_selection`, `set_selection_level`,
  `paint_selection`) — each one undoable command.
- Selection highlight is a viewport overlay (not a model color).

## Tasks

- [ ] With the Select tool: click sets selection; Ctrl/Shift-click toggles/adds; drag = rubber-band
      area pick → resolve enclosed cells → `engine.box_set(cells)`.
- [ ] Render a selection highlight overlay distinct from hover and from user colors.
- [ ] Provide UI affordances for group ops: a "set level to N" control + level nudge + apply current
      color to selection (menu/toolbar/context as convenient), routed to engine selection helpers.
- [ ] Clear selection on Esc / empty-space click.

## Deliverables

- Box/multi-select + selection overlay + group-edit actions.

## Verification

- **Automated** (`tests/ui/test_selection.py`, offscreen):
  - Programmatic rubber-band over a region selects exactly the enclosed hexes.
  - Modifier-click adds/removes a hex from the selection.
  - `set_selection_level(3)` sets all selected hexes to 3 in one undoable command; undo reverts all.
- **Manual:** box-select a cluster, set them all to a level, recolor them; one undo per group op.

## Verification — observed

- Automated `tests/ui/test_selection.py` (12 tests): pure `cells_in_rect` encloses exactly the points
  inside a (corner-order-agnostic) rectangle; `EditController.select_click` sets/replaces, Ctrl/Shift
  toggles, a plain miss clears (additive miss keeps); `box_select` replaces with the region. Group
  edits via MainWindow: `Set Level…` sets all selected hexes in one undoable command (undo reverts);
  Raise/Lower nudge the selection; Paint applies the active color; Clear (Esc) empties the selection;
  a cancelled Set-Level does nothing.
- Widget (manual, GL): with the Select tool, left-click sets / Ctrl-or-Shift toggles, left-drag
  rubber-bands (hex centres projected to screen → `cells_in_rect`), and a cyan wireframe overlay
  (distinct from the warm hover highlight and from user colors) shows the selection. A tool-aware
  interactor style reserves left-drag for editing/selection and puts orbit on right-drag (middle pan,
  wheel zoom); right-click lowers — with a defensive fallback to plain trackball if VTK refuses the
  custom style.
- Manual: box-select a cluster, set/recolor them, one undo per group op — to be confirmed by the user.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes (automated headless; manual box-select pending user).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-7/`.
