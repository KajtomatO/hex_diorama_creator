# Phase 2 · Step 5 — Display Mesh (hex_id + colors)

> **AMENDED 2026-06-04** (fused solid-block redesign). Display mesh is now concatenated per-hex
> solids. Only **top-cap** faces are tagged with their `hex_id` and take the per-hex color; all
> other faces use the project's configurable `groove_color` (no `PLATE_COLOR` constant anymore).

- **Phase:** 2 — Geometry Builder
- **Step:** 5
- **Status:** Done
- **Depends on:** phase-2-step-3
- **Architecture refs:** "Geometry Builder" → Interfaces; "3D Viewport" → Picking model.

## Goal

Expose `build_display_mesh(model) -> (mesh, hex_id_per_cell, rgb_per_cell)`: the interactive mesh
carrying a per-cell originating `hex_id` and per-cell RGB color, for rendering and picking.

## Context

Each rendered cell must carry its originating `hex_id` so a screen pick → `hex_id` → `(col,row)`.
Per-cell RGB comes from `model.colors` (viewport-only). The display mesh may be looser than the
export mesh (need not be watertight) but should share the geometry construction.

## Tasks

- [x] Add `build_display_mesh(model) -> (mesh, hex_id_per_cell, rgb_per_cell)` in `builder.py`.
      — returns `(mesh, face_hex_id, face_rgb)`; arrays are **per face** (length == face count),
      built unwelded (`process=False`) so face order is stable.
- [x] Tag each generated face with the `hex_id` of the hex it belongs to (caps, walls;
      groove/base/perimeter faces get a sentinel id like `-1` meaning "not a hex"). — sentinel `NO_HEX = -1`.
- [x] Map each hex's faces to its `model.colors[col,row]` RGB; produce a per-face (or per-cell) RGB array.
      — non-hex faces get `PLATE_COLOR`; `face_rgb` also attached as `mesh.visual.face_colors`.
- [x] Provide `hex_id <-> (col,row)` conversion helpers (`hex_id = col*rows + row` or similar) and
      export them for the viewport. — `cell_to_hex_id` / `hex_id_to_cell` in `hexmath.py`.
- [x] Return the mesh in a neutral container (trimesh or raw arrays) the viewport can convert to
      a PyVista mesh — **but do not import Qt/VTK here** (keep geometry headless). — guarded by a test.

## Deliverables

- `hexdio/geometry/builder.py::build_display_mesh`
- `hex_id` ↔ `(col,row)` helpers in `hexmath.py` or `builder.py`.

## Verification

- **Automated** (`tests/geometry/test_display_mesh.py`):
  - Returned `hex_id_per_cell` length equals the mesh face count; every hex-cap/wall face maps to a
    valid `hex_id` that converts back to in-range `(col,row)`.
  - Setting `model.colors[2,3]` to a known RGB makes that hex's faces carry that RGB in the output.
  - Non-hex faces (groove/base/perimeter) carry the sentinel id.
  - `import hexdio.geometry` does not import vtk/PySide6.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes. — `uv run pytest tests/geometry/test_display_mesh.py` green (7 passed):
      per-face array lengths, valid hex_id round-trip, color propagation, sentinel/plate color,
      and the Qt/VTK-absence guard.
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-2/`.
