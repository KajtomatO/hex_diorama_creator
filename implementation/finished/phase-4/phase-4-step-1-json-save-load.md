# Phase 4 · Step 1 — JSON Save / Load

- **Phase:** 4 — Project Persistence
- **Step:** 1
- **Status:** Done
- **Depends on:** Phase 1 complete
- **Architecture refs:** "Project Persistence"; "Data Architecture" → Project file format.

## Goal

Serialize/deserialize a `Project` to/from the documented JSON format, with version handling and
defensive validation on load.

## Context

File format (`.hexdio`, from ARCHITECTURE.md):

```json
{
  "format_version": 1,
  "name": "My Diorama",
  "grid": { "cols": 5, "rows": 5 },
  "parameters": {
    "hex_width_mm": 8.0, "hex_height_mm": 5.5,
    "plate_min_thickness_mm": 5.0, "groove_width_mm": 0.6, "groove_depth_mm": 0.5
  },
  "levels": [[0,0,0,0,0], "... cols×rows ..."],
  "colors": [["#3050C8", "..."], "..."]
}
```

- numpy arrays serialized as nested lists. `colors` representation must match Phase 1's choice
  (hex strings shown here — align with the model).
- Loader validates dimensions match `grid`, clamps/repairs out-of-range values **with a warning**.

## Tasks

- [x] Create `hexdio/io/persistence.py` with `save(model, path)` and `load(path) -> LoadResult`.
      (`load` returns `LoadResult(project, warnings)` so the caller can surface repair warnings.)
- [x] `save`: write pretty-printed JSON with `format_version`, grid, parameters, levels, colors;
      set `model.file_path` and `mark_clean()`. **Also persists the full color state added in the
      geometry redesign**: `wall_colors` (per-hex, `null` = inherit face), `groove_color`,
      `groove_color_enabled`, `groove_color_depth_mm`.
- [x] `load`: parse JSON, build `GridSize`/`Parameters`/`Project`, validate `levels`/`colors`
      shapes against `grid`, clamp negatives to 0, repair bad colors to default, collect warnings.
      (Missing optional color fields fall back to defaults → forward/backward compatible.)
- [x] Reject/raise on unknown future `format_version` (or migrate); return collected warnings to caller.
- [x] Define a stable `.hexdio` extension constant. — `HEXDIO_EXTENSION`.

## Deliverables

- `hexdio/io/persistence.py::save`, `load`, warnings reporting.

## Verification

- **Automated** (`tests/io/test_persistence.py`):
  - Round-trip: `load(save(p))` reproduces grid, parameters, levels, colors exactly.
  - Saved JSON contains `format_version` and `cols×rows` arrays.
  - Loading a file whose `levels` shape mismatches `grid` raises or repairs per spec.
  - Negative level in JSON → clamped to 0 with a warning surfaced.
  - Malformed JSON raises a clear error.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes. — `uv run pytest tests/io/test_persistence.py` green (10 passed):
      full round-trip equality (incl. wall/groove color state), readable JSON with `format_version`
      + `cols×rows` arrays, hand-edited level reloads, negative level clamped with warning, invalid
      color repaired with warning, levels shape mismatch / unknown version / malformed JSON raise
      `PersistenceError`, and minimal files (no color fields) load with defaults.
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-4/`.
