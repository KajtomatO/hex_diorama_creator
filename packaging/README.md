# Packaging — Hex Diorama Creator

Builds a self-contained Windows app from the locked environment.

## Prerequisites

- The uv-managed env with dev extras (PyInstaller lives in the `dev` group):

  ```powershell
  uv sync --extra dev
  ```

## Build (one-dir, recommended for first runs)

```powershell
uv run pyinstaller HexDioramaCreator.spec
```

Output: `dist/HexDioramaCreator/HexDioramaCreator.exe` plus its dependency folder.
Run it directly:

```powershell
dist/HexDioramaCreator/HexDioramaCreator.exe
```

Running inside `uv run` ensures PyInstaller resolves to exactly the dependencies in
`uv.lock`, so the bundle matches what was tested.

## Why a spec (not a bare `pyinstaller hexdio.app`)

VTK / PyVista / PySide6 load data files and submodules dynamically that PyInstaller's
static analysis misses, producing an exe that crashes on launch with missing-DLL or
missing-data errors. [`HexDioramaCreator.spec`](../HexDioramaCreator.spec) `collect_all`s
those packages and adds the VTK/Qt OpenGL hidden imports. If the clean-machine smoke
test (Phase 8 Step 3) surfaces more missing modules, add them to `_hidden` in the spec.

## One-file release build

The spec has a commented one-file `EXE(...)` block. Swap it in (and drop `COLLECT`)
to produce a single `dist/HexDioramaCreator.exe`. One-file is slower to start (it
unpacks to a temp dir) but is a single artifact for release.

## Notes

- `build/` and `dist/` are git-ignored; the `.spec` is committed.
- The packaged app needs a GPU/OpenGL on the target machine for the 3D viewport — the
  same requirement as running from source.
