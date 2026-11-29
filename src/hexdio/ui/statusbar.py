"""Status-bar controller: hover readout, hex count, dirty marker, total height.

Wraps a :class:`QStatusBar` and exposes small setters the rest of the shell calls.
Hover wiring lands in Phase 7; the count / dirty / height readouts are fed now. The
total-height readout (max level · hex height + plate thickness) is the informational
mitigation for very tall, unprintable stacks — there is no hard cap on levels.
"""

from __future__ import annotations

from PySide6.QtWidgets import QLabel, QStatusBar

from ..model.project import Project

__all__ = ["StatusBarController", "total_height_mm"]


def total_height_mm(project: Project) -> float:
    """Tallest stack in mm: ``max_level · hex_height + plate_min_thickness``."""
    params = project.parameters
    max_level = int(project.levels.max()) if project.levels.size else 0
    return max_level * params.hex_height_mm + params.plate_min_thickness_mm


class StatusBarController:
    """Owns the labels shown in the main window's status bar."""

    def __init__(self, status_bar: QStatusBar) -> None:
        self._bar = status_bar
        self._hover = QLabel()
        self._hover.setObjectName("hoverLabel")
        self._height = QLabel()
        self._height.setObjectName("heightLabel")
        self._count = QLabel()
        self._count.setObjectName("hexCountLabel")
        self._dirty = QLabel()
        self._dirty.setObjectName("dirtyLabel")

        # Left: transient hover readout. Right (permanent): persistent stats.
        self._bar.addWidget(self._hover, 1)
        self._bar.addPermanentWidget(self._height)
        self._bar.addPermanentWidget(self._count)
        self._bar.addPermanentWidget(self._dirty)

        self.set_hover(None)
        self.set_hex_count(0)
        self.set_total_height_mm(0.0)
        self.set_dirty(False)

    def set_hover(self, cell: tuple[int, int] | None, level: int | None = None) -> None:
        """Show the hovered ``(col, row)`` and its level, or a placeholder if none."""
        if cell is None:
            self._hover.setText("Hover: —")
        else:
            col, row = cell
            suffix = "" if level is None else f"  ·  level {level}"
            self._hover.setText(f"Hover: ({col}, {row}){suffix}")

    def set_hex_count(self, n: int) -> None:
        self._count.setText(f"{n} hexes")

    def set_total_height_mm(self, height: float) -> None:
        self._height.setText(f"Max height: {height:.1f} mm")

    def set_dirty(self, dirty: bool) -> None:  # noqa: FBT001 - simple setter
        self._dirty.setText("Modified *" if dirty else "Saved")
