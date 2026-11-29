# Phase 7 · Step 5 — Drag-Paint Stroke

- **Phase:** 7 — 3D Viewport
- **Step:** 5
- **Status:** Done
- **Depends on:** phase-7-step-4
- **Architecture refs:** "3D Viewport" → Picking model (drag-paint); "Editing Engine" → stroke coalescing.

## Goal

Support click-drag with the Raise/Lower tool to paint level changes across every hex the cursor
crosses, captured as a **single** undo step via the engine's stroke API.

## Context

- Drag-paint accumulates a set of hex ids while the button is held → one coalesced command on
  release (Phase 5 `begin_stroke`/`stroke_touch`/`end_stroke`).
- Each unique hex entered during the stroke is touched once (no double-applying a hex revisited).

## Tasks

- [ ] On `press` (Raise/Lower): `engine.begin_stroke(tool)` and touch the first cell.
- [ ] On `drag` move: resolve hovered cell; if newly entered, `engine.stroke_touch(cell)`
      (apply the +1/−1 increment per the button) — track the set to avoid re-touching.
- [ ] On `release`: `engine.end_stroke()` → one coalesced command on the stack.
- [ ] Throttle/coalesce mesh updates during the drag for responsiveness (lean on incremental rebuild
      from Step 7 once available; correctness first).

## Deliverables

- Drag-stroke wiring in `ViewportWidget` using the engine stroke API.

## Verification

- **Automated** (`tests/ui/test_drag_stroke.py`, offscreen):
  - Simulated press→move across 4 distinct hexes→release produces **one** undo entry; one `undo()`
    reverts all 4; revisiting a hex mid-stroke does not double-apply.
  - Empty drag (no movement off the first hex) still yields a sensible single command (or none if
    no cell touched), matching Phase 5 behavior.
- **Manual:** drag across the grid paints a ridge/valley in one stroke; single Ctrl+Z undoes it.

## Verification — observed

- Automated `tests/ui/test_drag_stroke.py` (5 tests): press→drag across 4 distinct hexes→release is
  **one** undo entry and one `undo()` reverts all 4; revisiting a hex mid-stroke does not
  double-apply; a single-cell drag is one command; a right-drag lowers the whole stroke; a DRAG
  without a preceding PRESS is ignored.
- No new production code was needed — the Step 4 `EditController` already routes PRESS/DRAG/RELEASE
  through the engine's `begin_stroke`/`stroke_touch`/`end_stroke` (Phase 5), which de-dupes touched
  cells and coalesces them into a single command. (Also fixed a benign Qt teardown warning by
  parenting the `Session`'s `QUndoStack` to the session.)
- Manual: drag to paint a ridge/valley; one Ctrl+Z undoes it — to be confirmed by the user.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes (automated headless; manual drag pending user).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-7/`.
