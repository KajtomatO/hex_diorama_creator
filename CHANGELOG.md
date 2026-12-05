# Changelog

All notable changes to Hex Diorama Creator are documented here. This project follows
[Semantic Versioning](https://semver.org/).

## [2.0.0] — unreleased

Rewritten as a browser app; the Python desktop app is removed.

### Changed

- Runs in the browser (Chromium, Firefox) with no installation and no server-side state: Vite,
  TypeScript, Preact, three.js, and manifold-3d (WebAssembly) for the watertight STL union.
- Published on GitHub Pages (release and `/beta/` sites); tests run on GitHub for every push.
- Projects open from a file and save as a download; the browser keeps an autosave and the last
  8 projects (File → Open Recent).
- `.hexdio` files are unchanged (format version 2); version 1 files still migrate on load.
- The colored 3MF is written in PrusaSlicer's own layout (one volume per color, each on an
  extruder), not as core-spec base materials as 1.1.0 described; zero-area triangles are left out.

### Fixed

- Importing colors from a 3MF no longer deletes colors that the file and the palette share, also
  when the same file is imported twice; re-imports re-pin colors to the new file's extruder slots,
  and undoing an import also restores the previous printer template.
- Edits that change nothing no longer add an undo step or mark the project modified.
- Damaged project files are refused or repaired with a warning instead of crashing or being
  read wrongly (see `docs/PLAN.md`, D17).
- The app starts with the Raise / Lower tool and only switches to Paint when you pick a color.
- Camera presets fit the whole model; changing a setting keeps the camera.

## [1.1.0] — unreleased

Palette-based color, with colored 3MF export and import.

### Added

- **Editable color palette** — colors are now an ordered, named palette that hexes
  reference (not raw RGB). Add / remove / recolor / rename / reorder colors; editing a
  color repaints every hex using it; removing one sends its hexes to the default
  (first) color. The palette is never empty. Faces, walls, and the groove color are all
  palette-driven, and a "Paint walls" toggle targets the outer walls.
- **Colored 3MF export** (`Export 3MF (color)…`) — writes core-spec base materials
  (one per color) so slicers map each color to a filament/extruder. Material order is
  imported-colors-first (pinned to their source slots), then the rest in palette order,
  so a painted hex prints on the expected extruder. STL export is unchanged.
- **Import colors from 3MF** — pulls a slicer file's filament/extruder colors (incl.
  PrusaSlicer/Bambu/Orca project configs and core base materials) into the palette,
  badged as imported; keeps colors in use, replaces unused ones.

### Changed

- `.hexdio` files are now **format version 2** (palette + references). Version 1
  (raw-RGB) files are auto-migrated on load.

## [1.0.0] — unreleased

First feature-complete release: design hex-based, BattleTech-inspired terrain and
export watertight, slicer-ready STL.

### Added

- **Domain model** — immutable grid, live-editable physical parameters (mm), dense
  per-hex levels and colors, with validation and framework-free change events.
- **Geometry builder** — fused solid-block design with shallow top-edge channels;
  fast unwelded display mesh + watertight `manifold3d` union for export; incremental
  rebuild on level/color changes.
- **STL exporter** — binary STL, Z-up, translated to min Z = 0, asserted watertight
  and winding-consistent before writing. Colors are never exported.
- **Project persistence** — human-readable `.hexdio` JSON, defensive load with repair
  warnings.
- **Editing engine** — `QUndoStack`-backed undo/redo, selection set, and stroke
  coalescing; parameter edits merge into a single undo step.
- **GUI shell (PySide6)** — menus/toolbar, New/Open/Save/Save As/Export, live Project
  Settings panel (with BattleTech scale hint), tool palette, color palette, status
  bar, unsaved-changes guard, QSettings window state + recent files.
- **3D viewport (PyVista/VTK)** — live colored render; hover highlight; click/drag
  raise-lower and paint strokes (one undo per stroke); box/multi-select with group
  ops; per-hex color rendering with incremental swap. Mouse model: left/right = tool,
  Shift+left = orbit, Ctrl+left = pan, Ctrl+Shift+left = spin, middle = pan,
  wheel = zoom.
- **Packaging** — PyInstaller spec bundling the VTK/PySide6 stack for a Windows build.

### Notes

- Multi-color (3MF) export is intentionally deferred post-v1; the model is already
  color-ready for a clean later add.
