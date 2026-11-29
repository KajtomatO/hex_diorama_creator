# Phase 9 — Palette-Based Color System + Colored 3MF Export/Import

## Goal

Replace the current "each hex stores a raw RGB" model with an **editable, ordered palette** that hexes
**reference**. This makes color a first-class, named, reorderable resource and unlocks:

- Edit a palette color → every hex using it repaints automatically.
- Remove a color → its hexes fall back to **DEFAULT**; the palette is never empty.
- **Colored 3MF export** whose material/extruder order equals palette order.
- **3MF color import** that pulls a slicer file's filament/extruder colors into the palette.

The existing single-color, watertight `Export STL…` is untouched.

## Confirmed decisions (user, 2026-06-13)

| Topic | Decision |
| --- | --- |
| Model | Hexes store a **palette reference**, not RGB. A palette is an ordered list of color entries. |
| Scope | **Face + wall + groove** are all palette-driven (see the reference table below). |
| Default | The **first entry** is the default. A `DEFAULT` sentinel reference resolves to "whatever is first" (green at start) and is **not** pinned to a specific color id. |
| Min size | Always **≥ 1** entry; the last one cannot be removed. |
| Edit | Changing an entry's RGB repaints all referencing hexes. Removing an entry sends its hexes to `DEFAULT`. |
| Reorder | **Yes** — reordering sets the default (slot 0) and the palette order. |
| Import | New action: load a `.3mf`, add its filament/extruder colors as entries **marked "imported."** Merge rule = **per-color: keep used, drop unused, append imported** (default always kept). |
| Export | Material order = **all IMPORTED colors first** (preserve the source printer/extruder setup), **then** the remaining palette colors in palette order. A painted hex's faces reference its entry's **position in that export list** → PrusaSlicer maps extruder N to that slot. |
| Old files | **Auto-migrate** v1 (raw-RGB) `.hexdio` files to the new palette format on load. |

## Data model

### Palette

An ordered list of `PaletteColor` entries; `palette[0]` is the default.

```
PaletteColor:
  id:           int    # stable identity, monotonic, never reused (survives reorder/edit)
  rgb:          (r,g,b) uint8
  name:         str    # "Green", "Filament 1", or a name from the 3MF
  source:       BUILTIN | IMPORTED   # IMPORTED entries are badged in the UI
  import_index: int | None  # IMPORTED only: the source 3MF's extruder slot (fixes export order)
```

Palette **position** sets "default-ness" (slot 0) and the order of *non-imported* colors on export.
`id` is separate from position so references survive reordering. **`import_index`** (imported colors
only) fixes their export slot independently of palette position — see the round-trip section.

### References (what a hex stores)

A reference is an `int`:

| Value | Meaning | Resolves to |
| --- | --- | --- |
| `DEFAULT` (0) | unpainted / fell back here after a removal | `palette[0]` (tracks whatever is first) |
| `INHERIT` (-1) | walls only: use the hex's own face color | the hex's resolved face color |
| `id ≥ 1` | an explicit palette entry | that entry's rgb |

Per-project state replacing `colors`/`wall_colors`/`wall_color_set`/`groove_color`:

| Field | Shape | Domain |
| --- | --- | --- |
| `face_ref` | `(cols, rows)` | `DEFAULT` or `id` |
| `wall_ref` | `(cols, rows)` | `INHERIT`, `DEFAULT`, or `id` |
| `groove_ref` | scalar (global) | `DEFAULT` or `id` |
| `groove_color_enabled` | bool | unchanged (disabled → grooves inherit face) |
| `groove_color_depth_mm` | float | unchanged (geometry, the wall spill band) |

**Invariant:** every stored ref is `DEFAULT`, `INHERIT` (walls), or an `id` currently in the palette.
Removal rewrites refs equal to the removed id → `DEFAULT`.

### Resolution (used by geometry, export)

```
face_rgb(c,r)   = palette.rgb(face_ref or palette[0])
wall_rgb(c,r)   = face_rgb(c,r)               if wall_ref == INHERIT
                  palette.rgb(wall_ref)        otherwise
groove_rgb(c,r) = face_rgb(c,r)               if not groove_color_enabled
                  palette.rgb(groove_ref)      otherwise
```

A `DEFAULT` ref resolves through `palette[0]`, so it always tracks the first entry.

### Starting palette

Green at slot 0 (the default), followed by the existing terrain presets (grey, browns, blues, sand,
red…), all `BUILTIN`. Unpainted hexes reference `DEFAULT` → render green.

## The PrusaSlicer round-trip (export ↔ import)

**Export material order is decoupled from palette order**, so that imported colors always land back on
the printer slots they came from:

1. **IMPORTED colors first**, each pinned to its **source slot** (`import_index` — the extruder
   position recorded from the 3MF it was read from), in ascending slot order. Reordering these in the
   palette, or importing in a different sequence, does **not** change their exported slot.
2. **Then the remaining (non-imported) palette colors**, in palette order, filling the slots after the
   imported block.

Each display face references the material at the *export position* of its resolved palette entry;
`DEFAULT` faces resolve through `palette[0]` to that entry's export position (not necessarily slot 0).

This makes the loop robust: import a slicer 3MF (its filament colors are recorded with their slots),
paint with them, export → every imported color re-exports on its original extruder slot, regardless of
where it sits in the palette or that the default green is still kept. The earlier "kept default causes
a one-slot offset" tension is **gone** — the default green is simply a non-imported color appended
after the imported block, so it never displaces an imported slot.

> Edge cases (documented in Steps 6–7): non-imported colors fill the slots immediately after the
> highest imported slot; if a later import drops a previously-imported color (per-color merge), the
> remaining imported slots keep their relative order (gaps collapse in order). Builtin colors have no
> `import_index`.

## Steps

1. `phase-9-step-1-palette-domain-model.md` — `Palette`/`PaletteColor`, sentinels, `Project` refactor
   to refs + resolution + mutators/events. (model)
2. `phase-9-step-2-persistence-v2-migration.md` — save/load palette + refs; auto-migrate v1. (io)
3. `phase-9-step-3-geometry-resolution.md` — builder resolves refs+palette → face colors / material
   indices; colored export geometry. (geometry)
4. `phase-9-step-4-undo-commands-and-session.md` — undoable palette + paint-ref commands; session
   active-ref. (editing + session)
5. `phase-9-step-5-palette-ui.md` — editable palette panel (add/remove/edit/rename/reorder, default +
   imported badges); wall/groove palette pickers; viewport paints by ref. (ui)
6. `phase-9-step-6-colored-3mf-export.md` — 3MF writer (materials = palette order) + `Export 3MF
   (color)…` action + packaging/version. (io + ui)
7. `phase-9-step-7-3mf-color-import.md` — 3MF color reader (base materials + slicer configs) +
   per-color merge + `Import colors from 3MF…` action. (io + ui)

## Manual Verification (phase exit)

- [ ] Add/edit/remove/rename/reorder colors; edits repaint hexes; removal → DEFAULT; can't remove the
      last; default tracks slot 0.
- [ ] Old v1 `.hexdio` opens (auto-migrated), edits, re-saves as v2; reopen is faithful.
- [ ] Import a PrusaSlicer/Bambu 3MF → its filament colors appear, badged "imported"; per-color merge
      behaves (used kept, unused replaced).
- [ ] Export colored 3MF; open in PrusaSlicer → filaments match palette order, painted regions map to
      the right extruder, slices.
- [ ] STL export unchanged; full automated suite green (headless, no GL, no hangs); ruff clean.

## Out of scope

- Per-slicer "paint-on" (`mmu_segmentation`) encoding — we use portable core-spec base materials.
- Making the colored export mesh watertight (slicer unions on import — see Step 6).
- Per-hex (rather than global) groove color.
