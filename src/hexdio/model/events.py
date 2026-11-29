"""Framework-free change notifications.

The domain stays headless: it emits plain :class:`ChangeEvent` objects to plain
callbacks (no Qt signals). The Geometry Builder and GUI subscribe and decide how
to react. ``cells`` carries which ``(col, row)`` hexes changed so rebuilds can be
incremental.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum, auto


class ChangeKind(Enum):
    """What kind of change a :class:`ChangeEvent` describes."""

    LEVELS = auto()  # per-hex heights changed (rebuild those columns)
    COLORS = auto()  # per-hex display colors changed (display-only refresh)
    PARAMETERS = auto()  # a physical parameter changed (whole-mesh rescale)


@dataclass(frozen=True)
class ChangeEvent:
    """A single notification emitted by a :class:`~hexdio.model.project.Project` mutator.

    - ``cells`` lists the affected ``(col, row)`` hexes (empty for ``PARAMETERS``).
    - ``parameter_name`` is set only for ``PARAMETERS`` events.
    """

    kind: ChangeKind
    cells: tuple[tuple[int, int], ...] = ()
    parameter_name: str | None = None
