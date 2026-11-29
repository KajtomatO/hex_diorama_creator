"""Undoable mutations as :class:`QUndoCommand` subclasses.

Each command captures the affected cells'/colors' **prior** state at construction or
first apply, applies the new state in :meth:`redo`, and restores the captured prior
state in :meth:`undo`. Storing exact prior values (rather than inverting a delta) keeps
undo correct even when the model clamps levels at 0 or rewrites references.

These commands mutate the :class:`~hexdio.model.project.Project` only through its
mutators, so every apply/undo emits the model's normal change events. This layer
may import Qt (``QUndoCommand``) but must never import VTK/PyVista.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable

import numpy as np
from PySide6.QtGui import QUndoCommand

from ..model.palette import DEFAULT_REF, INHERIT_REF, ColorSource, PaletteColor
from ..model.project import Cell, Cells, Project

__all__ = [
    "DEFAULT_REF",
    "INHERIT_REF",
    "AddColor",
    "AdjustLevels",
    "ChangeParameter",
    "MoveColor",
    "PaintFaceRef",
    "PaintWallRef",
    "RemoveColor",
    "RenameColor",
    "SetColorRgb",
    "SetGrooveRef",
    "SetLevels",
    "normalize_cells",
]


#: Base for :meth:`ChangeParameter.id` (any non-negative constant; -1 disables merging).
_PARAM_COMMAND_ID_BASE = 1000
#: Base for :meth:`SetColorRgb.id` (separate id space so it never collides with params).
_COLOR_RGB_ID_BASE = 2000


def normalize_cells(cells: Cells) -> tuple[Cell, ...]:
    """Normalise a single ``(col, row)`` pair or an iterable of them to a tuple.

    Duplicate cells are collapsed while preserving first-seen order so a command
    captures and restores each touched hex exactly once.
    """
    if _is_single_cell(cells):
        pairs: Iterable[Cell] = [(int(cells[0]), int(cells[1]))]  # type: ignore[index]
    else:
        pairs = ((int(c), int(r)) for c, r in cells)  # type: ignore[misc]
    seen: dict[Cell, None] = {}
    for pair in pairs:
        seen.setdefault(pair, None)
    return tuple(seen)


def _is_single_cell(cells: object) -> bool:
    return (
        isinstance(cells, tuple)
        and len(cells) == 2
        and all(isinstance(c, int) and not isinstance(c, bool) for c in cells)
    )


# --- level commands ------------------------------------------------------


class _LevelCommand(QUndoCommand):
    """Shared machinery for level edits: capture prior levels, restore exactly."""

    def __init__(self, project: Project, cells: Cells) -> None:
        super().__init__()
        self._project = project
        self._cells = normalize_cells(cells)
        self._prior: tuple[int, ...] = tuple(project.level_at(c, r) for c, r in self._cells)

    def undo(self) -> None:
        _restore_levels(self._project, self._cells, self._prior)


class AdjustLevels(_LevelCommand):
    """Add ``delta`` to each cell's level (clamped at 0 by the model)."""

    def __init__(self, project: Project, cells: Cells, delta: int) -> None:
        super().__init__(project, cells)
        self._delta = int(delta)
        verb = "Raise" if self._delta >= 0 else "Lower"
        self.setText(f"{verb} {_hexes(len(self._cells))}")

    def redo(self) -> None:
        if self._cells:
            self._project.adjust_level(self._cells, self._delta)


class SetLevels(_LevelCommand):
    """Set each cell's level to a single ``value``."""

    def __init__(self, project: Project, cells: Cells, value: int) -> None:
        super().__init__(project, cells)
        self._value = max(0, int(value))
        self.setText(f"Set {_hexes(len(self._cells))} to level {self._value}")

    def redo(self) -> None:
        if self._cells:
            self._project.set_level(self._cells, self._value)


# --- paint (palette reference) commands ----------------------------------


class _PaintRefCommand(QUndoCommand):
    """Set each cell's face/wall palette reference, capturing prior refs for undo."""

    _attr = "face_ref"

    def __init__(self, project: Project, cells: Cells, ref: int) -> None:
        super().__init__()
        self._project = project
        self._cells = normalize_cells(cells)
        self._ref = int(ref)
        grid = getattr(project, self._attr)
        self._prior: tuple[int, ...] = tuple(int(grid[c, r]) for c, r in self._cells)

    def _set(self, cells: Cells, ref: int) -> None:
        raise NotImplementedError

    def redo(self) -> None:
        if self._cells:
            self._set(self._cells, self._ref)

    def undo(self) -> None:
        if not self._cells:
            return
        by_ref: dict[int, list[Cell]] = defaultdict(list)
        for cell, ref in zip(self._cells, self._prior, strict=True):
            by_ref[ref].append(cell)
        for ref, group in by_ref.items():
            self._set(group, ref)


class PaintFaceRef(_PaintRefCommand):
    """Paint touched hexes' faces with a palette reference (``DEFAULT_REF`` or id)."""

    _attr = "face_ref"

    def __init__(self, project: Project, cells: Cells, ref: int) -> None:
        super().__init__(project, cells, ref)
        self.setText(f"Paint {_hexes(len(self._cells))}")

    def _set(self, cells: Cells, ref: int) -> None:
        self._project.set_face_ref(cells, ref)


class PaintWallRef(_PaintRefCommand):
    """Paint touched hexes' walls (``INHERIT_REF`` clears to the face color)."""

    _attr = "wall_ref"

    def __init__(self, project: Project, cells: Cells, ref: int) -> None:
        super().__init__(project, cells, ref)
        verb = "Clear walls on" if ref == INHERIT_REF else "Paint walls on"
        self.setText(f"{verb} {_hexes(len(self._cells))}")

    def _set(self, cells: Cells, ref: int) -> None:
        self._project.set_wall_ref(cells, ref)


# --- palette commands ----------------------------------------------------


class AddColor(QUndoCommand):
    """Append a palette color; undo removes it. Redo restores its original id."""

    def __init__(
        self,
        project: Project,
        rgb: tuple[int, int, int],
        name: str,
        source: ColorSource = ColorSource.BUILTIN,
        import_index: int | None = None,
    ) -> None:
        super().__init__()
        self._project = project
        self._rgb = (int(rgb[0]), int(rgb[1]), int(rgb[2]))
        self._name = str(name)
        self._source = source
        self._import_index = import_index
        self._id: int | None = None
        self._position: int | None = None
        self.setText(f"Add color {self._name}")

    @property
    def color_id(self) -> int | None:
        return self._id

    def redo(self) -> None:
        if self._id is None:
            self._id = self._project.add_color(
                self._rgb, self._name, self._source, self._import_index
            )
        else:
            color = PaletteColor(self._id, self._rgb, self._name, self._source, self._import_index)
            self._project.restore_color(color, self._position or len(self._project.palette))

    def undo(self) -> None:
        self._position = self._project.palette.index_of(self._id)
        self._project.remove_color(self._id)


class RemoveColor(QUndoCommand):
    """Remove a palette color (its hexes fall back to DEFAULT); undo restores both."""

    def __init__(self, project: Project, color_id: int) -> None:
        super().__init__()
        self._project = project
        self._id = int(color_id)
        self._color: PaletteColor | None = None
        self._position = 0
        self._face_cells: list[Cell] = []
        self._wall_cells: list[Cell] = []
        self._groove = False
        self.setText("Remove color")

    def redo(self) -> None:
        self._color = self._project.palette.by_id(self._id)
        self._position = self._project.palette.index_of(self._id)
        self._face_cells = _cells_where(self._project.face_ref == self._id)
        self._wall_cells = _cells_where(self._project.wall_ref == self._id)
        self._groove = self._project.groove_ref == self._id
        self._project.remove_color(self._id)

    def undo(self) -> None:
        self._project.restore_color(self._color, self._position)
        if self._face_cells:
            self._project.set_face_ref(self._face_cells, self._id)
        if self._wall_cells:
            self._project.set_wall_ref(self._wall_cells, self._id)
        if self._groove:
            self._project.set_groove_ref(self._id)


class SetColorRgb(QUndoCommand):
    """Change a palette color's RGB (repaints its hexes); consecutive edits merge."""

    def __init__(self, project: Project, color_id: int, rgb: tuple[int, int, int]) -> None:
        super().__init__()
        self._project = project
        self._id = int(color_id)
        self._new = (int(rgb[0]), int(rgb[1]), int(rgb[2]))
        self._old = project.palette.by_id(color_id).rgb
        self.setText("Recolor")

    def redo(self) -> None:
        self._project.set_color_rgb(self._id, self._new)

    def undo(self) -> None:
        self._project.set_color_rgb(self._id, self._old)

    def id(self) -> int:
        return _COLOR_RGB_ID_BASE + (self._id & 0xFFFF)

    def mergeWith(self, other: QUndoCommand) -> bool:  # noqa: N802 - Qt override
        if not isinstance(other, SetColorRgb) or other._id != self._id:
            return False
        self._new = other._new
        return True


class RenameColor(QUndoCommand):
    """Rename a palette color; undo restores the prior name."""

    def __init__(self, project: Project, color_id: int, name: str) -> None:
        super().__init__()
        self._project = project
        self._id = int(color_id)
        self._new = str(name)
        self._old = project.palette.by_id(color_id).name
        self.setText("Rename color")

    def redo(self) -> None:
        self._project.rename_color(self._id, self._new)

    def undo(self) -> None:
        self._project.rename_color(self._id, self._old)


class MoveColor(QUndoCommand):
    """Reorder a palette color; undo moves it back to its prior position."""

    def __init__(self, project: Project, color_id: int, new_position: int) -> None:
        super().__init__()
        self._project = project
        self._id = int(color_id)
        self._new = int(new_position)
        self._old = project.palette.index_of(color_id)
        self.setText("Reorder color")

    def redo(self) -> None:
        self._project.move_color(self._id, self._new)

    def undo(self) -> None:
        self._project.move_color(self._id, self._old)


class SetGrooveRef(QUndoCommand):
    """Set the global groove reference; undo restores the prior one."""

    def __init__(self, project: Project, ref: int) -> None:
        super().__init__()
        self._project = project
        self._new = int(ref)
        self._old = int(project.groove_ref)
        self.setText("Set groove color")

    def redo(self) -> None:
        self._project.set_groove_ref(self._new)

    def undo(self) -> None:
        self._project.set_groove_ref(self._old)


# --- parameter command ---------------------------------------------------


class ChangeParameter(QUndoCommand):
    """Change one editable physical parameter, capturing the prior value for undo.

    The new value is validated at construction (via the model's parameter rules);
    an invalid value raises :class:`~hexdio.model.errors.ValidationError` before the
    command is ever pushed, so the undo stack and model are never left half-applied.
    """

    def __init__(self, project: Project, name: str, new_value: float) -> None:
        super().__init__()
        self._project = project
        self._name = name
        self._new_value = new_value
        self._old_value = getattr(project.parameters, name)
        # Validate up front so construction (not redo) is what fails on bad input.
        project.parameters.with_changes(**{name: new_value})
        self.setText(f"Change {name}")

    def redo(self) -> None:
        self._project.set_parameter(self._name, self._new_value)

    def undo(self) -> None:
        self._project.set_parameter(self._name, self._old_value)

    def id(self) -> int:
        """Stable per-parameter id so consecutive edits of one field merge into one undo."""
        return _PARAM_COMMAND_ID_BASE + (hash(self._name) & 0xFFFF)

    def mergeWith(self, other: QUndoCommand) -> bool:  # noqa: N802 - Qt override
        """Fold a later same-parameter change into this one (keeps undo to a single step)."""
        if not isinstance(other, ChangeParameter) or other._name != self._name:
            return False
        self._new_value = other._new_value
        return True


# --- helpers -------------------------------------------------------------


def _cells_where(mask: np.ndarray) -> list[Cell]:
    """``(col, row)`` int pairs where a ``(cols, rows)`` boolean mask is True."""
    return [(int(c), int(r)) for c, r in zip(*np.where(mask), strict=True)]


def _restore_levels(project: Project, cells: tuple[Cell, ...], prior: tuple[int, ...]) -> None:
    """Restore exact prior levels, grouping equal values into one mutation each."""
    if not cells:
        return
    by_level: dict[int, list[Cell]] = defaultdict(list)
    for cell, level in zip(cells, prior, strict=True):
        by_level[level].append(cell)
    for level, group in by_level.items():
        project.set_level(group, level)


def _hexes(n: int) -> str:
    return f"{n} hex" if n == 1 else f"{n} hexes"
