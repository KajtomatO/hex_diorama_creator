"""A small floating toolbar of selection group-ops, overlaid on the viewport.

Shown in the top-left of the 3D view **only while the Select tool is active**, it
mirrors the selection actions (raise / lower / set level / paint / clear) as buttons
so group edits are reachable without diving into the Edit menu. Each button is backed
by the same :class:`QAction` as the menu item, so state and behaviour stay in sync.
"""

from __future__ import annotations

from PySide6.QtGui import QAction
from PySide6.QtWidgets import QFrame, QToolButton, QVBoxLayout, QWidget

__all__ = ["SelectionOverlay"]


class SelectionOverlay(QFrame):
    """Floating, show-on-select toolbar of selection group operations."""

    def __init__(self, actions: list[QAction], parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("selectionOverlay")
        self.setStyleSheet(
            "#selectionOverlay { background: rgba(30, 34, 38, 200); border-radius: 6px; }"
            "QToolButton { color: #111; background: #e8e8e8; border: 1px solid #999;"
            " border-radius: 3px; padding: 4px 10px; text-align: left; }"
            "QToolButton:hover { background: #ffffff; }"
        )
        layout = QVBoxLayout(self)
        layout.setContentsMargins(6, 6, 6, 6)
        layout.setSpacing(2)
        for action in actions:
            button = QToolButton(self)
            button.setDefaultAction(action)
            button.setToolButtonStyle(button.toolButtonStyle().ToolButtonTextOnly)
            layout.addWidget(button)
        self.hide()

    def place(self, margin: int = 8) -> None:
        """Park the overlay in the top-left of its parent and bring it to front."""
        self.move(margin, margin)
        self.adjustSize()
        self.raise_()
