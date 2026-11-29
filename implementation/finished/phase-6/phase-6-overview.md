# Phase 6 — GUI Shell (PySide6)

## Goal

Build the top-level window and all non-3D UI: menu/toolbar, New/Open/Save/Save As/Export actions,
Project Settings panel (live params, read-only grid), tool palette, color picker, status bar, and
unsaved-changes handling. Wire file actions to Persistence (Phase 4) and STL export (Phase 3), and
edits to the Editing Engine (Phase 5). The 3D viewport is a placeholder here; Phase 7 fills it.

## Steps

1. `phase-6-step-1-main-window-skeleton.md` — main window, menu, toolbar, docks, viewport placeholder.
2. `phase-6-step-2-file-actions-and-dirty.md` — New/Open/Save/Save As/Export + dirty marker + prompts.
3. `phase-6-step-3-settings-panel.md` — live parameter editing (read-only grid) via `ChangeParameter`.
4. `phase-6-step-4-tool-palette-and-color.md` — Raise/Lower, Paint, Select tools + color palette/picker.
5. `phase-6-step-5-status-bar-and-qsettings.md` — status bar readouts + window state & recent files.

## Manual Verification (phase exit)

- [ ] App launches (`hexdio` / `python -m hexdio.app`) showing the window with all docks/toolbars.
- [ ] New Project dialog creates a project (grid size set once, then read-only).
- [ ] Save / Save As writes a `.hexdio`; Open loads it back; title bar shows the dirty `*` correctly;
      closing with unsaved changes prompts.
- [ ] Editing a parameter in the settings panel changes it (and is undoable via Ctrl+Z).
- [ ] Export produces an `.stl` (verified end-to-end again in Phase 8).
- [ ] Tool palette switches active tool; color picker sets the active color; status bar updates.
- [ ] Relaunch restores window geometry and recent-files list.

When all boxes pass, move this file and all phase-6 step files to `finished/phase-6/`.
