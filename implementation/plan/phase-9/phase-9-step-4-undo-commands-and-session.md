# Phase 9 · Step 4 — Undoable Palette & Paint Commands + Session

- **Phase:** 9 — Palette-Based Color System + Colored 3MF Export/Import
- **Step:** 4
- **Status:** Planned
- **Depends on:** Step 1 (model mutators).
- **Architecture refs:** "Editing Engine"; `editing/commands.py`, `ui/session.py`.

## Goal

Make every palette and paint operation undoable through the existing `QUndoStack`, and switch the
session's "active color" to an active **palette reference**.

## Context

Existing commands wrap level/color/parameter edits and merge consecutive parameter edits
(`commands.py`). Painting now sets a **ref**, and the palette itself is editable — both must be
undoable, and a palette edit must restore the *exact* prior palette (ids, order, rgb, source) and the
hex refs it rewrote.

## Design

New/changed `QUndoCommand`s in `editing/commands.py` (or a new `palette_commands.py`):

- **Paint** — `SetFaceRef(cells, ref)`, `SetWallRef(cells, ref)`, `ClearWall(cells)`: capture prior
  per-cell refs for undo. Drag strokes reuse the Phase-7 macro pattern (one undo per stroke).
- **Palette ops** (each snapshots what it changes):
  - `AddColor(rgb, name, source)` — undo removes the appended entry.
  - `RemoveColor(id)` — snapshot the entry **and** every ref it rewrites to `DEFAULT`; undo restores
    both (re-insert at its old position with its old id).
  - `SetColorRgb(id, rgb)` — store old rgb; mergeable (like `ChangeParameter`) so dragging a color
    picker collapses to one undo (`id()` keyed by color id).
  - `RenameColor(id, name)`, `MoveColor(id, from_pos, to_pos)` — store the inverse.
  - `SetGrooveRef(ref)` / existing groove enable/depth commands.
- All run via `engine.undo_stack`; cell-less palette ops emit the global `COLORS` event so the
  viewport recolors (Step 3).

`ui/session.py`:
- Replace `active_color: RGB` with `active_ref: int` (a palette id; defaults to `DEFAULT`/slot 0) and
  `activeRefChanged` signal. Keep a convenience `active_rgb()` resolved through the project palette
  for swatch display.
- The Paint tool path (viewport `EditController`) applies `active_ref` via `SetFaceRef` (or
  `SetWallRef` when a wall-paint sub-mode is active — see Step 5). Right-click paint → `DEFAULT`
  (matches today's "paint default" secondary action).
- When the active ref's entry is removed, reset `active_ref` to `DEFAULT`.

## Tasks

- [ ] Add paint-ref commands (face/wall/clear) with stroke macros.
- [ ] Add palette commands (add/remove/edit/rename/move/groove) with exact inverse capture.
- [ ] `SetColorRgb.id()/mergeWith()` for live color-picker drags.
- [ ] Session: `active_ref` + `activeRefChanged` + `active_rgb()`; handle removed-active reset.
- [ ] Repoint `EditController` paint at refs (full wiring of the panel is Step 5).

## Verification

- **Automated** (`tests/editing/test_palette_commands.py`, headless):
  - Paint then undo restores prior refs exactly; a simulated drag = a single undo step.
  - `RemoveColor` then undo restores the entry (same id/position/rgb/source) **and** the hex refs it
    had rewritten.
  - `SetColorRgb` undo restores rgb; two consecutive edits of the same color merge to one undo.
  - `MoveColor` undo restores order; `AddColor` undo removes only the new entry.
  - Session `active_ref` resets to `DEFAULT` when its entry is removed; `active_rgb()` tracks edits.

## Definition of Done

- [ ] All tasks checked.
- [ ] Verification passes (automated).
- [ ] `Status:` set to `Done`.
- [ ] File moved to `implementation/finished/phase-9/`.
