# Phase 2 — Geometry Builder (Model → Manifold Mesh)

> **AMENDED 2026-06-04 — geometry redesigned to a fused solid block.** After review the
> user clarified the intended geometry: **one contiguous solid block** where the hex pattern
> is a shallow **flat-bottom channel** carved around every hex's top edge (NOT separate inset
> prisms on a plate with deep grooves). Hexes are **fused** (shared full-hex walls); raised
> hexes form vertical cliffs. The implementation now does: **display mesh = per-hex solids
> concatenated** (fast, not watertight), **export mesh = manifold3d boolean union** (watertight).
> Coloring: only **top-cap** faces take the per-hex color; channels/walls/base use a configurable
> `groove_color`. Defaults changed to the subtle preset (groove 0.5×0.4 mm, plate 2.0 mm).
> The step docs below describe the original groove/prism construction and are kept as the
> historical record; see [../../../ARCHITECTURE.md](../../../ARCHITECTURE.md) "Geometry & Mesh
> Design" and `src/hexdio/geometry/{hexprism,builder}.py` for the current design.

## Goal

Deterministically convert a `Project` into 3D meshes via **direct analytic construction** (no
boolean unions): the export mesh (strictly watertight) and the display mesh (per-cell `hex_id`
and RGB). This is the domain heart — still headless, numpy + trimesh only, no Qt/VTK.

## Steps

1. `phase-2-step-1-hex-metrics-and-layout.md` — flat-top hex math + `(col,row) → world (x,y)`.
2. `phase-2-step-2-single-hex-prism.md` — inset top cap + side walls to groove floor.
3. `phase-2-step-3-grid-manifold-assembly.md` — groove web + base bottom + perimeter walls → one solid.
4. `phase-2-step-4-export-mesh-validation.md` — `build_export_mesh` + watertight/winding asserts.
5. `phase-2-step-5-display-mesh.md` — `build_display_mesh` with per-cell hex_id + rgb arrays.
6. `phase-2-step-6-incremental-rebuild.md` — rebuild only changed columns on level change.

## Manual Verification (phase exit)

- [x] `pytest tests/geometry` green; watertight/winding asserts hold for several grids
      (1×1, 5×5 flat, 5×5 with mixed levels, 50×50). — all `is_watertight` & `is_winding_consistent`,
      `body_count == 1`.
- [x] Export a sample `Project` to STL (use the temporary harness or Phase 3 once available) and
      open it in **PrusaSlicer** (or another viewer): mesh loads with **no errors/warnings**,
      grooves are visible between hexes even on a flat plate, raised hexes form clean cliff faces,
      the solid sits on the plate.
      — **machine proxy done**: a 5×5-mixed `build_export_mesh` exported to binary STL via trimesh
      (46 KB) reloads watertight / winding-consistent / single-body; the flat plate has vertices at
      the groove floor (z=4.5) confirming grooves; `min Z == 0`, `max Z == T`. The literal human
      visual inspection in PrusaSlicer is **recommended** but was not performed (no GUI in this
      environment).
- [x] Triangle count for 50×50 is in the expected 10⁴–10⁵ range and builds in well under a second.
      — 85,796 triangles, ~38 ms.
- [x] Display mesh exposes a `hex_id` per cell that round-trips to `(col,row)`. — verified.

When all boxes pass, move this file and all phase-2 step files to `finished/phase-2/`.
