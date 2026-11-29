"""Translate viewport hex interactions into Editing-Engine commands (no VTK/GL).

This controller is the testable bridge between raw picks and undoable edits. It is
render-free: it consumes ``(cell, phase, button)`` tuples and applies edits
**immediately on press** (and once per newly-entered hex during a drag) for snappy
feedback, while wrapping the whole gesture in a ``QUndoStack`` macro so it collapses
to a **single** undo step.

Tool behaviour (left = primary, right = secondary; both are continuous strokes):
- ``ELEVATE``: left raises (+1), right lowers (−1) each touched hex.
- ``PAINT``: left applies the active palette reference, right resets to ``DEFAULT_REF``.
- ``SELECT``: driven via :meth:`select_add` / :meth:`select_remove` /
  :meth:`box_select` / :meth:`box_deselect`.
"""

from __future__ import annotations

from ...editing.commands import AdjustLevels, PaintFaceRef, PaintWallRef
from ...editing.tools import ToolMode
from ...model.palette import DEFAULT_REF, INHERIT_REF
from ..session import PaintTarget, Session
from .interaction import InteractionPhase, MouseButton

__all__ = ["EditController"]


class EditController:
    """Applies edits immediately, coalescing a gesture into one undo macro."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._touched: set[tuple[int, int]] = set()
        self._macro_open = False
        self._stroke_active = False

    def handle(self, cell, phase: InteractionPhase, button: MouseButton) -> None:
        """Apply one interaction event for the session's active tool."""
        tool = self._session.active_tool
        if tool is ToolMode.ELEVATE:
            delta = -1 if button is MouseButton.RIGHT else 1
            self._stroke(cell, phase, lambda c: AdjustLevels(self._session.project, [c], delta))
        elif tool is ToolMode.PAINT:
            project = self._session.project
            if self._session.paint_target is PaintTarget.WALL:
                ref = INHERIT_REF if button is MouseButton.RIGHT else self._session.active_ref
                self._stroke(cell, phase, lambda c: PaintWallRef(project, [c], ref))
            else:
                ref = DEFAULT_REF if button is MouseButton.RIGHT else self._session.active_ref
                self._stroke(cell, phase, lambda c: PaintFaceRef(project, [c], ref))
        # SELECT is handled through the select_* methods.

    # --- immediate stroke (apply on press/drag, one undo macro) ----------

    def _stroke(self, cell, phase: InteractionPhase, build) -> None:
        if phase is InteractionPhase.PRESS:
            self._touched = set()
            self._macro_open = False
            self._stroke_active = True
            self._apply(cell, build)
        elif phase is InteractionPhase.DRAG:
            if self._stroke_active:
                self._apply(cell, build)
        elif phase is InteractionPhase.RELEASE:
            self._end_macro()
            self._stroke_active = False

    def _apply(self, cell, build) -> None:
        if cell is None or cell in self._touched:
            return
        stack = self._session.engine.undo_stack
        if not self._macro_open:
            stack.beginMacro("Edit")
            self._macro_open = True
        self._touched.add(cell)
        # Pushed inside a macro: redo() runs now (immediate feedback), and the whole
        # macro is a single undo step.
        self._session.engine.push(build(cell))

    def _end_macro(self) -> None:
        if self._macro_open:
            self._session.engine.undo_stack.endMacro()
            self._macro_open = False

    # --- selection (Select tool) ----------------------------------------

    def select_add(self, cell) -> None:
        """Add a hex to the selection (left-click in Select mode)."""
        if cell is not None:
            self._session.engine.selection.add([cell])

    def select_remove(self, cell) -> None:
        """Remove a hex from the selection (right-click in Select mode)."""
        if cell is not None:
            self._session.engine.selection.remove([cell])

    def box_select(self, cells) -> None:
        """Add a rubber-band region's cells to the selection (left-drag)."""
        if cells:
            self._session.engine.selection.add(cells)

    def box_deselect(self, cells) -> None:
        """Remove a rubber-band region's cells from the selection (right-drag)."""
        if cells:
            self._session.engine.selection.remove(cells)

    def clear_selection(self) -> None:
        self._session.engine.selection.clear()
