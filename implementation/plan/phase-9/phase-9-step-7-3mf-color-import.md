# Phase 9 · Step 7 — 3MF Color Import

- **Phase:** 9 — Palette-Based Color System + Colored 3MF Export/Import
- **Step:** 7
- **Status:** Planned
- **Depends on:** Step 4 (palette commands), Step 5 (palette UI).
- **Architecture refs:** "I/O layer"; "GUI".

## Goal

Add `Import colors from 3MF…`: read a 3MF's filament/extruder colors and merge them into the palette
(per-color: keep used, drop unused, append imported), marked as **imported**.

## Context

"Extruder colors" live in two places depending on the file:
1. **Core 3MF** (incl. our own export): `<basematerials displaycolor="#RRGGBBAA">` in
   `3D/3dmodel.model`.
2. **Slicer project 3MF**: filament colors in `Metadata/`:
   - PrusaSlicer/SuperSlicer: `Metadata/Slic3r_PE.config` → `filament_colour = #RRGGBB;#RRGGBB;…`
     (this list includes the MMU/"virtual" extruders the user mentioned).
   - Bambu/Orca: `Metadata/project_settings.config` → JSON `"filament_colour": ["#…", …]`.

All readable with stdlib (`zipfile` + `xml` + `json` + a regex). No new dependency.

## Design

`io/threemf_importer.py`:

```python
@dataclass(frozen=True)
class ImportedColor:
    rgb: tuple[int,int,int]
    name: str
    slot: int          # source extruder/material slot (0-based) -> PaletteColor.import_index

def read_3mf_colors(path) -> list[ImportedColor]:
    """Ordered, de-duplicated colors from a 3MF, each tagged with its source slot.
    Sources tried in order: slicer filament_colour config (preferred — these are the
    extruder colors, in extruder order; slot = list position) then core <basematerials>
    displaycolor (slot = base index). Alpha stripped; names 'Filament N' / the base name."""
```

The `slot` becomes the entry's `import_index`, which fixes its **export** order (Step 3/6) regardless
of palette position — per the user's requirement that palette order of imported colors must not affect
the exported file.

Merge applier (in the io layer or a small `palette` service), wrapped by a Step-4 macro command so
the whole import is one undo:

```
imported = read_3mf_colors(path)
used_ids = referenced ids in face_ref ∪ wall_ref ∪ {groove_ref}     # DEFAULT counts as using slot 0
# per-color: keep used (and the default/slot 0); drop the rest
for entry in palette.ordered():
    if entry.id not in used_ids and entry is not default: RemoveColor(entry.id)
# append imported, deduped against surviving rgbs, marked IMPORTED with their source slot
for c in imported:                       # c: ImportedColor(rgb, name, slot)
    if c.rgb not in surviving_rgbs: AddColor(c.rgb, c.name, source=IMPORTED, import_index=c.slot)
```

- De-dupe imported against colors already present (don't double-add an existing rgb; optionally
  re-tag a matching builtin as imported with its slot — keep simple: skip if rgb already present).
- Result summary: `"Imported N colors (M new); removed K unused"`.
- The default (slot 0) is always kept — and this **no longer offsets** the exported extruder slots,
  because imported colors export on their pinned `import_index` slots regardless of palette position
  (overview round-trip). The default green is just a non-imported color exported after the imported
  block.

UI (`main_window.py`):
- `action_import_colors` "Import colors from &3MF…" in the File (or an Edit/Colors) menu.
- `_ask_import_3mf_path()` → `getOpenFileName(... "3MF (*.3mf)")`.
- `do_import_colors()` → read + merge (one undo) → palette panel rebuilds (Step 5) with imported
  badges → success/error toast. `PersistenceError`/`ExportError`-style failures route to `_show_error`.

## Tasks

- [ ] `threemf_importer.py` with `read_3mf_colors` (slicer configs + core basematerials).
- [ ] Per-color keep-used merge as one undoable macro; imported entries `source=IMPORTED`.
- [ ] `action_import_colors` + path seam + `do_import_colors`; export from `io/__init__.py`.
- [ ] Result/error messaging; CHANGELOG line.

## Verification

- **Automated** (`tests/io/test_threemf_import.py` + a UI test, headless/offscreen, no GL):
  - `read_3mf_colors` parses (a) our own exported 3MF (basematerials), (b) a Bambu/Orca
    `project_settings.config` JSON fixture, (c) a PrusaSlicer `Slic3r_PE.config` `filament_colour`
    fixture — each yields the expected colors with correct `slot` values incl. "virtual" extruders.
  - Merge: colors painted on hexes survive; unused non-default colors are removed; imported colors
    appended with `IMPORTED` + their `import_index`; default kept; whole import is one undo step.
  - **Round-trip + slot stability:** export a painted project → `read_3mf_colors` returns the colors on
    the same slots; reordering imported colors in the palette then re-exporting keeps each imported
    color on its original `import_index` slot (closes the export↔import loop, printer-setup stable).
  - UI: monkeypatched path → palette grows with imported badges + success message; bad file →
    `_show_error`.

## Definition of Done

- [ ] All tasks checked.
- [ ] Verification passes (automated; manual slicer-file import pending user).
- [ ] `Status:` set to `Done`.
- [ ] File moved to `implementation/finished/phase-9/`.
