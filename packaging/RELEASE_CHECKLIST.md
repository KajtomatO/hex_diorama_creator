# Release checklist — Hex Diorama Creator

Run through this before tagging/publishing a release. Items marked **(manual)** need a
human on a real (and, where noted, clean) Windows machine.

## 1. Source is green

- [ ] `uv run ruff check src tests` and `uv run ruff format --check src tests` pass.
- [ ] `uv run pytest` is fully green (offscreen is fine for the headless suites).
- [ ] `__version__` in `src/hexdio/__init__.py` and `version` in `pyproject.toml` match
      the release, and `CHANGELOG.md` has an entry for it.

## 2. Full flow from source **(manual)**

- [ ] `uv run hexdio` launches; the New Project dialog appears.
- [ ] New → raise/lower + paint + box-select & group ops → Save `.hexdio`.
- [ ] Open the saved file back; title dirty `*` and undo/redo behave.
- [ ] Export `.stl`; open it in PrusaSlicer — **slices with no repair prompts**.
- [ ] Paint with several palette colors → `Export 3MF (color)…`; open the `.3mf` in
      PrusaSlicer — it sets up N filaments and each color maps to the right extruder; slices.
- [ ] `Import colors from 3MF…` on a slicer project file pulls its filament colors into
      the palette (badged), keeping colors already in use.

## 3. Build the package

- [ ] `uv sync --extra dev` then `uv run pyinstaller HexDioramaCreator.spec` completes
      with no errors and produces `dist/HexDioramaCreator/HexDioramaCreator.exe`.
- [ ] The exe launches on the build machine and the 3D viewport renders.

## 4. Clean-machine smoke test **(manual)**

- [ ] On a Windows machine/VM with **no Python and no dev toolchain**, run the exe:
      it launches with no missing-DLL/data errors and the viewport renders.
- [ ] Repeat the full New → edit → Save → Open → Export flow on the packaged app.
- [ ] Slice the exported STL in PrusaSlicer on that machine — no repair prompts.
- [ ] Record any extra hidden imports / data files discovered back into
      `HexDioramaCreator.spec`.

## 5. Publish (only when asked)

- [ ] Tag the release (`vX.Y.Z`).
- [ ] Attach the `.exe` (one-file release build) as the release artifact.
- [ ] Paste the `CHANGELOG.md` section as the release notes.
