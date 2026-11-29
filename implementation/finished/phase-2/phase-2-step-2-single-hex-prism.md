# Phase 2 · Step 2 — Single Hex Prism

> **SUPERSEDED 2026-06-04** by the fused solid-block redesign (see phase-2-overview banner).
> `hexprism.py` now builds a closed full-hex solid with a shallow top channel
> (`single_hex_solid`), not an inset prism with side walls to a global groove floor.

- **Phase:** 2 — Geometry Builder
- **Step:** 2
- **Status:** Done
- **Depends on:** phase-2-step-1
- **Architecture refs:** "Geometry & Mesh Design" → Vertical (Z) construction, Manifold assembly items 1–2.

## Goal

Generate the geometry for one hex: an inset top cap at its elevation plus side walls dropping to
the groove floor. This is the unit the grid assembly will tile and stitch.

## Context

- Base plate occupies `z ∈ [0, T]`, `T = plate_min_thickness_mm` (default 5).
- Hex at level `L` → top cap at `z_top = T + L·hex_height_mm` (default h = 5.5). Level 0 → cap at z=T.
- Groove floor at `z = T − groove_depth_mm` (default 4.5). Footprint inset by `groove_width_mm/2`
  per edge so neighbors are separated by a `groove_width_mm` channel.
- Top cap = inset hexagon triangulated as a fan; side walls = vertical quads from each cap edge
  down to the groove floor.

## Tasks

- [x] Create `hexdio/geometry/hexprism.py`.
- [x] `hex_top_cap(center, R_inset, z_top) -> (vertices, faces)` — 6 rim verts + center, fan-triangulated.
- [x] `hex_side_walls(center, R_inset, z_top, z_groove) -> (vertices, faces)` — 6 quads (12 tris)
      from cap rim down to the groove-floor rim, outward-facing normals.
- [x] Combine into `single_hex(center, params, level) -> (vertices, faces)` returning cap+walls.
      — shared 13-vertex / 18-face mesh (top rim reused by cap fan and walls).
- [x] Keep everything numpy arrays; return faces as int index triples into the returned vertices.
      — also added `inset_radius`/`groove_floor_z`/`cap_z` helpers (reused by step 3).

## Deliverables

- `hexdio/geometry/hexprism.py` with cap/wall/single-hex builders.

## Verification

- **Automated** (`tests/geometry/test_hexprism.py`):
  - A single hex cap has 7 vertices and 6 triangles; side walls add the expected counts.
  - All cap vertices are at `z_top`; groove-rim vertices at `z = T − groove_depth`.
  - Wrapping `single_hex` output in `trimesh.Trimesh(... process=False)` yields the expected
    bounding box height (`z_top − z_groove` for the prism portion).
  - Inset rim radius is smaller than circumradius by ~`groove_width/2`.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes. — `uv run pytest tests/geometry/test_hexprism.py` green (10 passed),
      incl. cap/wall normal-orientation checks.
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-2/`.
