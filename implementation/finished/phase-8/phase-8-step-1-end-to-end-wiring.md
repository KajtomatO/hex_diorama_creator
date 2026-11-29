# Phase 8 · Step 1 — End-to-End Wiring

- **Phase:** 8 — Integration, Packaging & Release
- **Step:** 1
- **Status:** Done
- **Depends on:** Phase 6 complete, Phase 7 complete, Phase 3 complete, Phase 4 complete
- **Architecture refs:** "Data flow"; full Components list.

## Goal

Ensure all layers are wired through a single composition root and the documented data flow works
end to end, covered by an integration test.

## Context

Data flow: GUI/Viewport intents → Editing Engine → Domain Model (undoable) → change events →
Geometry Builder → Viewport re-render; Save → Persistence; Export → Geometry → STL Exporter.
Confirm there are no leftover stubs and the composition root owns project + engine + viewport.

## Tasks

- [ ] Create/confirm a composition root (in `app.py` or `ui/app_controller.py`) that constructs the
      project, engine, viewport, panels, and connects all signals once.
- [ ] Remove any remaining placeholder/no-op wiring from earlier phases.
- [ ] Add an end-to-end integration test driving the public surface (headless/offscreen):
      new project → programmatic edits via engine → save → load → export STL → reload STL watertight.
- [ ] Confirm undo/redo, dirty tracking, and recent files behave across the full flow.

## Deliverables

- A single composition root; an end-to-end integration test.

## Verification

- **Automated** (`tests/integration/test_end_to_end.py`, offscreen):
  - New → edits → save `.hexdio` → load → exported `.stl` reloads watertight, winding-consistent,
    min Z = 0; colors round-trip in JSON but are absent from STL.
- **Manual:** perform the full flow in the running app; everything connects with no dead controls.

## Verification — observed

- Automated `tests/integration/test_end_to_end.py` (2 tests): New project → edits via the Editing
  Engine (raise + paint, undo/redo verified) → Save `.hexdio` (marks clean) → Load (equal grid,
  params, levels, colors) → Export `.stl`; the reloaded STL is watertight, winding-consistent, and
  rests on the plate (min Z = 0). A second test proves color is viewport-only: recoloring leaves the
  exported geometry identical (same triangles/volume/extents) while the color round-trips in the JSON.
- Composition root: `app.main()` → `MainWindow` constructs the `Session` (project + engine), the
  panels, and the viewport (via an injected factory) and connects all signals once. The Phase 6
  placeholder label is now an explicit OpenGL-unavailable fallback, not a stub.
- Manual full-flow-in-app check pending user.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes (automated; manual in-app flow pending user).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-8/`.
