"""Tool palette: mutually-exclusive Raise/Lower, Paint, and Select tool buttons.

Selecting a button sets the session's active :class:`~hexdio.editing.tools.ToolMode`,
which the viewport (Phase 7) reads to decide what a click does. The buttons are
checkable and grouped so exactly one is active at a time.
"""

from __future__ import annotations

from PySide6.QtWidgets import (
    QButtonGroup,
    QPushButton,
    QSizePolicy,
    QVBoxLayout,
    QWidget,
)

from ...editing.tools import ToolMode
from ..session import Session

__all__ = ["ToolPalette"]

#: (label, mode, objectName, tooltip) for each tool button, in display order.
_TOOLS = (
    (
        "⬍  Raise / Lower",
        ToolMode.ELEVATE,
        "elevateToolButton",
        "Left-drag to raise, right-click to lower a hex.",
    ),
    (
        "🖌  Paint",
        ToolMode.PAINT,
        "paintToolButton",
        "Left-drag to paint hexes with the active color.",
    ),
    (
        "▦  Select",
        ToolMode.SELECT,
        "selectToolButton",
        "Left-click adds, right-click removes; left-drag boxes a region.",
    ),
)


class ToolPalette(QWidget):
    """Checkable tool buttons that drive ``Session.active_tool``."""

    def __init__(self, session: Session, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("ToolPalette")
        self._session = session
        self._buttons: dict[ToolMode, QPushButton] = {}

        layout = QVBoxLayout(self)
        self._group = QButtonGroup(self)
        self._group.setExclusive(True)

        for label, mode, name, tooltip in _TOOLS:
            # QPushButton (not QToolButton) so stylesheet text-align actually left-aligns.
            button = QPushButton(label)
            button.setObjectName(name)
            button.setToolTip(tooltip)
            button.setCheckable(True)
            button.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Fixed)
            button.setMinimumHeight(32)
            button.setStyleSheet("QPushButton { text-align: left; padding-left: 10px; }")
            button.clicked.connect(lambda _checked=False, m=mode: self._session.set_active_tool(m))
            self._group.addButton(button)
            self._buttons[mode] = button
            layout.addWidget(button)
        layout.addStretch(1)

        session.toolChanged.connect(self._reflect_mode)
        self._reflect_mode(session.active_tool)

    def button_for(self, mode: ToolMode) -> QPushButton:
        return self._buttons[mode]

    def _reflect_mode(self, mode: ToolMode) -> None:
        button = self._buttons.get(mode)
        if button is not None and not button.isChecked():
            button.setChecked(True)
