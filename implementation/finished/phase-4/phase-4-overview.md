# Phase 4 — Project Persistence (JSON)

## Goal

Save and load the full project losslessly as human-readable JSON (`.hexdio`), with a
`format_version` for migration and validation/repair of loaded data.

## Steps

1. `phase-4-step-1-json-save-load.md` — `save(model, path)` / `load(path) -> model` + validation.

## Manual Verification (phase exit)

- [x] `pytest tests/io/test_persistence.py` green (round-trip equality). — 10 passed.
- [x] Save a project, open the `.hexdio` file in a text editor: it is readable, the `levels`/`colors`
      arrays are `cols × rows`, `format_version` present, parameters match the panel.
      — verified; a sample is written to `exports/sample_project.hexdio` (pretty JSON, 4×4 arrays,
      `format_version: 1`, parameters + color settings all present and human-readable).
- [x] Hand-edit a level value in the JSON, reload in-app, confirm the change appears.
      — covered by `test_hand_edited_level_is_loaded`.
- [x] Load a file with an out-of-range value (e.g. negative level) and confirm it is clamped/repaired
      with a warning rather than crashing. — `test_negative_level_is_clamped_with_warning` /
      `test_invalid_color_is_repaired_with_warning`; warnings returned in `LoadResult.warnings`.

When all boxes pass, move this file and the phase-4 step file to `finished/phase-4/`.
