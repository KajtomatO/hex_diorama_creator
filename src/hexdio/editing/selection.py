"""Selection set — which hexes group edits (level/color/set-to-value) apply to.

A plain unordered set of ``(col, row)`` cells. The viewport (Phase 7) drives it via
single click (:meth:`set`), shift-click (:meth:`add`/:meth:`toggle`), and box-drag
(:meth:`box_set`); the engine's ``*_selection`` helpers turn the current set into a
single command.
"""

from __future__ import annotations

from ..model.project import Cell, Cells
from .commands import normalize_cells

__all__ = ["Selection"]


class Selection:
    """A mutable set of selected ``(col, row)`` cells."""

    def __init__(self) -> None:
        self._cells: set[Cell] = set()

    def set(self, cells: Cells) -> None:
        """Replace the selection with ``cells``."""
        self._cells = set(normalize_cells(cells))

    def add(self, cells: Cells) -> None:
        """Add ``cells`` to the selection."""
        self._cells.update(normalize_cells(cells))

    def toggle(self, cells: Cells) -> None:
        """Toggle each cell's membership (selected → deselected and vice versa)."""
        self._cells ^= set(normalize_cells(cells))

    def remove(self, cells: Cells) -> None:
        """Remove ``cells`` from the selection (absent cells are ignored)."""
        self._cells.difference_update(normalize_cells(cells))

    def clear(self) -> None:
        """Empty the selection."""
        self._cells.clear()

    def box_set(self, cells: Cells) -> None:
        """Replace the selection with a box-drag's covered ``cells``."""
        self.set(cells)

    def current(self) -> frozenset[Cell]:
        """A snapshot of the currently selected cells."""
        return frozenset(self._cells)

    def __contains__(self, cell: object) -> bool:
        return cell in self._cells

    def __len__(self) -> int:
        return len(self._cells)
