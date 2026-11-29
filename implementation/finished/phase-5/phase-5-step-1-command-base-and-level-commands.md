# Phase 5 · Step 1 — Command Base & Level Commands

- **Phase:** 5 — Editing Engine
- **Step:** 1
- **Status:** Done
- **Depends on:** Phase 1 complete
- **Architecture refs:** "Editing Engine" → Technology, Commands.

## Goal

Set up the `QUndoStack`-backed command infrastructure and the level-editing commands
`AdjustLevels(cells, delta)` and `SetLevels(cells, value)`.

## Context

- Command pattern over Qt's `QUndoStack`; each `QUndoCommand` stores affected cells + previous
  values for **exact** undo.
- Commands mutate the `Project` via its mutators (Phase 1), which emit change events.
- Allowed to import `PySide6.QtGui.QUndoCommand` / `QtWidgets.QUndoStack` (or `QtGui.QUndoStack`).
  No VTK import.

## Tasks

- [x] Create `hexdio/editing/engine.py` hosting a `QUndoStack` and a façade (`EditingEngine`)
      with `push(command)`, `undo()`, `redo()`, `can_undo/redo`.
- [x] Create `hexdio/editing/commands.py`:
  - `AdjustLevels(project, cells, delta)` — `redo()` applies `adjust_level`, capturing prior levels
    for the cells; `undo()` restores them.
  - `SetLevels(project, cells, value)` — captures prior levels, sets new, restores on undo.
- [x] Give each command a human-readable `text()` (for menu labels like "Raise 3 hexes").
- [x] Ensure undo restores **exact** prior per-cell values (not just delta inversion, to be safe
      against clamping at 0).

## Deliverables

- `hexdio/editing/engine.py::EditingEngine`
- `hexdio/editing/commands.py::AdjustLevels`, `SetLevels`

## Verification

- **Automated** (`tests/editing/test_level_commands.py`, headless `QApplication`):
  - Push `AdjustLevels([(0,0),(1,0)], +2)`; levels increase; `undo()` returns exact prior values.
  - `AdjustLevels(..., -10)` on level-1 hexes clamps to 0; `undo()` restores original 1 (proves
    prior-value capture, not delta inversion).
  - `SetLevels` sets then undoes correctly.
  - Redo re-applies.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes.
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-5/`.
