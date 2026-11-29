"""Editing engine: undo stack, selection set, and drag-stroke coalescing.

:class:`EditingEngine` is the Application-layer façade between user intents and the
Domain Model. It owns a Qt :class:`QUndoStack`, the current :class:`Selection`, and
the in-progress stroke. All edits flow through here as :class:`QUndoCommand`s so they
are uniformly undoable. This layer imports Qt but never VTK/PyVista.
"""

from __future__ import annotations

from PySide6.QtGui import QUndoCommand, QUndoStack

from ..model.project import Cell, Project
from .commands import AdjustLevels, PaintFaceRef, SetLevels, normalize_cells
from .selection import Selection
from .tools import Tool

__all__ = ["EditingEngine"]


class EditingEngine:
    """Owns the undo stack, the selection, and the active drag-stroke."""

    def __init__(self, project: Project) -> None:
        self._project = project
        self._stack = QUndoStack()
        self.selection = Selection()
        self._stroke_tool: Tool | None = None
        self._stroke_cells: dict[Cell, None] = {}

    # --- undo stack ------------------------------------------------------

    def push(self, command: QUndoCommand) -> None:
        """Push (and immediately apply) a command onto the undo stack."""
        self._stack.push(command)

    def undo(self) -> None:
        self._stack.undo()

    def redo(self) -> None:
        self._stack.redo()

    @property
    def can_undo(self) -> bool:
        return self._stack.canUndo()

    @property
    def can_redo(self) -> bool:
        return self._stack.canRedo()

    @property
    def undo_stack(self) -> QUndoStack:
        """The underlying Qt stack (for wiring menu actions in the GUI shell)."""
        return self._stack

    # --- apply-to-selection helpers --------------------------------------

    def adjust_selection(self, delta: int) -> None:
        """Raise/lower every selected hex by ``delta`` as one command."""
        cells = self.selection.current()
        if cells:
            self.push(AdjustLevels(self._project, cells, delta))

    def set_selection_level(self, value: int) -> None:
        """Set every selected hex to ``value`` as one command."""
        cells = self.selection.current()
        if cells:
            self.push(SetLevels(self._project, cells, value))

    def paint_selection(self, ref: int) -> None:
        """Paint every selected hex's face with palette reference ``ref`` as one command."""
        cells = self.selection.current()
        if cells:
            self.push(PaintFaceRef(self._project, cells, ref))

    # --- drag-stroke coalescing ------------------------------------------

    def begin_stroke(self, tool: Tool) -> None:
        """Start a drag-stroke with ``tool``; accumulates touched cells until end."""
        self._stroke_tool = tool
        self._stroke_cells = {}

    def stroke_touch(self, cell: Cell) -> None:
        """Record a hex touched during the active stroke (repeats are ignored)."""
        if self._stroke_tool is None:
            raise RuntimeError("stroke_touch() called with no active stroke")
        (norm,) = normalize_cells(cell)
        self._stroke_cells.setdefault(norm, None)

    def end_stroke(self) -> None:
        """Finish the stroke, pushing one coalesced command (or nothing if empty)."""
        tool, cells = self._stroke_tool, tuple(self._stroke_cells)
        self._stroke_tool = None
        self._stroke_cells = {}
        if tool is None:
            raise RuntimeError("end_stroke() called with no active stroke")
        if cells:
            self.push(tool.build(self._project, cells))
