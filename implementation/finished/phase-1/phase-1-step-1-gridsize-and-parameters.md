# Phase 1 · Step 1 — GridSize & Parameters

- **Phase:** 1 — Domain Model
- **Step:** 1
- **Status:** Done
- **Depends on:** Phase 0 complete
- **Architecture refs:** "Domain Model" → Key structures; "Validation"; "Geometry & Mesh Design" defaults.

## Goal

Define the immutable `GridSize` and the editable `Parameters` value objects with full validation.

## Context

From ARCHITECTURE.md:

- `GridSize(cols, rows)` — set at creation, **immutable**. Max target 50×50; cols/rows ≥ 1.
- `Parameters` fields and defaults:
  - `hex_width_mm` (flat-to-flat) default **8.0**
  - `hex_height_mm` (per-level rise) default **5.5**
  - `plate_min_thickness_mm` default **5.0**
  - `groove_width_mm` default **0.6**
  - `groove_depth_mm` default **0.5**
- Validation rules:
  - all physical dimensions **> 0**,
  - `groove_width_mm < hex_width_mm`,
  - `groove_depth_mm < plate_min_thickness_mm` (plate stays solid).

## Tasks

- [x] In `hexdio/model/`, create `grid.py` with a frozen `GridSize` dataclass
      (`cols: int`, `rows: int`) validating `1 <= cols,rows <= 50` (raise on violation).
- [x] Create `parameters.py` with a `Parameters` dataclass (the 5 floats + defaults) and a
      `validate()` method (or `__post_init__`) enforcing the rules above, raising a clear
      `ValueError`/custom `ValidationError` with the offending field.
- [x] Provide a `with_changes(**kwargs) -> Parameters` helper that returns a validated copy
      (useful for the future `ChangeParameter` command).
- [x] Export both from `hexdio/model/__init__.py`.

## Deliverables

- `hexdio/model/grid.py::GridSize`
- `hexdio/model/parameters.py::Parameters`, `Parameters.validate()`, `Parameters.with_changes(...)`

## Verification

- **Automated** (`tests/model/test_parameters.py`, `test_grid.py`):
  - Defaults construct successfully and match the documented numbers.
  - `GridSize` rejects 0, negative, and >50 dims; rejects mutation (frozen).
  - `Parameters` rejects non-positive dims, `groove_width >= hex_width`,
    `groove_depth >= plate_min_thickness`, each with a message naming the field.
  - `with_changes(groove_width_mm=0.7)` on a default validates and returns a new object.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes. — `uv run pytest tests/model/test_grid.py tests/model/test_parameters.py` green.
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-1/`.
