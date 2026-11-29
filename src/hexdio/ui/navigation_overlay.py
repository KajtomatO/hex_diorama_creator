"""A floating navigation panel overlaid on the top-right of the 3D view.

Shows a short "how to navigate" legend (with the shortcuts that drive the same
actions), the view presets (Top / Iso / Front / Fit), and 90° rotate arrows. Buttons
are backed by the shared :class:`QAction`s so they mirror menu/shortcut behaviour.
"""

from __future__ import annotations

from PySide6.QtCore import Qt
from PySide6.QtGui import QAction
from PySide6.QtWidgets import (
    QFrame,
    QGridLayout,
    QHBoxLayout,
    QLabel,
    QToolButton,
    QVBoxLayout,
    QWidget,
)

__all__ = ["NavigationOverlay", "NAV_HELP"]

NAV_HELP = (
    "Navigate\n"
    "• Left / Right-drag: tool\n"
    "• Shift+Left: orbit\n"
    "• Ctrl+Left: pan\n"
    "• Ctrl+Shift+Left: spin\n"
    "• Middle-drag: pan · Wheel: zoom"
)


def _button(action: QAction) -> QToolButton:
    b = QToolButton()
    b.setDefaultAction(action)
    b.setToolButtonStyle(Qt.ToolButtonStyle.ToolButtonTextOnly)
    return b


class NavigationOverlay(QFrame):
    """Legend + view-preset + rotate buttons, parked top-right of the viewport."""

    def __init__(
        self,
        preset_actions: list[QAction],
        rotate_actions: list[QAction],
        parent: QWidget | None = None,
    ) -> None:
        super().__init__(parent)
        self.setObjectName("navigationOverlay")
        self.setStyleSheet(
            "#navigationOverlay { background: rgba(30, 34, 38, 200); border-radius: 6px; }"
            "QLabel { color: #f0f0f0; }"
            "QToolButton { color: #111; background: #e8e8e8; border: 1px solid #999;"
            " border-radius: 3px; padding: 2px 8px; }"
            "QToolButton:hover { background: #ffffff; }"
        )
        outer = QVBoxLayout(self)
        outer.setContentsMargins(8, 8, 8, 8)
        outer.setSpacing(4)

        legend = QLabel(NAV_HELP)
        legend.setObjectName("navLegend")
        outer.addWidget(legend)

        presets = QHBoxLayout()
        presets.setSpacing(2)
        for action in preset_actions:
            presets.addWidget(_button(action))
        outer.addLayout(presets)

        # Rotate arrows in a small cross (tilt up / rotate left,right / tilt down).
        rotate = QGridLayout()
        rotate.setSpacing(2)
        tilt_up, tilt_down, rot_left, rot_right = (
            rotate_actions[2],
            rotate_actions[3],
            rotate_actions[0],
            rotate_actions[1],
        )
        rotate.addWidget(_button(tilt_up), 0, 1)
        rotate.addWidget(_button(rot_left), 1, 0)
        rotate.addWidget(_button(rot_right), 1, 2)
        rotate.addWidget(_button(tilt_down), 2, 1)
        outer.addLayout(rotate)

    def place(self, margin: int = 8) -> None:
        """Park the overlay against the top-right edge of its parent."""
        self.adjustSize()
        parent = self.parentWidget()
        if parent is not None:
            self.move(max(margin, parent.width() - self.width() - margin), margin)
        self.raise_()
