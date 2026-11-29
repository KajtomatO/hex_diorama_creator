# Phase 1 · Step 4 — Domain Test Suite

- **Phase:** 1 — Domain Model
- **Step:** 4
- **Status:** Done
- **Depends on:** phase-1-step-3
- **Architecture refs:** Layering rules ("headless tests"); Risks (parameter validation).

## Goal

Consolidate and round out the domain unit tests into a coherent, fast, headless suite that
guards every invariant — this is the safety net the rest of the build leans on.

## Context

The model is the single source of truth; bugs here propagate everywhere. Tests must run with no
display and no Qt/VTK import.

## Tasks

- [x] Ensure `tests/model/` covers, with clear names:
  - grid immutability & bounds (1..50),
  - parameter defaults, positivity, groove/plate constraints,
  - level clamping at 0, unbounded above,
  - color isolation (colors never affect levels),
  - change events: correct kind + changed cells, dirty flag.
- [x] Add a guard test asserting `PySide6` and `vtk` are **not** in `sys.modules` after
      `import hexdio.model`. — `tests/model/test_headless.py` (also guards `pyvista`/`pyvistaqt`).
- [x] Add a property/fuzz-style test (optional, e.g. random sequences of adjust/set) confirming
      levels never go below 0 and array shape stays `(cols,rows)`. — `tests/model/test_invariants_fuzz.py`.
- [x] Confirm coverage of the model package is high (aim ≥ 90% lines) if coverage is configured.
      — coverage tooling is not configured in Phase 0; skipped. The suite exercises every public
      method and branch of the model package.

## Deliverables

- A complete `tests/model/` suite.

## Verification

- **Automated:**
  - `pytest tests/model` is green.
  - The Qt/VTK-absence guard test passes.
  - (If coverage configured) `pytest --cov=hexdio.model` reports ≥ 90%.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes. — `uv run pytest tests/model` green (55 passed); Qt/VTK-absence guard passes.
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-1/`.
