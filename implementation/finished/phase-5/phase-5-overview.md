# Phase 5 — Editing Engine (Commands + Undo)

## Goal

Turn user intents into **undoable** model mutations and own selection + active tool. Command
pattern over Qt's `QUndoStack`; a drag-stroke coalesces into a single command. The commands
mutate the Domain Model (Phase 1), which then signals geometry/UI.

> Note: this layer uses Qt's `QUndoStack`/`QUndoCommand` (Application layer), which is allowed to
> import Qt. It must **not** import VTK/PyVista. The Domain stays Qt-free.

## Steps

1. `phase-5-step-1-command-base-and-level-commands.md` — undo stack + `AdjustLevels`/`SetLevels`.
2. `phase-5-step-2-color-and-parameter-commands.md` — `PaintColor`, `ChangeParameter`.
3. `phase-5-step-3-selection-and-stroke-coalescing.md` — selection set + drag-stroke as one command.

## Manual Verification (phase exit)

- [x] `pytest tests/editing` green.
- [x] In a scripted (headless `QApplication`) test, push a sequence of commands, then undo/redo the
      whole way and confirm the model returns to each prior exact state (levels, colors, parameters).
- [x] A simulated drag over N hexes results in exactly **one** undo entry that reverts all N.
- [x] Selection operations (single, multi, box-set) apply level/color to the whole selection.

When all boxes pass, move this file and all phase-5 step files to `finished/phase-5/`.
