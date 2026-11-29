"""Shared viewport-interaction vocabulary (no VTK/GL).

The viewport translates raw mouse events into a resolved hex ``(col, row)`` plus an
:class:`InteractionPhase`, and emits ``hex_interaction(cell, phase)``. Steps 4–6
consume ``PRESS`` / ``DRAG`` / ``RELEASE`` to edit; the status bar consumes ``HOVER``.
``cell`` is ``None`` when the pick missed the diorama (background / sentinel hex).
"""

from __future__ import annotations

from enum import Enum, auto

__all__ = ["InteractionPhase", "MouseButton"]


class InteractionPhase(Enum):
    """The phase of a hex interaction reported by the viewport."""

    HOVER = auto()  # cursor moved over a hex (no button)
    PRESS = auto()  # a button was pressed on a hex
    DRAG = auto()  # cursor moved to a hex with a button held
    RELEASE = auto()  # button released (end of a click or stroke)


class MouseButton(Enum):
    """Which mouse button drives a press/drag/release (``NONE`` for hover)."""

    NONE = auto()
    LEFT = auto()  # raise / paint / select
    RIGHT = auto()  # lower (Raise/Lower tool)
