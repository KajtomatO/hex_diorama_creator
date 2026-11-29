"""Active-tool descriptors that turn a set of touched cells into a command.

A tool is the user's chosen action (raise, lower, paint…). The viewport (Phase 7)
selects a tool and feeds touched cells to the engine's stroke API; on stroke end the
tool builds the single coalesced :class:`QUndoCommand` for all of them.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum, auto

from PySide6.QtGui import QUndoCommand

from ..model.project import Cells, Project
from .commands import AdjustLevels, PaintFaceRef

__all__ = ["AdjustTool", "PaintTool", "Tool", "ToolMode"]


class ToolMode(Enum):
    """Which editing interaction a viewport click performs (set in the tool palette).

    The viewport (Phase 7) maps a mode + mouse button to a concrete command/tool:
    ``ELEVATE`` builds an :class:`AdjustTool` (sign from the button), ``PAINT`` a
    :class:`PaintTool` with the active palette reference, and ``SELECT`` drives the
    selection.
    """

    ELEVATE = auto()  # left-click raises, right-click lowers
    PAINT = auto()  # apply the active color
    SELECT = auto()  # click / box select hexes for group edits


class Tool:
    """Base tool: builds the command produced by applying it to ``cells``."""

    def build(self, project: Project, cells: Cells) -> QUndoCommand:
        raise NotImplementedError


@dataclass(frozen=True)
class AdjustTool(Tool):
    """Raise (``delta > 0``) or lower (``delta < 0``) touched hexes by ``delta``."""

    delta: int

    def build(self, project: Project, cells: Cells) -> QUndoCommand:
        return AdjustLevels(project, cells, self.delta)


@dataclass(frozen=True)
class PaintTool(Tool):
    """Paint touched hexes' faces with a palette reference (``DEFAULT_REF`` or id)."""

    ref: int

    def build(self, project: Project, cells: Cells) -> QUndoCommand:
        return PaintFaceRef(project, cells, self.ref)
