# Phase 0 · Step 2 — Dependencies & Environment

- **Phase:** 0 — Project Scaffolding & Tooling
- **Step:** 2
- **Status:** Done
- **Depends on:** phase-0-step-1
- **Architecture refs:** "Technology choices".

## Goal

Make the project installable with pinned, reproducible dependencies in a `uv`-managed Python 3.12
virtual environment, with a committed `uv.lock`.

## Context

Tooling (from ARCHITECTURE.md "Technology choices"): **`uv` (Astral)** is the primary environment
& dependency manager — it provisions the Python 3.12 toolchain, creates the venv, resolves the
PEP 621 `pyproject.toml`, and pins everything in `uv.lock`. A `pip`-installable `requirements.txt`
is exported from the lock as a fallback.

Required runtime libraries (from ARCHITECTURE.md "Technology choices"):

- `PySide6` (Qt GUI)
- `pyvista` + `pyvistaqt` (3D viewport embedded in Qt)
- `trimesh` + `numpy` (geometry + STL)
- `manifold3d` (optional boolean-union fallback / validation)

Dev/build libraries: `pytest`, `ruff` (lint + format), `pyinstaller`.

`uv.lock` provides the byte-for-byte reproducible env that mitigates the PyInstaller/VTK packaging
risk noted in the architecture's Risks table.

## Tasks

- [x] Create `pyproject.toml` (PEP 621) declaring:
  - `requires-python = ">=3.12,<3.13"`,
  - `[project] dependencies` = runtime libs above (lower-bound floors; exact pins in `uv.lock`),
  - `[project.optional-dependencies] dev` = pytest/ruff/pyinstaller,
  - `[project.scripts] hexdio = "hexdio.app:main"`,
  - a `src/` layout build config (setuptools `[tool.setuptools.packages.find] where = ["src"]`),
  - `[tool.uv]` not needed — uv defaults are sufficient.
- [x] Provision the toolchain and lock the environment:
  - `uv python install 3.12` (installed CPython 3.12.11),
  - `uv sync --extra dev` (created `.venv`, resolved 51 pkgs, installed 50, wrote `uv.lock`).
- [x] Commit `uv.lock` alongside `pyproject.toml` for reproducible builds.
- [x] Export the pip fallback: `uv export --format requirements-txt --all-extras > requirements.txt`.
- [x] Document the `uv` workflow in a short `README` note or `CONTRIBUTING` snippet:
      `uv python install 3.12` then `uv sync --extra dev` then `uv run hexdio`
      (with the `pip install -r requirements.txt` fallback noted for environments without uv).

## Deliverables

- `pyproject.toml` with pinned deps and the `hexdio` console script.
- Committed `uv.lock` and exported `requirements.txt` (pip fallback).
- Documented `uv` environment setup.

## Verification

- **Automated / repeatable (observed results):**
  - ✅ `uv sync --extra dev` completes with no resolver/conflict errors (50 packages installed).
  - ✅ `uv run python -c "import PySide6, pyvista, pyvistaqt, trimesh, numpy"` prints
    `all runtime imports OK`.
  - ✅ `uv run hexdio` prints the banner and exits 0.
  - ✅ `uv pip check` reports "All installed packages are compatible" (run with `VIRTUAL_ENV`
    unset so uv targets `.venv`, not a stray interpreter).
  - ◻ (Fallback) `requirements.txt` was exported and validated by uv's own resolution; a full bare
    `pip install -r requirements.txt` was not re-run (redundant large download).

> Env note: `uv` is installed at `C:\Users\<user>\.local\bin` (add to PATH). VTK's native binaries
> are unsigned and can be blocked by Windows Application Control on locked-down machines — see the
> Phase 7 viewport prerequisites if `import pyvista` ever fails with an Application-Control error.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes.
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-0/`.
