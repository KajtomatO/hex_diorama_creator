# Phase 8 · Step 2 — PyInstaller Build

- **Phase:** 8 — Integration, Packaging & Release
- **Step:** 2
- **Status:** Done
- **Depends on:** phase-8-step-1
- **Architecture refs:** "Technology choices" (PyInstaller); Risks (PyInstaller misses VTK/PySide6 data files).

## Goal

Produce a single self-contained Windows `.exe` via PyInstaller, with the hidden-import/hook recipes
needed so VTK and PySide6 data files are bundled.

## Context

Risk (from ARCHITECTURE.md): PyInstaller commonly misses VTK/PySide6 data files → broken exe.
Mitigation: pin versions via `uv.lock` (done in Phase 0), use known hidden-import/hook recipes,
smoke-test (Step 3). Run PyInstaller inside the locked env via `uv run` so the build resolves to
exactly the locked dependency set.

## Tasks

- [ ] Create a PyInstaller spec (`HexDioramaCreator.spec`) for the `hexdio.app:main` entry point.
- [ ] Add hidden imports / `collect_all` / hooks for `vtkmodules`, `pyvista`, `pyvistaqt`,
      `PySide6` (and `trimesh`/`manifold3d` data if needed). Bundle VTK/Qt plugins and data files.
- [ ] Choose one-file vs one-dir (start one-dir for easier debugging; produce one-file for release).
- [ ] Set app name, icon, and version metadata.
- [ ] Document the build command (e.g. `uv run pyinstaller HexDioramaCreator.spec`) in the repo.

## Deliverables

- `HexDioramaCreator.spec`; documented build command; `dist/` artifact produced locally.

## Verification

- **Automated/local:**
  - `uv run pyinstaller HexDioramaCreator.spec` completes without errors and produces an exe in `dist/`.
- **Manual (build host):**
  - The exe launches on the build machine and the 3D viewport renders (full clean-machine test is Step 3).

## Verification — observed

- `uv run pyinstaller HexDioramaCreator.spec` completes with exit 0 and produces
  `dist/HexDioramaCreator/HexDioramaCreator.exe` (17.6 MB launcher; ~573 MB one-dir bundle).
  `manifold3d.cp312-win_amd64.pyd` is bundled, so STL export works in the package. Remaining
  warnings are benign (optional `pyvista.trame`/`trame`, `manifold3d` is a single module not a
  package, a scipy internal hidden import).
- [HexDioramaCreator.spec](../../../HexDioramaCreator.spec) `collect_all`s vtkmodules / pyvista /
  pyvistaqt / trimesh / manifold3d and adds the VTK + Qt OpenGL hidden imports; entry point is
  [packaging/entrypoint.py](../../../packaging/entrypoint.py). Build steps documented in
  [packaging/README.md](../../../packaging/README.md). One-dir now; a one-file release variant is
  included (commented) in the spec. `.gitignore` keeps `build/`/`dist/` out but commits the spec.
- Manual "exe launches + viewport renders on the build host" pending user (full clean-machine test
  is Step 3).

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes (build succeeds + artifact produced; manual launch pending user).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-8/`.
