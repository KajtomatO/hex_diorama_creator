# Phase 9 · Step 1 — Palette Domain Model

- **Phase:** 9 — Palette-Based Color System + Colored 3MF Export/Import
- **Step:** 1
- **Status:** Planned
- **Depends on:** Phase 1 model.
- **Architecture refs:** "Data Architecture"; Decision Log "Multi-color export".

## Goal

Introduce the palette as a domain concept and refactor `Project` so hexes store **palette
references** (face/wall/groove) instead of raw RGB, with resolution to RGB and undo-friendly
mutators. No Qt/VTK (domain layer).

## Context

Today `Project` holds `colors`, `wall_colors`, `wall_color_set` (per-hex `uint8`) and a global
`groove_color` ([project.py:63-73](src/hexdio/model/project.py#L63-L73)). The new model centralizes
color in an ordered `Palette` and replaces those arrays with integer **reference** arrays. See the
overview for the reference table and resolution rules.

## Design

New module `hexdio/model/palette.py`:

```python
DEFAULT_REF = 0      # resolves to palette[0]
INHERIT_REF = -1     # walls only: use the hex's face color

class ColorSource(enum.Enum):
    BUILTIN = "builtin"
    IMPORTED = "imported"   # came from a 3MF

@dataclass
class PaletteColor:
    id: int
    rgb: tuple[int, int, int]
    name: str
    source: ColorSource = ColorSource.BUILTIN
    import_index: int | None = None   # IMPORTED only: source 3MF extruder slot (export order)

class Palette:
    """Ordered list of PaletteColor; palette[0] is the default. ids are stable/monotonic."""
    def __init__(self, colors: list[PaletteColor], next_id: int): ...
    # queries
    def __len__(self): ...
    def ordered(self) -> list[PaletteColor]: ...      # by palette position
    def by_id(self, id: int) -> PaletteColor: ...
    def default(self) -> PaletteColor: ...            # ordered()[0]
    def rgb(self, ref: int) -> tuple[int,int,int]: ...# ref -> rgb (DEFAULT -> default())
    # export ordering (decoupled from palette position; see overview round-trip)
    def export_ordered(self) -> list[PaletteColor]: ...# IMPORTED by import_index, then rest by position
    def export_index_of(self, id: int) -> int: ...     # position within export_ordered()
    # mutations (return data the Project/command layer needs)
    def add(self, rgb, name, source, import_index=None) -> int: ...  # -> new id (appended last)
    def remove(self, id) -> None: ...                 # raises if len==1
    def set_rgb(self, id, rgb) -> None: ...
    def rename(self, id, name) -> None: ...
    def move(self, id, new_position) -> None: ...     # reorder (palette position only)

def default_palette() -> Palette:
    """Green at slot 0, then the terrain presets, all BUILTIN (no import_index)."""
```

`export_ordered()` = imported entries sorted by `import_index` (ascending; ties/gaps keep stable
relative order), followed by non-imported entries in palette position order. `export_index_of` returns
the slot in that list. Palette `move`/reorder affects only `ordered()`, never the imported block's
export slots.

`Project` changes (`project.py`):
- Replace `colors`/`wall_colors`/`wall_color_set`/`groove_color` with:
  - `self.palette: Palette = default_palette()`
  - `self.face_ref = np.full((cols,rows), DEFAULT_REF, np.int64)`
  - `self.wall_ref = np.full((cols,rows), INHERIT_REF, np.int64)`
  - `self.groove_ref: int = DEFAULT_REF`  (global)
  - keep `groove_color_enabled`, `groove_color_depth_mm`.
- Resolution accessors (used by geometry/export, replacing `color_at`/`effective_wall_color_at`):
  - `face_rgb_at(c,r)`, `wall_rgb_at(c,r)`, `groove_rgb_at(c,r)` per the overview rules.
  - Vectorized helpers for the builder: `face_rgb_grid()`, `wall_rgb_grid()` returning `(cols,rows,3)`
    uint8, and `face_material_grid()` / `wall_material_grid()` returning `(cols,rows)` int **export
    positions** (for the 3MF writer). These map ref→rgb / ref→`export_index_of` through the palette in
    one pass (`DEFAULT` → export position of the default entry; `INHERIT` walls → the face position).
- Mutators (each emits a `ChangeEvent`; see kinds below):
  - paint: `set_face_ref(cells, ref)`, `set_wall_ref(cells, ref)`, `clear_wall(cells)` (→INHERIT) —
    emit `COLORS` with the touched cells.
  - palette: `add_color`, `remove_color`, `set_color_rgb`, `rename_color`, `move_color`,
    `set_groove_ref`, plus existing groove enable/depth. `remove_color` first rewrites
    `face_ref/wall_ref/groove_ref == id → DEFAULT`, then `palette.remove(id)`. These emit `COLORS`
    with **no specific cells** (global recolor) since any hex may be affected.

### Change events

`COLORS` already exists and the viewport treats a cell-less `COLORS` event as a global recolor
(builder `update_display_mesh`), so palette ops reuse it. Reorder/edit/remove all map to a global
`COLORS` event. No new `ChangeKind` is required, but add a short note in `events.py` that a cell-less
`COLORS` event now also covers palette/default changes.

## Tasks

- [ ] Add `palette.py` (`PaletteColor`, `ColorSource`, `Palette`, sentinels, `default_palette`).
- [ ] Refactor `Project` to refs + palette; add resolution accessors + vectorized grids.
- [ ] Replace old color mutators with the ref/palette mutators; keep groove enable/depth.
- [ ] Export new names from `hexdio/model/__init__.py`; update `DEFAULT_COLOR` usage.
- [ ] Update all in-repo callers of the removed APIs (geometry/persistence/ui handled in later steps;
      leave clear TODO markers referencing those steps where a caller can't yet be updated).

## Verification

- **Automated** (`tests/model/test_palette.py`, headless):
  - `default_palette()[0]` is green; `len >= 1`.
  - `add` appends and returns a fresh id; ids are stable across `move`/`set_rgb`.
  - `remove` of a used id rewrites `face/wall/groove` refs to `DEFAULT`; removing the last raises.
  - `set_rgb(id, …)` changes `face_rgb_at` for every hex referencing it (no per-hex writes).
  - `DEFAULT` resolves to `ordered()[0]`; after `move`, `DEFAULT` hexes track the new slot 0.
  - `INHERIT` wall resolves to the hex's face rgb; explicit wall ref overrides.
  - `export_ordered()` lists imported colors (by `import_index`) before non-imported (by position);
    `export_index_of` matches. `face_material_grid()` returns export positions; `DEFAULT` → the
    default entry's export position. Palette `move` does not change imported colors' export slots.
  - Mutators emit `COLORS` events (cell-scoped for paint, cell-less for palette ops).

## Definition of Done

- [ ] All tasks checked.
- [ ] Verification passes (automated).
- [ ] `Status:` set to `Done`.
- [ ] File moved to `implementation/finished/phase-9/`.
