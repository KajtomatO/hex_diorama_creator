# Phase 5 · Step 3 — Selection & Stroke Coalescing

- **Phase:** 5 — Editing Engine
- **Step:** 3
- **Status:** Done
- **Depends on:** phase-5-step-2
- **Architecture refs:** "Editing Engine" → Selection; "3D Viewport" → Picking model (drag-paint).

## Goal

Maintain selection state (single / multi / box) and coalesce a drag-stroke into a **single**
undoable command covering all touched hexes.

## Context

- Selection set drives group level/color/"set to value" edits.
- Drag-paint accumulates hex ids while the button is held → one coalesced `AdjustLevels`/`PaintColor`
  on release (one undo step per stroke).
- The engine receives interaction phases (press / drag-move / release) from the viewport (Phase 7);
  here we build the phase-agnostic API + selection model and test it headless.

## Tasks

- [x] Add a `Selection` to the engine: `set`, `add`, `toggle`, `clear`, `box_set(cells)`, `current()`.
- [x] Add a stroke API: `begin_stroke(tool)`, `stroke_touch(cell)` (accumulates a set),
      `end_stroke()` → pushes one coalesced command built from the accumulated cells.
- [x] Support "apply to selection" helpers: `adjust_selection(delta)`, `set_selection_level(v)`,
      `paint_selection(rgb)` that build commands over the current selection.
- [x] Ensure an empty stroke (no cells touched) pushes nothing.

## Deliverables

- Selection + stroke coalescing API in `hexdio/editing/engine.py` (or a `selection.py`).

## Verification

- **Automated** (`tests/editing/test_selection_stroke.py`, headless):
  - Simulate `begin_stroke; stroke_touch×N (with repeats); end_stroke` → undo stack grows by exactly 1;
    one `undo()` reverts all N hexes.
  - Empty stroke pushes nothing.
  - Multi-select then `set_selection_level(3)` sets all selected hexes to 3 in one command.
  - Box-set replaces selection with the given cells.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes.
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-5/`.
