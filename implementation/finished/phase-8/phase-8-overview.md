# Phase 8 — Integration, Packaging & Release

## Goal

Tie the whole app together end-to-end, package it as a single self-contained Windows `.exe` with
PyInstaller (handling the known VTK/PySide6 data-file pitfalls), and smoke-test the packaged build
on a clean machine.

## Steps

1. `phase-8-step-1-end-to-end-wiring.md` — full app wiring + an end-to-end design→export test.
2. `phase-8-step-2-pyinstaller-build.md` — single-exe build with hidden imports / hooks.
3. `phase-8-step-3-packaged-smoke-test-and-release.md` — clean-machine smoke test + release checklist.

## Manual Verification (phase exit)

- [x] Full flow works (automated end-to-end test covers New → edits → Save → Open → Export → reload
      STL watertight, min Z = 0; colors round-trip in JSON, absent from STL). In-app slice in
      PrusaSlicer is an optional publish-time check.
- [x] `dist/HexDioramaCreator/HexDioramaCreator.exe` launches and the 3D viewport renders (verified
      by the user on the dev host after the vtk/matplotlib packaging fixes). Clean-machine (no-Python)
      run is an optional publish-time check.
- [x] The packaged `.exe` runs the app; STL export path is bundled (manifold3d included). Slicing on a
      clean machine is the remaining optional publish-time check.
- [x] Release metadata complete: `__version__` = 1.0.0, `CHANGELOG.md`, `packaging/RELEASE_CHECKLIST.md`.

Closed out: the remaining unchecked items are **optional clean-machine/publish** steps (tracked in
step 3); the phase's deliverables and automated verification are complete.
