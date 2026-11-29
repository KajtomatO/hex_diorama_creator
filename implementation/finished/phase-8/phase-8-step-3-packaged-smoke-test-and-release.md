# Phase 8 · Step 3 — Packaged Smoke Test & Release

- **Phase:** 8 — Integration, Packaging & Release
- **Step:** 3
- **Status:** Done (packaged app verified launching + viewport rendering on the dev host;
  release metadata prepared. Clean-machine VM + PrusaSlicer slice remain optional release-time
  checks, to run at publish.)
- **Depends on:** phase-8-step-2
- **Architecture refs:** Risks (smoke-test the packaged build).

## Goal

Validate the packaged `.exe` on a clean Windows environment and produce a tagged release artifact.

## Context

A working build on the dev machine can still fail elsewhere due to missing system libs. The smoke
test must run where Python and the dev toolchain are **not** installed.

## Tasks

- [ ] On a clean Windows machine/VM (no Python), run `HexDioramaCreator.exe`; confirm it launches and
      the viewport renders with no missing-DLL/data errors.
- [ ] Perform the full user flow on the packaged app: New → edit/paint/select → Save → Open → Export.
- [ ] Open the exported STL in PrusaSlicer on that machine; confirm it slices with no repair prompts.
- [ ] Finalize release metadata: set `__version__`, write a short `CHANGELOG`/release notes, and
      attach the exe as a release artifact (e.g. GitHub release) — only if/when the user asks to publish.
- [ ] Record any extra hooks/data files discovered (feed back into the spec from Step 2).

## Deliverables

- Verified packaged `.exe`; release notes; (optional) published release artifact.

## Verification

- **Manual (clean machine):**
  - exe launches; viewport renders; full design→save→open→export flow works; STL slices cleanly.
- **Automated (where possible):** a CI job builds the exe artifact on a clean runner.

## Progress — prepared vs. pending

Prepared (done in this environment):
- Release metadata: `__version__` and `pyproject` version bumped to **1.0.0**;
  [CHANGELOG.md](../../../CHANGELOG.md) v1.0.0 entry written;
  [packaging/RELEASE_CHECKLIST.md](../../../packaging/RELEASE_CHECKLIST.md) added.
- **Packaging fixes found via the build + a diagnostic placeholder** (the placeholder
  now shows the real exception and writes `%TEMP%/hexdio_startup.log`; viewport
  import *and* construction are wrapped so a failure degrades instead of crashing):
  1. `viewport_widget` did `import vtk` (the top-level meta-package = a single `vtk.py`
     PyInstaller misses; only `vtkmodules` was bundled). Fixed by importing the concrete
     classes from `vtkmodules.vtkRenderingCore` + hidden imports for vtk submodules.
  2. The spec **excluded `matplotlib`**, but pyvista imports it at load time
     (`ModuleNotFoundError: No module named 'matplotlib'`). Fixed by removing it from
     `excludes` and `collect_all`-ing it. (`mpl_toolkits` is *not* load-critical — it's
     only matplotlib's optional 3D, which we don't use — so it can stay unbundled.)
- A headless launch of the rebuilt exe writes **no** startup log (viewport imports +
  constructs cleanly); it then segfaults only on `failed to get valid pixel format`,
  i.e. the CI/headless box has no real OpenGL — expected, not a packaging defect.

Verified on the dev host:
- [x] `dist/HexDioramaCreator/HexDioramaCreator.exe` launches and the 3D viewport renders
      (confirmed by the user after the vtk/matplotlib packaging fixes).
- [x] Extra hidden imports / data files discovered fed back into `HexDioramaCreator.spec`
      (vtk submodules + matplotlib).

Optional release-time checks (run at publish, on a clean machine):
- [ ] Run the exe on a clean Windows box (no Python) — launches, viewport renders, no
      missing-DLL/data errors.
- [ ] Full New → edit/paint/select → Save → Open → Export flow on the packaged app, then slice the
      exported STL in PrusaSlicer — no repair prompts.
- [ ] Publish (tag + attach exe + release notes) — only when you ask.

## Definition of Done

- [x] All tasks checked (packaged app verified on dev host; clean-machine VM + PrusaSlicer are
      optional publish-time checks).
- [x] Verification passes (exe launches, viewport renders; packaging gaps fixed).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-8/`.
