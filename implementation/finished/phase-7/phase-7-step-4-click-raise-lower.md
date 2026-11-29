# Phase 7 · Step 4 — Click Raise / Lower

- **Phase:** 7 — 3D Viewport
- **Step:** 4
- **Status:** Done
- **Depends on:** phase-7-step-3, Phase 5 complete
- **Architecture refs:** "UI/UX" editing interactions (left=+1, right=−1); data flow.

## Goal

Wire single clicks to level edits through the Editing Engine, and refresh the rendered mesh from
the resulting model change.

## Context

- Left-click a hex: +1 level. Right-click: −1 level (clamped at 0).
- Clicks build engine commands (`AdjustLevels([cell], +1/−1)`) so they undo.
- Model change event → viewport updates the mesh (full or incremental — incremental swap is Step 7;
  a correct full rebuild is acceptable here and optimized later).
- Only active when the Raise/Lower tool is selected (Select/Paint tools handle clicks differently).

## Tasks

- [ ] On `press` with the Raise/Lower tool: left button → `AdjustLevels([cell], +1)`, right → `-1`,
      pushed via the engine.
- [ ] Subscribe to model change events; rebuild/refresh the display mesh actor on `LEVELS` changes.
- [ ] Ensure Ctrl+Z/Ctrl+Y (from the shell) reflect immediately in the viewport.
- [ ] Keep navigation working (clicks-without-drag edit; drags handled in Step 5 / orbit per Step 2).

## Deliverables

- Click→command wiring + mesh refresh on model change.

## Verification

- **Automated** (`tests/ui/test_click_edit.py`, offscreen):
  - Simulated left-click press on a hex pushes `AdjustLevels(+1)`; model level increments; undo reverts.
  - Right-click decrements and clamps at 0.
  - The displayed mesh reflects the new level (cap z changed) after the event.
- **Manual:** click hexes up/down and watch the diorama change; undo/redo works.

## Verification — observed

- Automated `tests/ui/test_click_edit.py` (6 tests): a left click (PRESS+RELEASE) on a hex pushes
  one command and raises its level +1; undo reverts; right click lowers −1 and clamps at 0; a press
  on a miss does nothing; non-ELEVATE tools ignore clicks; and a `DisplayMesh.apply(LEVELS)` after
  the edit moves the cap vertices (mesh reflects the change).
- Implemented as a render-free `EditController` that drives the engine's stroke API
  (begin/touch/end), so a click is a one-cell stroke and Step 5's drag is the same path — every
  gesture collapses to a single undo command. The widget emits `hex_interaction(cell, phase, button)`
  (left/right), and the viewport's `modelChanged` handler refreshes the mesh, so Ctrl+Z/Ctrl+Y show
  immediately.
- Manual: click hexes up/down and watch the diorama + undo/redo — to be confirmed by the user.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes (automated headless; manual click/undo pending user).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-7/`.
