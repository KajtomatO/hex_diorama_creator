# Phase 0 · Step 3 — Test & Quality Tooling

- **Phase:** 0 — Project Scaffolding & Tooling
- **Step:** 3
- **Status:** Done
- **Depends on:** phase-0-step-2
- **Architecture refs:** Layering rules ("headless tests"), Risks table.

## Goal

Configure pytest and linting/formatting so every later step has a place to add tests and a
consistent style gate.

## Context

Domain/geometry/io/editing must be testable **headless** (no display). Configure pytest to find
`tests/` and the `src/` layout. Ruff enforces style — both linting (`ruff check`) and formatting
(`ruff format`, a black-compatible formatter), so a single tool covers both.

## Tasks

- [x] Add pytest config (in `pyproject.toml` `[tool.pytest.ini_options]`): `testpaths = ["tests"]`,
      `pythonpath = ["src"]` (or rely on the editable install).
- [x] Add `[tool.ruff]` config (line length 100, target-version py312) covering both lint rules
      (`[tool.ruff.lint]` select E/W/F/I/UP/B) and the formatter (`[tool.ruff.format]`).
- [x] Write `tests/test_smoke.py` asserting `hexdio.__version__` is a non-empty string and that
      `hexdio.app.main()` returns 0.
- [x] (Optional) add a `Makefile`/`tasks.ps1` or document the commands: `pytest`, `ruff check .`,
      `ruff format --check .`. — added `tasks.ps1`.
- [x] (Optional) add a CI workflow stub (`.github/workflows/ci.yml`) running install + lint + test.
      — added (uses `astral-sh/setup-uv`).

## Deliverables

- pytest / ruff (lint + format) configuration.
- `tests/test_smoke.py` (first passing test).

## Verification

- **Automated (observed results):**
  - ✅ `uv run pytest` — `2 passed` (collects `tests/test_smoke.py`), 0 failed.
  - ✅ `uv run ruff check .` — "All checks passed!", exit 0.
  - ✅ `uv run ruff format --check .` — "10 files already formatted", exit 0.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes.
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-0/`.
