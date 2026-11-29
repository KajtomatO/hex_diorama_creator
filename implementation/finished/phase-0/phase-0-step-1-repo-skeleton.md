# Phase 0 · Step 1 — Repository Skeleton

- **Phase:** 0 — Project Scaffolding & Tooling
- **Step:** 1
- **Status:** Done
- **Depends on:** —
- **Architecture refs:** "System Overview" (layered monolith), Components list.

## Goal

Create the Python package layout for `hexdio` with empty layer packages and a runnable
entry-point stub, matching the layering in the architecture.

## Context

Target layout from `guides/conventions.md`:

```
src/hexdio/
├── __init__.py        # exposes __version__
├── model/
├── geometry/
├── io/
├── editing/
├── ui/
│   └── viewport/
└── app.py             # entry point (stub for now)
tests/
```

Layering rule: Domain (`model`, `geometry`) imports no Qt/VTK. Keep packages empty but importable.

## Tasks

- [x] Create `src/hexdio/__init__.py` defining `__version__ = "0.0.0"`.
- [x] Create empty packages (`__init__.py`) for `model`, `geometry`, `io`, `editing`, `ui`,
      and `ui/viewport`.
- [x] Create `src/hexdio/app.py` with a `main()` that prints a banner / version and returns 0.
- [x] Create `tests/` with an `__init__.py` (or rely on rootdir config in step 3).
- [x] Add a `.gitignore` covering `__pycache__/`, `*.pyc`, `.venv/`, `build/`, `dist/`, `*.spec`,
      `.pytest_cache/`, `*.stl` (test artifacts). Note: **`uv.lock` is committed** (do not ignore it);
      uv stores its cache outside the repo, so no extra ignore entry is needed for it.

## Deliverables

- `src/hexdio/` package tree with the modules above.
- `src/hexdio/app.py::main() -> int`.
- `.gitignore`.

## Verification

- **Automated:**
  - `python -c "import hexdio; print(hexdio.__version__)"` prints `0.0.0`.
  - `python -c "import hexdio.model, hexdio.geometry, hexdio.io, hexdio.editing, hexdio.ui, hexdio.ui.viewport"`
    succeeds with no error (after step 2 makes the package installable, or via `PYTHONPATH=src`).
  - `python -m hexdio.app` (or the console script once defined) prints the banner and exits 0.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes.
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-0/`.
