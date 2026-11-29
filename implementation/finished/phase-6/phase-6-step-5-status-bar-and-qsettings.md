# Phase 6 · Step 5 — Status Bar & QSettings

- **Phase:** 6 — GUI Shell
- **Step:** 5
- **Status:** Done
- **Depends on:** phase-6-step-4
- **Architecture refs:** "GUI Shell" (QSettings, status bar); "UI/UX" status bar contents.

## Goal

Populate the status bar (hovered hex `(col,row)`, level, total hexes, dirty `*`, optional total
height in mm) and persist window layout + recent files via `QSettings`.

## Context

- Status bar fields update from hover events (full hover wiring lands in Phase 7; expose the API now
  and feed it total-hex count + dirty immediately).
- `QSettings` stores window geometry/state and a recent-files list (architecture: "window layout &
  recent files").
- Risk mitigation: show informational **total stack height in mm** (no hard cap on levels).

## Tasks

- [ ] Create a status-bar controller exposing `set_hover(col,row,level)`, `set_hex_count(n)`,
      `set_dirty(bool)`, `set_total_height_mm(h)`.
- [ ] Save/restore `MainWindow` geometry + dock state on close/launch via `QSettings`.
- [ ] Maintain a recent-files list in the File menu (add on Open/Save As; cap length; clear-missing).
- [ ] Compute total height (max level · hex_height + plate thickness) for the readout.

## Deliverables

- Status-bar controller; QSettings persistence; recent-files menu.

## Verification

- **Automated** (`tests/ui/test_statusbar_settings.py`, offscreen):
  - Status setters update the visible labels.
  - QSettings round-trip: save geometry, recreate window, geometry restored (use a temp/in-memory
    QSettings scope).
  - Recent files updates on save/open and de-duplicates.
- **Manual:** hover readout works after Phase 7; relaunch restores layout & recent files.

## Verification — observed

- Automated `tests/ui/test_statusbar_settings.py` passes (5 tests): `set_hover`/`set_hex_count`/
  `set_total_height_mm`/`set_dirty` update their labels; `total_height_mm` = max level · hex height
  + plate thickness; QSettings geometry round-trips (persisted blob valid and reapplied on a new
  window); recent files de-duplicate, keep most-recent-first, and drop missing paths.
- `StatusBarController` exposes the setters; `MainWindow` feeds hex count + dirty immediately and
  total height on level/parameter changes. Hover wiring lands in Phase 7.
- Manual relaunch restoring layout + recent files to be confirmed by the user.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes (automated; manual relaunch pending user).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-6/`.
