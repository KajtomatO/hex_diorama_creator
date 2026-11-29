# Phase 9 · Step 2 — Persistence v2 + Auto-Migration

- **Phase:** 9 — Palette-Based Color System + Colored 3MF Export/Import
- **Step:** 2
- **Status:** Planned
- **Depends on:** Step 1 (palette model).
- **Architecture refs:** "Data Architecture"; `io/persistence.py`.

## Goal

Persist the palette + references in `.hexdio`, and **auto-migrate** existing v1 (raw-RGB) files on
load so nothing breaks.

## Context

`persistence.py` currently writes/reads `colors`, `wall_colors`, and `groove_color` as `#RRGGBB`
([persistence.py:130-150](src/hexdio/io/persistence.py#L130-L150)) and rejects any
`format_version != 1` ([persistence.py:106-110](src/hexdio/io/persistence.py#L106-L110)). The new
model needs a palette block + integer ref grids, and the loader must accept and convert v1.

## Design

Bump `FORMAT_VERSION = 2`. New on-disk shape:

```json
{
  "format_version": 2,
  "name": "...",
  "grid": {...}, "parameters": {...},
  "palette": [
    {"id": 1, "rgb": "#3FA34D", "name": "Green",  "source": "builtin"},
    {"id": 2, "rgb": "#C8C8C8", "name": "Grey",   "source": "builtin"},
    {"id": 7, "rgb": "#FFFFFF", "name": "Filament 1", "source": "imported", "import_index": 0}
  ],
  "groove_ref": 2, "groove_color_enabled": true, "groove_color_depth_mm": 0.5,
  "levels":   [[...]],
  "face_ref": [[0, 1, ...]],          // cols x rows; 0 = DEFAULT
  "wall_ref": [[-1, 7, ...]]          // cols x rows; -1 = INHERIT, 0 = DEFAULT
}
```

- **Save** (`_to_dict`): emit `palette` (ordered, with id/rgb/name/source and `import_index` for
  imported entries), `face_ref`/`wall_ref` as int lists, `groove_ref`, and the unchanged groove
  enable/depth. Drop the old `colors`/`wall_colors`/`groove_color` keys.
- **Load v2**: build the `Palette` from `palette[]`; restore ref grids; validate every ref is
  `DEFAULT`, `INHERIT` (walls), or a present id — repair unknown ids → `DEFAULT` with a warning.
  Validate `len(palette) >= 1` (else inject the default green and warn).
- **Migrate v1 → v2** (`_migrate_v1(data)` returning a v2 dict, or a direct builder):
  1. Collect distinct RGBs from `colors`, the set `wall_colors` cells, and `groove_color`.
  2. Build a palette: slot 0 = the v1 default fill `#C8C8C8` (so v1 "untouched" hexes map cleanly),
     then the remaining distinct RGBs in first-seen order, all `BUILTIN`, names `Color N`.
  3. `face_ref`: a hex whose color == the v1 default → `DEFAULT`; otherwise the id of its color.
  4. `wall_ref`: `wall_color_set` false → `INHERIT`; else the id of its wall color.
  5. `groove_ref`: id of the v1 `groove_color`; keep enable/depth.
  - Emit a warning `"migrated v1 project to palette format (N colors)"`. Saving re-writes as v2.
- Keep `load`'s existing defensive repairs (clamp levels, etc.).

Reuse `rgb_to_hex`/`hex_to_rgb`. No new dependency.

## Tasks

- [ ] `FORMAT_VERSION = 2`; rewrite `_to_dict` to the v2 shape.
- [ ] v2 loader (palette + ref grids + validation/repair).
- [ ] `_migrate_v1` path gated on `format_version == 1`; reject other versions as before.
- [ ] Update `io/__init__.py` docstring/format comment.

## Verification

- **Automated** (`tests/io/test_persistence_palette.py`, headless):
  - Round-trip a v2 project (palette, face/wall refs, groove_ref, source flags) — equal after
    save+load.
  - Loading a hand-written **v1** fixture migrates: palette built, every hex resolves to the same RGB
    it had in v1 (assert via `face_rgb_at`/`wall_rgb_at`), groove color preserved; a warning is
    returned; resaving yields `format_version == 2`.
  - Unknown ref id in a v2 file → repaired to `DEFAULT` with a warning (no crash).
  - Empty/missing palette → injected default green + warning.
  - Unsupported version (e.g. 3) still raises `PersistenceError`.

## Definition of Done

- [ ] All tasks checked.
- [ ] Verification passes (automated).
- [ ] `Status:` set to `Done`.
- [ ] File moved to `implementation/finished/phase-9/`.
