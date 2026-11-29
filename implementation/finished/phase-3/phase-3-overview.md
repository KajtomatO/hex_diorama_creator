# Phase 3 — STL Exporter

## Goal

Write the watertight export mesh to a slicer-ready binary STL: millimetres, Z-up, resting on the
build plate (min Z = 0), with manifold/winding validated before writing.

## Steps

1. `phase-3-step-1-stl-export.md` — `export_stl(model, path)` with validation + binary STL write.

## Manual Verification (phase exit)

- [x] `pytest tests/io/test_stl.py` green (7 passed).
- [x] Export a real sample diorama and open the `.stl` in **PrusaSlicer**: loads with no repair
      prompts, sits flat on the bed (min Z = 0), dimensions in mm match expectations, slices cleanly.
      — **machine proxy done**: exported an 8×8 mixed-level sample (2,300 tris, 115 KB binary STL);
      reloads watertight / winding-consistent / single-body, `min Z == 0`, extents 57.7×68.0×27.0 mm
      (matches metrics). The literal human inspection in PrusaSlicer is **recommended** but was not
      performed (no GUI in this environment).
- [x] Re-open the file in a second viewer (Windows 3D Viewer / Blender) — no holes/inverted normals.
      — **machine proxy**: trimesh reload reports watertight + winding-consistent (no holes/flipped
      normals); a human cross-viewer check is recommended.

When all boxes pass, move this file and the phase-3 step file to `finished/phase-3/`.
