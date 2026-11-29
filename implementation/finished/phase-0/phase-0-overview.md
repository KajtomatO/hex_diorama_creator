# Phase 0 — Project Scaffolding & Tooling

## Goal

Stand up an empty-but-runnable Python 3.12 project: package skeleton, pinned dependencies,
a working test runner, and basic quality tooling. No domain logic yet — just a foundation
the rest of the plan builds on.

## Steps

1. `phase-0-step-1-repo-skeleton.md` — package layout + entry point stub.
2. `phase-0-step-2-dependencies-and-env.md` — pyproject + `uv.lock`, uv-managed venv, pinned deps.
3. `phase-0-step-3-test-and-quality-tooling.md` — pytest + ruff (lint + format) config, first passing test.

## Manual Verification (phase exit)

Perform all of these on a clean checkout in a fresh virtual environment:

- [x] `uv run python --version` reports 3.12.x in the project venv. — Python 3.12.11.
- [x] Installing dependencies succeeds with no resolver errors
      (`uv sync --extra dev`; pip fallback: `pip install -r requirements.txt`). — 50 packages installed.
- [x] `uv run python -c "import hexdio; print(hexdio.__version__)"` prints a version with no import errors. — `0.0.0`.
- [x] `uv run pytest` runs and reports at least one passing test (the smoke test from step 3). — 2 passed.
- [x] `uv run ruff check .` (and `uv run ruff format --check .`) pass with no errors.
- [x] The source layout matches `guides/conventions.md` (empty `model/`, `geometry/`, `io/`,
      `editing/`, `ui/` packages exist). — all six layer packages present.

When all boxes pass, move this file and all phase-0 step files to `finished/phase-0/`.
