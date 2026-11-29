# Phase 2 · Step 1 — Hex Metrics & Layout

- **Phase:** 2 — Geometry Builder
- **Step:** 1
- **Status:** Done
- **Depends on:** Phase 1 complete
- **Architecture refs:** "Geometry & Mesh Design" → Hex metrics, Coordinate system & origin.

## Goal

Implement the flat-top hex metric formulas and the `(col,row) → world (x,y)` mapping that drives
all spacing, centered on the XY origin.

## Context

Let `W = hex_width_mm` (flat-to-flat), default 8.

- Apothem `a = W/2`.
- Circumradius `R = W/√3`.
- Point-to-point width `2R`; flat-to-flat height `W`.
- **Column spacing** (x between adjacent columns): `1.5·R = (√3/2)·W` ≈ 6.928 for W=8.
- **Row spacing** (y between centers in a column): `W`.
- Adjacent columns offset vertically by `W/2` (flat-top offset layout).
- Grid centered on XY origin for pleasant orbiting.

> Confirm the flat-top vertex angles: flat-top hex vertices at 0°,60°,...,300° produce flat
> left/right walls; double-check against the reference plate orientation.

## Tasks

- [x] Create `hexdio/geometry/hexmath.py`.
- [x] `hex_metrics(params) -> {a, R, col_spacing, row_spacing, ...}` derived from `hex_width_mm`.
      — returns a frozen `HexMetrics` dataclass (`a`, `R`, `col_spacing`, `row_spacing`).
- [x] `cell_center(col, row, params, grid) -> (x, y)` applying column spacing, row spacing,
      odd-column `W/2` offset, and centering offset so the grid straddles the origin.
- [x] `hex_corner_offsets(R) -> np.ndarray[6,2]` for the 6 flat-top vertices (relative to center),
      with an `inset` variant that shrinks by `groove_width_mm/2` per edge.
      — `hex_corner_offsets(R, inset_mm=...)`; pass `groove_width_mm/2` for the groove inset.
- [x] Vectorized helper `all_cell_centers(params, grid) -> np.ndarray[(cols*rows),2]`.
      — ordered `hex_id = col*rows + row`.

## Deliverables

- `hexdio/geometry/hexmath.py` with the functions above.

## Verification

- **Automated** (`tests/geometry/test_hexmath.py`):
  - For W=8: `a==4.0`, `R≈4.6188`, `col_spacing≈6.9282`, `row_spacing==8.0` (within tolerance).
  - Adjacent-column centers differ in y by `W/2`.
  - The 6 corner offsets lie on a circle of radius `R`; inset corners lie inside by ~`groove_width/2`.
  - Grid centroid of `all_cell_centers` is ≈ (0,0).

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes. — `uv run pytest tests/geometry/test_hexmath.py` green (9 passed).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-2/`.
