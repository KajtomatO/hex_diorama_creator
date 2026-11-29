# Phase 2 · Step 6 — Incremental Rebuild

> **AMENDED 2026-06-04** (fused solid-block redesign). Incremental level updates now move each
> changed hex's cap + channel-rim vertices in Z (base stays at z=0); color updates recompute
> per-face colors (hex caps + groove color). Still identical to a full rebuild for the same state.

- **Phase:** 2 — Geometry Builder
- **Step:** 6
- **Status:** Done
- **Depends on:** phase-2-step-5
- **Architecture refs:** "Geometry Builder" → Performance; Risks (drag-paint lag).

## Goal

Support rebuilding only the parts affected by a change (the columns/hexes whose level changed),
so drag-paint stays responsive at 50×50.

## Context

ARCHITECTURE.md: "only columns whose level changed need their caps/walls regenerated." Level
changes affect a hex's cap z and wall height (and shared perimeter only at the border). Color
changes are display-only (no geometry change — just recolor). Parameter changes rescale everything
(full rebuild).

## Tasks

- [x] Design an update API, e.g. `update_display_mesh(prev_state, change_event) -> updated`
      that, for a `LEVELS` event with a small changed-cell set, regenerates only those hexes'
      caps/walls and patches the mesh/arrays in place. — signature
      `update_display_mesh(project, mesh, face_hex_id, face_rgb, event)`. A level change only moves
      the changed hexes' cap-rim+centre vertices in Z (faces/ids never change), so it's a pure
      Z-write on a fixed 7-vertex block per hex.
- [x] For `COLORS` events, update only the `rgb_per_cell` array (no geometry regen).
      — patches `face_rgb` (and `mesh.visual.face_colors`) for the changed hexes' faces only.
- [x] For `PARAMETERS` events, fall back to a full `build_display_mesh`.
- [x] Ensure the incremental result is identical (vertices/faces/ids) to a full rebuild for the
      same model state — incremental is an optimization, not a different mesh. — asserted in tests.

## Deliverables

- Incremental update entry point in `hexdio/geometry/builder.py`.

## Verification

- **Automated** (`tests/geometry/test_incremental.py`):
  - After an incremental level update of a few cells, the mesh equals a full rebuild of the same
    model (compare vertices/faces/hex_ids up to ordering, and `is_watertight` on an export build).
  - A `COLORS` event changes only `rgb_per_cell`, leaving geometry arrays untouched.
- **Performance (informal):** incrementally updating ~10 cells on a 50×50 grid is markedly faster
  than a full rebuild (record a timing in the step file).

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes. — `uv run pytest tests/geometry/test_incremental.py` green (4 passed):
      incremental level update equals a full rebuild (verts/faces/ids) and stays watertight on export;
      color events touch only `face_rgb`; parameter events full-rebuild.
- [x] **Performance:** incremental update of 10 cells on a 50×50 grid ≈ **0.022 ms** vs a full
      rebuild ≈ **8.3 ms** (~**368×** faster).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-2/`.
