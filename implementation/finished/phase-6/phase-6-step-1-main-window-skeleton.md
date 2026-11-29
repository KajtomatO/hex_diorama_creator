# Phase 6 · Step 1 — Main Window Skeleton

- **Phase:** 6 — GUI Shell
- **Step:** 1
- **Status:** Done
- **Depends on:** Phase 4 complete, Phase 5 complete
- **Architecture refs:** "GUI Shell"; "UI / UX Design" window layout.

## Goal

Create the PySide6 main window with menu bar, toolbar, left dock region, status bar, and a
placeholder central widget where the 3D viewport will live.

## Context

Layout (from ARCHITECTURE.md): left dock = tool palette + color palette + project settings +
read-only grid size; center = 3D viewport; top = menu+toolbar (New/Open/Save/Export/Undo/Redo);
bottom = status bar.

## Tasks

- [ ] Create `hexdio/ui/main_window.py::MainWindow(QMainWindow)`.
- [ ] Add menu bar (File, Edit, View, Help) and a toolbar with placeholder actions
      (New, Open, Save, Save As, Export, Undo, Redo) wired to no-op slots for now.
- [ ] Add a left `QDockWidget` (or fixed side panel container) with placeholder group boxes for
      Tools, Colors, Settings, Grid size.
- [ ] Add a central placeholder widget (`QLabel`/`QFrame` "viewport goes here").
- [ ] Add a status bar.
- [ ] Update `hexdio/app.py::main()` to create `QApplication`, show `MainWindow`, run the event loop.

## Deliverables

- `hexdio/ui/main_window.py::MainWindow`
- Updated `app.py` entry point.

## Verification

- **Automated** (`tests/ui/test_main_window.py`, `pytest-qt` / offscreen `QT_QPA_PLATFORM=offscreen`):
  - `MainWindow` constructs without error; expected actions exist by objectName/text;
    dock and central widget are present.
- **Manual:** `hexdio` launches and shows the window with menus, toolbar, left panel, status bar.

## Verification — observed

- Automated `tests/ui/test_main_window.py` passes (5 tests): `MainWindow` constructs offscreen,
  all expected actions exist by objectName, File/Edit/View/Help menus, the three left docks,
  central `viewportContainer`, and the status bar are present.
- `tests/test_smoke.py` updated: `main()` now runs the Qt event loop (blocking), so the smoke
  test builds `MainWindow` headlessly instead of calling `main()`.
- Manual GUI launch (`hexdio`) to be confirmed by the user.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes (automated; manual launch pending user).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-6/`.
