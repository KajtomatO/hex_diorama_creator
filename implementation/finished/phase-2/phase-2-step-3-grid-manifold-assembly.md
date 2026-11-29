# Phase 2 · Step 3 — Grid Manifold Assembly

> **SUPERSEDED 2026-06-04** by the fused solid-block redesign (see phase-2-overview banner).
> The groove-web/base/perimeter analytic assembly is replaced: export now fuses per-hex solids
> via a manifold3d boolean union; there is no separate groove floor / base-plate web.

- **Phase:** 2 — Geometry Builder
- **Step:** 3
- **Status:** Done
- **Depends on:** phase-2-step-2
- **Architecture refs:** "Geometry & Mesh Design" → Manifold assembly items 3–5; Decision: direct analytic build.

## Goal

Assemble all hexes into a single connected manifold solid: top caps + side walls + the
groove-floor web between hexes + the flat base-plate bottom + perimeter walls following the
jagged hex-tessellation border.

## Context

For a watertight single solid the builder concatenates (per ARCHITECTURE.md):
1. Top caps (step 2) — one per hex at its `z_top`.
2. Hex side walls (step 2) — down to groove floor (or full plate face on the outer border).
3. **Groove-floor web** — recessed surface filling channels between hex insets at `z = T − d`.
4. **Base-plate bottom** — flat underside at `z = 0`, spanning the jagged hex-union outline.
5. **Perimeter walls** — vertical faces around the jagged border joining top surface to z=0 bottom.

Because grooves keep hex tops separated, **no coincident faces** → assemble directly as manifold,
no boolean cleanup. The jagged border = outline of the outermost hex insets/footprints.

## Tasks

- [x] Create `hexdio/geometry/builder.py` with an internal `assemble_mesh(project) -> trimesh.Trimesh`
      (shared by export/display steps).
- [x] Emit caps + walls for every hex (vectorized vertex/face generation; offset face indices per hex).
- [x] Build the **groove-floor web**: triangulate the region between adjacent hex insets at
      `z = T − d`. Decide the tessellation (e.g. per-edge channel quads + vertex junction fills)
      and document it. Ensure it meets the side-wall groove rims with shared/coincident-free edges.
      — chosen tessellation: each hex owns a flat hexagonal **groove ring** (full hex → inset hex
      annulus, 6 trapezoids); neighbours' rings meet exactly along the shared full-hex edge (the
      channel midline). Documented in the `builder.py` module docstring.
- [x] Build the **base bottom** at `z=0` over the jagged outline (fan/triangulation of the union polygon).
      — per-hex full-hexagon fan; shared full-hex edges weld neighbours into one bottom surface.
- [x] Build **perimeter walls** from the outline top edge down to z=0. — emitted only on full-hex
      edges with no neighbour (detected by shared edge-midpoint counting).
- [x] Concatenate into one `trimesh.Trimesh`; merge duplicate vertices where intended (welding) so
      the result is a single connected component. — `trimesh(..., process=True)` welds shared corners.

## Deliverables

- `hexdio/geometry/builder.py::assemble_mesh(project) -> trimesh.Trimesh`.

## Verification

- **Automated** (`tests/geometry/test_assembly.py`):
  - For a 1×1, 2×2, 5×5 (flat and mixed-level) grid the assembled mesh has:
    - `mesh.is_watertight is True`,
    - `mesh.is_winding_consistent is True`,
    - exactly **one** connected component (`mesh.body_count == 1` / `split()` length 1),
    - `mesh.volume > 0`.
  - `min Z == 0` (or document that translation to z=0 happens in Phase 3 export).
  - 50×50 assembles in < 1 s and yields a watertight mesh.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes. — `uv run pytest tests/geometry/test_assembly.py` green (7 passed):
      1×1/2×2/5×5 flat & mixed all watertight, winding-consistent, `body_count == 1`, `volume > 0`,
      `min Z == 0`; 50×50 builds in ~20 ms with ~86k triangles.
      (Added `scipy` as a runtime dep — required by trimesh for `body_count`/connectivity.)
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-2/`.
