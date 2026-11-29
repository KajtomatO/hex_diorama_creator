# Phase 6 · Step 2 — File Actions & Dirty Tracking

- **Phase:** 6 — GUI Shell
- **Step:** 2
- **Status:** Done
- **Depends on:** phase-6-step-1
- **Architecture refs:** "GUI Shell"; "Project Persistence"; "STL Exporter".

## Goal

Implement New / Open / Save / Save As / Export, the New-Project dialog, the dirty marker, and the
unsaved-changes prompt.

## Context

- New Project dialog collects grid size (cols/rows, 1..50) + initial parameters; grid is immutable
  after creation.
- Save/Open use `hexdio.io.persistence`. Export uses `hexdio.io.stl_exporter`.
- Title bar shows `name *` when dirty. Closing/replacing a dirty project prompts Save/Discard/Cancel.

## Tasks

- [ ] Create `hexdio/ui/dialogs/new_project_dialog.py` (grid size + parameters, validated).
- [ ] Wire File actions: New (prompt if dirty → dialog → fresh `Project`), Open (`QFileDialog` →
      `persistence.load`, show warnings), Save (path-aware; Save As if no path), Save As, Export
      (`QFileDialog` → `stl_exporter.export_stl`, report success/errors).
- [ ] Maintain a single "current project" + `EditingEngine`; update title bar with dirty `*` from
      `project.dirty` (subscribe to model events / undo stack `cleanChanged`).
- [ ] Implement `closeEvent` + a reusable "maybe save" guard (Save / Discard / Cancel) used by New,
      Open, and close.
- [ ] Surface persistence/export errors and load warnings via `QMessageBox`.

## Deliverables

- New Project dialog; fully wired File menu/toolbar actions; dirty tracking; unsaved-changes guard.

## Verification

- **Automated** (`tests/ui/test_file_actions.py`, offscreen, with monkeypatched dialogs):
  - New → Save to temp path → file exists and reloads equal.
  - Editing sets dirty (title `*`); Save clears it.
  - "maybe save" guard returns the right decision for Save/Discard/Cancel.
- **Manual:** click through New/Save/Open/Export and the unsaved prompt on close.

## Verification — observed

- Automated `tests/ui/test_file_actions.py` passes (8 tests): New→Save reloads equal; editing
  sets the title `*` and Save clears it; the "maybe save" guard returns Save/Discard/Cancel
  correctly (Save writes the file); Open loads and records a recent file.
- User prompts are isolated behind `_ask_*` seams so tests monkeypatch them without real modals.
  Note: a dirty window's `closeEvent` shows a real Save/Discard/Cancel dialog — test fixtures call
  `session.mark_saved()` before close so teardown never blocks on a modal.
- Manual click-through to be confirmed by the user.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes (automated; manual click-through pending user).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-6/`.
