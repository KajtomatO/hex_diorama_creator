# Phase 9 · Step 3 — Geometry Resolution & Colored Export Mesh

- **Phase:** 9 — Palette-Based Color System + Colored 3MF Export/Import
- **Step:** 3
- **Status:** Planned
- **Depends on:** Step 1 (resolution accessors).
- **Architecture refs:** "Geometry & Mesh Design".

## Goal

Teach the geometry builder to resolve palette references → RGB so display/picking is unchanged, and
produce a **colored export geometry** whose per-face value is a **palette position** (material index)
for the 3MF writer.

## Context

`_display_face_colors` currently reads `project.colors`, `wall_colors`, `wall_color_set`, and
`groove_color` directly ([builder.py:204-218](src/hexdio/geometry/builder.py#L204-L218)). With Step 1
those fields are gone; the builder must instead pull resolved grids from the project. The per-face
slot machinery (`HEX_DISPLAY_FACE_SLOT` → face/groove/wall) stays; only the source of the three slot
colors changes.

## Design

- **Display colors (unchanged output):** in `_display_face_colors`, replace the direct field reads
  with the Step-1 vectorized resolvers:
  - `colors_flat = project.face_rgb_grid().reshape(-1,3)`
  - `wall_eff   = project.wall_rgb_grid().reshape(-1,3)`  (already folds INHERIT → face)
  - `groove     = project.groove_rgb_grid()` (broadcast global groove, or face when disabled)
  Then the existing `slots`/`face_slot` gather is untouched. `build_display_mesh`/`update_display_mesh`
  keep their signatures and behavior (the `COLORS` event still recolors; a cell-less `COLORS` from a
  palette op triggers the same global recolor).

- **Colored export geometry** — `build_colored_export(project) -> ColoredExport`:

```python
@dataclass(frozen=True)
class ColoredExport:
    vertices: np.ndarray       # (V,3) float, min Z == 0
    faces: np.ndarray          # (F,3) int64
    materials: list[tuple[int,int,int]]  # EXPORT order -> rgb (the 3MF material list)
    names: list[str]           # names, same export order
    face_material: np.ndarray  # (F,) int64 -> index into materials, per face
    is_watertight: bool
```

  Built from the **display mesh** (carries full per-face color; user chose display-mesh export):
  1. `mesh, _hex, _rgb = build_display_mesh(project)`; translate so `min Z == 0`.
  2. `materials/names` = `project.palette.export_ordered()` rgb/name lists — **export order**:
     imported colors first (by `import_index`), then non-imported by palette position. Index = the
     slot a slicer will assign (extruder N).
  3. `face_material` = per display face, resolve its slot (face/groove/wall) to an **export
     position** using the Step-1 `*_material_grid()` helpers (which call `export_index_of`) +
     `HEX_DISPLAY_FACE_SLOT`:
     - face slot → `face_material_grid()[hex]`
     - wall slot → `wall_material_grid()[hex]` (INHERIT already folded to the face position)
     - groove slot → `export_index_of(groove_ref)` if enabled else the hex's face position
     `DEFAULT` resolves through the default entry to its export position.
  The material list is authoritative (export order) — no RGB-uniquing needed; this is the PrusaSlicer
  round-trip contract from the overview (imported colors pinned to their source slots).

Export both `ColoredExport` and `build_colored_export` from `geometry/__init__.py`.

## Tasks

- [ ] Repoint `_display_face_colors` at the Step-1 resolvers (output identical to today for a given
      resolved state).
- [ ] Add `ColoredExport` + `build_colored_export` (display mesh, min Z=0, palette-position per face).
- [ ] Export the new symbols; confirm geometry layer still imports no Qt/VTK.

## Verification

- **Automated** (`tests/geometry/test_colored_export.py` + display recolor test, headless):
  - For a project with painted face/wall/groove refs, `build_display_mesh` face colors equal the
    resolved RGBs (cap=face, channel=groove or face, walls=wall/inherit).
  - Editing a palette color's RGB then rebuilding changes the affected faces (no ref change).
  - `build_colored_export`: `len(materials) == len(palette)`; `materials` is in **export order**
    (imported-by-`import_index` first, then non-imported by position); every `face_material` in
    `0..len(materials)-1`; `DEFAULT` faces → the default entry's export position; `min Z == 0`.
  - With imported colors present, a hex painted with an imported color yields cap faces whose
    `face_material` equals that color's `import_index` slot, **even after the palette is reordered**.

## Definition of Done

- [ ] All tasks checked.
- [ ] Verification passes (automated).
- [ ] `Status:` set to `Done`.
- [ ] File moved to `implementation/finished/phase-9/`.
