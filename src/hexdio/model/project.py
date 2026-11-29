"""Project aggregate — the single source of truth for a diorama.

Holds the immutable :class:`~hexdio.model.grid.GridSize`, editable
:class:`~hexdio.model.parameters.Parameters`, the editable
:class:`~hexdio.model.palette.Palette`, and dense per-hex arrays plus metadata. All
mutation goes through the mutator methods, which mark the project dirty and emit a
:class:`~hexdio.model.events.ChangeEvent` to subscribers.

Color is **palette-referenced**, not raw RGB (see :mod:`hexdio.model.palette`):

- ``levels``: ``numpy.int64`` array of shape ``(cols, rows)``, values ``>= 0``,
  unbounded above, initialised to 0.
- ``face_ref``: per-hex face (top cap + inset walls) reference, ``(cols, rows)``
  ``int64``. ``DEFAULT_REF`` (the default) or a palette id. Default fill = ``DEFAULT_REF``.
- ``wall_ref``: per-hex outer-wall reference, ``(cols, rows)`` ``int64``. ``INHERIT_REF``
  (use the face color, the default), ``DEFAULT_REF``, or a palette id.
- ``groove_ref``: the global channel-floor reference (a palette id or ``DEFAULT_REF``),
  gated by ``groove_color_enabled``; when disabled, grooves inherit each hex's face
  color. ``groove_color_depth_mm`` is the wall spill band (geometry, unchanged).

References resolve to RGB through :attr:`palette`. Color is viewport-only for STL
(STL carries none); the colored 3MF exporter resolves references to materials.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from pathlib import Path

import numpy as np

from .errors import ValidationError
from .events import ChangeEvent, ChangeKind
from .grid import GridSize
from .palette import DEFAULT_REF, INHERIT_REF, ColorSource, Palette, PaletteColor
from .parameters import Parameters

#: Default per-hex fill color (neutral light grey), R, G, B in 0..255. Used by the v1
#: file migration and as a generic neutral; live painting uses palette references.
DEFAULT_COLOR: tuple[int, int, int] = (200, 200, 200)

#: Default groove/channel display color (dark grey), R, G, B in 0..255 (v1 migration).
DEFAULT_GROOVE_COLOR: tuple[int, int, int] = (70, 70, 70)

# A "cell" argument may be a single ``(col, row)`` pair or an iterable of them.
Cell = tuple[int, int]
Cells = Cell | Iterable[Cell]


class Project:
    """In-memory project state: grid, parameters, palette, per-hex levels and color refs."""

    def __init__(
        self,
        grid: GridSize,
        parameters: Parameters | None = None,
        name: str = "Untitled",
        palette: Palette | None = None,
    ) -> None:
        self._grid = grid
        self._parameters = parameters if parameters is not None else Parameters()
        self.name = name
        self.palette = palette if palette is not None else Palette.default()
        self.levels = np.zeros((grid.cols, grid.rows), dtype=np.int64)
        # Per-hex color references. DEFAULT_REF face / INHERIT_REF wall by default.
        self.face_ref = np.full((grid.cols, grid.rows), DEFAULT_REF, dtype=np.int64)
        self.wall_ref = np.full((grid.cols, grid.rows), INHERIT_REF, dtype=np.int64)
        # Global groove (channel-floor) reference + its enable/depth. New projects point
        # the groove at the palette's second color (a dark grey); if that color is later
        # removed, the reference falls back to DEFAULT_REF like any other.
        ordered = self.palette.ordered()
        self.groove_ref: int = ordered[1].id if len(ordered) > 1 else DEFAULT_REF
        self.groove_color_enabled: bool = True
        self.groove_color_depth_mm: float = 0.5
        self.file_path: Path | None = None
        self.dirty = False
        self._subscribers: list[Callable[[ChangeEvent], None]] = []

    # --- read-only state -------------------------------------------------

    @property
    def grid(self) -> GridSize:
        """The immutable grid size (no resize API exists — grid is fixed)."""
        return self._grid

    @property
    def parameters(self) -> Parameters:
        """Current physical parameters (replace via :meth:`set_parameter`)."""
        return self._parameters

    @property
    def hex_count(self) -> int:
        return self._grid.cols * self._grid.rows

    def level_at(self, col: int, row: int) -> int:
        return int(self.levels[col, row])

    # --- color references (per hex) --------------------------------------

    def face_ref_at(self, col: int, row: int) -> int:
        return int(self.face_ref[col, row])

    def wall_ref_at(self, col: int, row: int) -> int:
        return int(self.wall_ref[col, row])

    def face_rgb_at(self, col: int, row: int) -> tuple[int, int, int]:
        return self.palette.rgb(int(self.face_ref[col, row]))

    def wall_rgb_at(self, col: int, row: int) -> tuple[int, int, int]:
        ref = int(self.wall_ref[col, row])
        if ref == INHERIT_REF:
            return self.face_rgb_at(col, row)
        return self.palette.rgb(ref)

    def groove_rgb_at(self, col: int, row: int) -> tuple[int, int, int]:
        if not self.groove_color_enabled:
            return self.face_rgb_at(col, row)
        return self.palette.rgb(self.groove_ref)

    # --- vectorized resolution (for geometry / export) -------------------

    def face_rgb_grid(self) -> np.ndarray:
        """``(cols, rows, 3)`` uint8 resolved face colors."""
        return self._rgb_grid(self.face_ref)

    def wall_rgb_grid(self) -> np.ndarray:
        """``(cols, rows, 3)`` uint8 resolved wall colors (INHERIT folded to face)."""
        out = self.face_rgb_grid()
        refs = self.wall_ref
        for ref in np.unique(refs):
            ref = int(ref)
            if ref == INHERIT_REF:
                continue
            out[refs == ref] = self.palette.rgb(ref)
        return out

    def groove_rgb_grid(self) -> np.ndarray:
        """``(cols, rows, 3)`` uint8 groove colors (global, or face when disabled)."""
        if not self.groove_color_enabled:
            return self.face_rgb_grid()
        out = np.empty((self._grid.cols, self._grid.rows, 3), dtype=np.uint8)
        out[:] = self.palette.rgb(self.groove_ref)
        return out

    def _rgb_grid(self, ref_grid: np.ndarray) -> np.ndarray:
        out = np.empty((self._grid.cols, self._grid.rows, 3), dtype=np.uint8)
        for ref in np.unique(ref_grid):
            out[ref_grid == ref] = self.palette.rgb(int(ref))
        return out

    # --- dirty flag ------------------------------------------------------

    def mark_dirty(self) -> None:
        self.dirty = True

    def mark_clean(self) -> None:
        self.dirty = False

    # --- change notifications -------------------------------------------

    def subscribe(self, callback: Callable[[ChangeEvent], None]) -> Callable[[], None]:
        """Register ``callback`` for change events. Returns an unsubscribe callable."""
        self._subscribers.append(callback)

        def unsubscribe() -> None:
            if callback in self._subscribers:
                self._subscribers.remove(callback)

        return unsubscribe

    def _emit(self, event: ChangeEvent) -> None:
        self.dirty = True
        for callback in list(self._subscribers):
            callback(event)

    # --- mutators: levels ------------------------------------------------

    def set_level(self, cells: Cells, value: int) -> None:
        """Set the given cells' level to ``value`` (clamped at 0)."""
        cols, rows, norm = self._index(cells)
        self.levels[cols, rows] = max(0, int(value))
        self._emit(ChangeEvent(ChangeKind.LEVELS, norm))

    def adjust_level(self, cells: Cells, delta: int) -> None:
        """Add ``delta`` to the given cells' levels, clamping at 0 on the low end."""
        cols, rows, norm = self._index(cells)
        self.levels[cols, rows] = np.maximum(0, self.levels[cols, rows] + int(delta))
        self._emit(ChangeEvent(ChangeKind.LEVELS, norm))

    # --- mutators: per-hex paint (references) ----------------------------

    def set_face_ref(self, cells: Cells, ref: int) -> None:
        """Paint the given cells' face with a palette reference (``DEFAULT_REF`` or id)."""
        ref = self._validate_ref(ref, allow_inherit=False)
        cols, rows, norm = self._index(cells)
        self.face_ref[cols, rows] = ref
        self._emit(ChangeEvent(ChangeKind.COLORS, norm))

    def set_wall_ref(self, cells: Cells, ref: int) -> None:
        """Paint the given cells' walls (``INHERIT_REF``, ``DEFAULT_REF``, or id)."""
        ref = self._validate_ref(ref, allow_inherit=True)
        cols, rows, norm = self._index(cells)
        self.wall_ref[cols, rows] = ref
        self._emit(ChangeEvent(ChangeKind.COLORS, norm))

    def clear_wall(self, cells: Cells) -> None:
        """Reset the given cells' walls to inherit the face color."""
        cols, rows, norm = self._index(cells)
        self.wall_ref[cols, rows] = INHERIT_REF
        self._emit(ChangeEvent(ChangeKind.COLORS, norm))

    # --- mutators: palette ----------------------------------------------

    def add_color(
        self,
        rgb: tuple[int, int, int],
        name: str,
        source: ColorSource = ColorSource.BUILTIN,
        import_index: int | None = None,
    ) -> int:
        """Add a color to the palette; returns its new id. Emits a global recolor."""
        color_id = self.palette.add(rgb, name, source, import_index)
        self._emit(ChangeEvent(ChangeKind.COLORS))
        return color_id

    def remove_color(self, color_id: int) -> None:
        """Remove a palette color; hexes using it fall back to ``DEFAULT_REF``.

        Refuses to remove the last remaining color.
        """
        self.face_ref[self.face_ref == color_id] = DEFAULT_REF
        self.wall_ref[self.wall_ref == color_id] = DEFAULT_REF
        if self.groove_ref == color_id:
            self.groove_ref = DEFAULT_REF
        self.palette.remove(color_id)
        self._emit(ChangeEvent(ChangeKind.COLORS))

    def restore_color(self, color: PaletteColor, position: int) -> None:
        """Re-insert a previously-removed palette color at ``position`` (for undo)."""
        self.palette.insert(color, position)
        self._emit(ChangeEvent(ChangeKind.COLORS))

    def set_color_rgb(self, color_id: int, rgb: tuple[int, int, int]) -> None:
        """Change a palette color's RGB; every hex referencing it repaints."""
        self.palette.set_rgb(color_id, rgb)
        self._emit(ChangeEvent(ChangeKind.COLORS))

    def rename_color(self, color_id: int, name: str) -> None:
        self.palette.rename(color_id, name)
        self._emit(ChangeEvent(ChangeKind.COLORS))

    def move_color(self, color_id: int, new_position: int) -> None:
        """Reorder a palette color (changes the default if slot 0 changes)."""
        self.palette.move(color_id, new_position)
        self._emit(ChangeEvent(ChangeKind.COLORS))

    # --- mutators: groove + parameters ----------------------------------

    def set_groove_ref(self, ref: int) -> None:
        """Set the global groove (channel-floor) reference (``DEFAULT_REF`` or id)."""
        self.groove_ref = self._validate_ref(ref, allow_inherit=False)
        self._emit(ChangeEvent(ChangeKind.COLORS))

    def set_groove_color_enabled(self, enabled: bool) -> None:
        """Enable/disable the global groove color (disabled -> grooves inherit face color)."""
        self.groove_color_enabled = bool(enabled)
        self._emit(ChangeEvent(ChangeKind.COLORS))

    def set_groove_color_depth(self, depth_mm: float) -> None:
        """Set how far the groove color spills down the hex walls (mm, >= 0)."""
        if depth_mm < 0:
            raise ValidationError(f"groove_color_depth_mm must be >= 0, got {depth_mm}")
        self.groove_color_depth_mm = float(depth_mm)
        self._emit(ChangeEvent(ChangeKind.COLORS))

    def set_parameter(self, name: str, value: float) -> None:
        """Replace one physical parameter, re-validating the whole set.

        On an invalid value the call raises and the existing parameters are left
        untouched (validation happens before assignment).
        """
        self._parameters = self._parameters.with_changes(**{name: value})
        self._emit(ChangeEvent(ChangeKind.PARAMETERS, parameter_name=name))

    # --- helpers ---------------------------------------------------------

    def _validate_ref(self, ref: int, *, allow_inherit: bool) -> int:
        ref = int(ref)
        if ref == DEFAULT_REF:
            return ref
        if ref == INHERIT_REF:
            if allow_inherit:
                return ref
            raise ValueError("INHERIT_REF is only valid for walls")
        if not self.palette.contains(ref):
            raise ValueError(f"no palette color with id {ref}")
        return ref

    def _index(self, cells: Cells) -> tuple[list[int], list[int], tuple[Cell, ...]]:
        """Normalise ``cells`` to fancy-index column/row lists + a tuple of pairs.

        Validates every cell is in bounds (numpy would otherwise silently wrap
        negative indices).
        """
        norm = self._normalize_cells(cells)
        cols = [c for c, _ in norm]
        rows = [r for _, r in norm]
        return cols, rows, norm

    def _normalize_cells(self, cells: Cells) -> tuple[Cell, ...]:
        if _is_single_cell(cells):
            pairs = [(int(cells[0]), int(cells[1]))]
        else:
            pairs = [(int(c), int(r)) for c, r in cells]
        for c, r in pairs:
            if not (0 <= c < self._grid.cols and 0 <= r < self._grid.rows):
                raise ValueError(
                    f"cell ({c}, {r}) out of bounds for grid {self._grid.cols}x{self._grid.rows}"
                )
        return tuple(pairs)


def _is_single_cell(cells: object) -> bool:
    """True if ``cells`` is a single ``(col, row)`` pair rather than a collection."""
    return (
        isinstance(cells, tuple)
        and len(cells) == 2
        and all(isinstance(c, (int, np.integer)) and not isinstance(c, bool) for c in cells)
    )
