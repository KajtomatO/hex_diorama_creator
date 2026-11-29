# Phase 1 — Domain Model (Core)

## Goal

Build the authoritative, framework-free project state and its invariants: grid, parameters,
per-hex levels and colors, mutators, validation, and change notifications. No Qt, no VTK,
fully headless-testable. This is the single source of truth the whole app derives from.

## Steps

1. `phase-1-step-1-gridsize-and-parameters.md` — `GridSize` + `Parameters` dataclasses + validation.
2. `phase-1-step-2-project-state.md` — `Project` container: levels/colors numpy arrays, name, dirty, file_path.
3. `phase-1-step-3-mutators-and-events.md` — `set_level`, `adjust_level`, `set_color`, `set_parameter` + change events.
4. `phase-1-step-4-domain-tests.md` — exhaustive headless unit tests for invariants and events.

## Manual Verification (phase exit)

- [x] `pytest tests/model` is green and covers: level clamp at 0, immutable grid size,
      parameter constraints (groove width < hex width, groove depth < plate thickness, positive dims).
      — `uv run pytest tests/model` → 55 passed.
- [x] Open a Python REPL, build a `Project(GridSize(5,5))`, adjust some levels and colors,
      and confirm the numpy arrays have shape `(cols, rows)` and the expected values.
      — confirmed: `levels.shape == (5,5)`, `colors.shape == (5,5,3)`, `level_at`/`color_at` as set.
- [x] Confirm `import hexdio.model` pulls in **no** Qt or VTK (e.g. `PySide6` / `vtk` absent from
      `sys.modules` after importing the model package). — confirmed (none present); guarded by
      `tests/model/test_headless.py`.
- [x] Change events fire with the correct changed-cell info when a mutator runs. — verified in
      `tests/model/test_mutators.py`.

When all boxes pass, move this file and all phase-1 step files to `finished/phase-1/`.
