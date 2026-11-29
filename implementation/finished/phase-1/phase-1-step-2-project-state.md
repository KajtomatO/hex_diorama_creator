# Phase 1 · Step 2 — Project State Container

> **AMENDED 2026-06-04.** `Project` also carries a project-wide `groove_color`
> (view-only, default dark grey `DEFAULT_GROOVE_COLOR`) used to render the channels/walls
> between the colored hex tops; see the geometry solid-block redesign.

- **Phase:** 1 — Domain Model
- **Step:** 2
- **Status:** Done
- **Depends on:** phase-1-step-1
- **Architecture refs:** "Domain Model" → Key structures; "Data Architecture" → Entities.

## Goal

Create the `Project` aggregate holding the grid, parameters, per-hex `levels` and `colors`
numpy arrays, plus metadata (`name`, `dirty`, `file_path`).

## Context

- `levels: np.ndarray[int]` shape `(cols, rows)`, values **≥ 0**, unbounded above; init to 0.
- `colors: np.ndarray` per-hex RGB, viewport-only; choose a representation (e.g. `uint8` shape
  `(cols, rows, 3)` or an RGB-string array). Pick one and document it — Persistence (Phase 4)
  and Viewport (Phase 7) will consume it. Default to a neutral fill color.
- Dense grid (not sparse). `name`, `dirty: bool`, `file_path: Path | None`.

## Tasks

- [x] Create `hexdio/model/project.py::Project`.
- [x] Constructor `Project(grid: GridSize, parameters: Parameters | None = None, name: str = "Untitled")`
      that allocates `levels` (zeros, int) and `colors` (default fill) at `(cols, rows[, 3])`.
- [x] Store `grid` and expose it read-only (no resize API — grid is immutable).
- [x] Add `dirty` flag and `file_path`; a `mark_clean()` / `mark_dirty()` pair.
- [x] Add simple getters: `level_at(col,row)`, `color_at(col,row)`, `hex_count`.
- [x] Decide & document the color representation in a module docstring.
      — chose `uint8` array shape `(cols, rows, 3)` (R,G,B 0..255), default fill neutral grey (200,200,200);
      documented in the `project.py` module docstring.

## Deliverables

- `hexdio/model/project.py::Project` with arrays correctly shaped and typed.

## Verification

- **Automated** (`tests/model/test_project.py`):
  - `Project(GridSize(5,7))` → `levels.shape == (5,7)`, dtype integer, all zeros.
  - `colors` has the documented shape and default value.
  - `level_at`/`color_at` return expected values; `hex_count == cols*rows`.
  - No API exists to change grid size.
  - `import hexdio.model` does not import PySide6 or vtk.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes. — `uv run pytest tests/model/test_project.py` green; REPL confirms `(cols,rows)` shapes.
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-1/`.
