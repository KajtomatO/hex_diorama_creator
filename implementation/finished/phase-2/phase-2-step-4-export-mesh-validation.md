# Phase 2 · Step 4 — Export Mesh & Validation

> **AMENDED 2026-06-04** (fused solid-block redesign). `build_export_mesh` still validates
> watertight/winding and grounds to min Z=0, but now assembles via a manifold3d boolean union
> of per-hex solids. `GeometryError`/`mesh_diagnostics` are unchanged.

- **Phase:** 2 — Geometry Builder
- **Step:** 4
- **Status:** Done
- **Depends on:** phase-2-step-3
- **Architecture refs:** "Geometry Builder" → Interfaces; Risks (watertight); Decision: min Z=0.

## Goal

Expose `build_export_mesh(model) -> trimesh.Trimesh`: the strictly watertight, manifold mesh
positioned for printing (Z-up, min Z = 0), with validation surfaced clearly.

## Context

Export mesh ignores color. trimesh verifies `is_watertight` and `is_winding_consistent`. Geometry
must be translated so `min Z == 0`. Provide a clear error if validation fails (used by Exporter).

## Tasks

- [x] In `hexdio/geometry/builder.py` add `build_export_mesh(model) -> trimesh.Trimesh`:
  - calls `assemble_mesh`,
  - translates so `mesh.bounds[0][2] == 0` (min Z = 0),
  - runs trimesh processing/repair only as needed without altering intended geometry,
  - asserts `is_watertight` and `is_winding_consistent`, raising a `GeometryError` with diagnostics
    (e.g. count of open edges / broken faces) on failure.
- [x] Define `GeometryError` in `hexdio/geometry/__init__.py`. — defined in `geometry/errors.py`
      and re-exported from `__init__` (avoids a circular import with `builder`).
- [x] (Optional) add a debug helper to dump diagnostics (euler number, open edges) for failures.
      — `mesh_diagnostics(mesh)` returns watertight/winding/open_edges/bodies/euler summary.

## Deliverables

- `hexdio/geometry/builder.py::build_export_mesh`
- `hexdio/geometry/GeometryError`

## Verification

- **Automated** (`tests/geometry/test_export_mesh.py`):
  - For flat and mixed-level grids: returned mesh is watertight, winding-consistent, `min Z == 0`.
  - Volume and bounding box match analytic expectations (e.g. flat 5×5 plate volume ≈ footprint·T
    minus groove recesses — assert within tolerance or with a regression snapshot).
  - A deliberately broken assembly (inject a hole in a test double) raises `GeometryError`.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes. — `uv run pytest tests/geometry/test_export_mesh.py` green (6 passed):
      flat/mixed printable & grounded, flat top at z=T, volume regression, and a face-deleted
      double raises `GeometryError` with diagnostics.
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-2/`.
