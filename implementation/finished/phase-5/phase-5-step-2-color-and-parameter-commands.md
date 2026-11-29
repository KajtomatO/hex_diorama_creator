# Phase 5 · Step 2 — Color & Parameter Commands

- **Phase:** 5 — Editing Engine
- **Step:** 2
- **Status:** Done
- **Depends on:** phase-5-step-1
- **Architecture refs:** "Editing Engine" → Commands; "GUI Shell" (params participate in undo).

## Goal

Add `PaintColor(cells, rgb)` and `ChangeParameter(name, old, new)` commands so color edits and
parameter edits are undoable like level edits.

## Context

- `PaintColor` changes only `colors` (viewport-only), captures prior per-cell colors.
- `ChangeParameter` changes one editable parameter via `set_parameter`; captures old value;
  rejects invalid values (validation in model). Grid size is **not** a parameter (immutable).

## Tasks

- [x] Add `PaintColor(project, cells, rgb)` to `commands.py` (prior colors captured + restored).
- [x] Add `ChangeParameter(project, name, new_value)` capturing the old value; `redo` sets new,
      `undo` restores old; surfaces validation errors without corrupting state.
- [x] Give both meaningful `text()` labels.

## Deliverables

- `hexdio/editing/commands.py::PaintColor`, `ChangeParameter`.

## Verification

- **Automated** (`tests/editing/test_color_param_commands.py`):
  - `PaintColor` changes target cells' colors only; undo restores prior colors; levels untouched.
  - `ChangeParameter("groove_width_mm", 0.8)` applies and undoes to the prior value.
  - `ChangeParameter` with an invalid value (e.g. groove ≥ hex width) is rejected and the stack/
    model remain consistent (no half-applied state).

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes.
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-5/`.
