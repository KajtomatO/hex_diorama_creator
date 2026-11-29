# Phase 3 · Step 1 — STL Export

- **Phase:** 3 — STL Exporter
- **Step:** 1
- **Status:** Done
- **Depends on:** Phase 2 complete
- **Architecture refs:** "STL Exporter"; Decision: Binary STL, mm, Z-up, min Z=0.

## Goal

Implement `export_stl(model, path)` that builds the export mesh and writes a binary STL ready for
slicers, with watertight/winding assertions surfaced as clear errors.

## Context

- Use `trimesh.export(..., file_type='stl')` (binary STL).
- Guarantees: units = mm; Z-up; geometry translated so `min Z = 0`; assert `mesh.is_watertight`
  and `mesh.is_winding_consistent` **before** writing, with a clear error otherwise.
- Color is **not** exported (STL has no color).

## Tasks

- [x] Create `hexdio/io/stl_exporter.py::export_stl(model, path)`.
- [x] Build the mesh via `geometry.build_export_mesh(model)` (already validated + min Z=0).
      — wraps any `GeometryError` as `ExportError`.
- [x] Re-assert `is_watertight` / `is_winding_consistent`; raise an `ExportError` (define it) with a
      user-actionable message if they fail.
- [x] Write binary STL to `path` (ensure parent dir exists; accept `str | Path`).
- [x] Return the path (or mesh stats) for the UI status bar.
      — returns `ExportResult(path, triangle_count, volume_mm3, size_mm)`.

## Deliverables

- `hexdio/io/stl_exporter.py::export_stl`, `ExportError`.

## Verification

- **Automated** (`tests/io/test_stl.py`):
  - Export a flat 3×3 and a mixed-level grid to a temp file; reload with `trimesh.load` →
    `is_watertight`, `is_winding_consistent`, `min Z == 0`, units consistent with mm.
  - Reloaded volume ≈ source export-mesh volume (round-trip integrity).
  - File header indicates **binary** STL (not ASCII).
  - Forcing a non-watertight mesh raises `ExportError`.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes. — `uv run pytest tests/io/test_stl.py` green (7 passed): flat & mixed
      round-trip watertight/winding/min-Z=0, reloaded volume matches source, binary STL verified by
      exact file size (`84 + 50*tris`) and uint32 count, parent dirs created, non-watertight raises
      `ExportError`.
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-3/`.
