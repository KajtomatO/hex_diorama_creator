"""Editable color palette: the ordered set of colors the project paints with.

The palette is data-driven off ``session.project.palette`` and rebuilds on every
model ``COLORS`` change and project replacement. Selecting a row sets the session's
active palette reference (the ref the Paint tool applies). Add / remove / recolor /
rename / reorder all go through undoable :mod:`hexdio.editing` commands.

Slot 0 is the **default** (marked ★); unpainted hexes and removed-color hexes resolve
to it. Colors imported from a 3MF are badged so they're recognisable. A "Paint walls"
toggle switches the Paint tool between the hex face and its outer walls; the groove
controls choose the global channel color.
"""

from __future__ import annotations

from PySide6.QtCore import Qt
from PySide6.QtGui import QColor, QIcon, QPixmap
from PySide6.QtWidgets import (
    QCheckBox,
    QColorDialog,
    QHBoxLayout,
    QInputDialog,
    QListWidget,
    QListWidgetItem,
    QPushButton,
    QVBoxLayout,
    QWidget,
)

from ...editing import (
    AddColor,
    MoveColor,
    RemoveColor,
    RenameColor,
    SetColorRgb,
    SetGrooveRef,
)
from ...editing.tools import ToolMode
from ...model.events import ChangeEvent, ChangeKind
from ...model.palette import DEFAULT_REF, ColorSource
from ..session import PaintTarget, Session

__all__ = ["ColorPalette"]

_ID_ROLE = Qt.ItemDataRole.UserRole


def _swatch_icon(rgb: tuple[int, int, int]) -> QIcon:
    pix = QPixmap(18, 18)
    pix.fill(QColor(*rgb))
    return QIcon(pix)


class ColorPalette(QWidget):
    """An editable, reorderable palette bound to ``Session`` and its undo stack."""

    def __init__(self, session: Session, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("ColorPalette")
        self._session = session

        layout = QVBoxLayout(self)
        self._list = QListWidget()
        self._list.setObjectName("paletteList")
        self._list.itemSelectionChanged.connect(self._on_selection_changed)
        self._list.itemDoubleClicked.connect(lambda _item: self.edit_selected())
        layout.addWidget(self._list)

        # Edit controls
        row1 = QHBoxLayout()
        self._add_button = _btn("＋ Add", self._on_add)
        self._remove_button = _btn("－ Remove", self.remove_selected)
        row1.addWidget(self._add_button)
        row1.addWidget(self._remove_button)
        layout.addLayout(row1)

        row2 = QHBoxLayout()
        row2.addWidget(_btn("Edit…", self.edit_selected))
        row2.addWidget(_btn("Rename…", self._on_rename))
        row2.addWidget(_btn("↑", lambda: self.move_selected(-1)))
        row2.addWidget(_btn("↓", lambda: self.move_selected(1)))
        layout.addLayout(row2)

        # Paint target + groove
        self._wall_toggle = QCheckBox("Paint walls")
        self._wall_toggle.setObjectName("paintWallsToggle")
        self._wall_toggle.toggled.connect(self._on_wall_toggled)
        layout.addWidget(self._wall_toggle)

        groove_row = QHBoxLayout()
        groove_row.addWidget(_btn("Groove → selected", self.set_groove_to_selected))
        layout.addLayout(groove_row)

        session.activeRefChanged.connect(self._select_ref)
        session.modelChanged.connect(self._on_model_changed)
        session.projectReplaced.connect(self._rebuild)
        session.paintTargetChanged.connect(
            lambda t: self._wall_toggle.setChecked(t is PaintTarget.WALL)
        )
        self._rebuild()

    # --- queries (used by tests) ----------------------------------------

    def row_count(self) -> int:
        return self._list.count()

    def selected_id(self) -> int | None:
        item = self._list.currentItem()
        return None if item is None else int(item.data(_ID_ROLE))

    # --- rebuild / selection sync ---------------------------------------

    def _rebuild(self) -> None:
        keep = self.selected_id()
        self._list.blockSignals(True)
        self._list.clear()
        palette = self._session.project.palette
        for position, color in enumerate(palette.ordered()):
            label = color.name
            if position == 0:
                label = f"★ {label}"
            if color.source is ColorSource.IMPORTED:
                label = f"{label}  [3MF]"
            item = QListWidgetItem(_swatch_icon(color.rgb), label)
            item.setData(_ID_ROLE, color.id)
            self._list.addItem(item)
        self._list.blockSignals(False)
        # restore selection by id, else follow the active ref
        self._select_id(keep if keep is not None else None)
        self._select_ref(self._session.active_ref)
        self._remove_button.setEnabled(len(palette) > 1)

    def _on_model_changed(self, event: ChangeEvent) -> None:
        if event.kind is ChangeKind.COLORS:
            self._rebuild()

    def _select_ref(self, ref: int) -> None:
        if ref == DEFAULT_REF:
            self._select_position(0)
        else:
            self._select_id(ref)

    def _select_id(self, color_id: int | None) -> None:
        if color_id is None:
            return
        for i in range(self._list.count()):
            if int(self._list.item(i).data(_ID_ROLE)) == color_id:
                self._list.setCurrentRow(i)
                return

    def _select_position(self, position: int) -> None:
        if 0 <= position < self._list.count():
            self._list.setCurrentRow(position)

    def _on_selection_changed(self) -> None:
        cid = self.selected_id()
        if cid is None:
            return
        # slot 0 is the default: paint with DEFAULT_REF so hexes track it
        palette = self._session.project.palette
        ref = DEFAULT_REF if palette.index_of(cid) == 0 else cid
        self._session.set_active_ref(ref)
        if self._session.active_tool is not ToolMode.SELECT:
            self._session.set_active_tool(ToolMode.PAINT)

    # --- commands -------------------------------------------------------

    def add_color(self, rgb: tuple[int, int, int], name: str | None = None) -> int | None:
        """Append a palette color (undoable); selects it. Returns its new id."""
        name = name or _rgb_name(rgb)
        cmd = AddColor(self._session.project, rgb, name)
        self._session.engine.push(cmd)
        if cmd.color_id is not None:
            self._select_id(cmd.color_id)
        return cmd.color_id

    def remove_selected(self) -> None:
        cid = self.selected_id()
        if cid is None or len(self._session.project.palette) <= 1:
            return
        self._session.engine.push(RemoveColor(self._session.project, cid))

    def set_selected_rgb(self, rgb: tuple[int, int, int]) -> None:
        cid = self.selected_id()
        if cid is not None:
            self._session.engine.push(SetColorRgb(self._session.project, cid, rgb))

    def rename_selected(self, name: str) -> None:
        cid = self.selected_id()
        if cid is not None:
            self._session.engine.push(RenameColor(self._session.project, cid, name))

    def move_selected(self, delta: int) -> None:
        cid = self.selected_id()
        if cid is None:
            return
        palette = self._session.project.palette
        new_pos = palette.index_of(cid) + delta
        if 0 <= new_pos < len(palette):
            self._session.engine.push(MoveColor(self._session.project, cid, new_pos))
            self._select_id(cid)

    def set_groove_to_selected(self) -> None:
        cid = self.selected_id()
        if cid is None:
            return
        palette = self._session.project.palette
        ref = DEFAULT_REF if palette.index_of(cid) == 0 else cid
        self._session.engine.push(SetGrooveRef(self._session.project, ref))

    # --- dialogs --------------------------------------------------------

    def _on_add(self) -> None:
        start = QColor(*self._session.active_rgb())
        chosen = QColorDialog.getColor(start, self, "Add a color")
        if chosen.isValid():
            self.add_color((chosen.red(), chosen.green(), chosen.blue()))

    def edit_selected(self) -> None:
        cid = self.selected_id()
        if cid is None:
            return
        start = QColor(*self._session.project.palette.by_id(cid).rgb)
        chosen = QColorDialog.getColor(start, self, "Edit color")
        if chosen.isValid():
            self.set_selected_rgb((chosen.red(), chosen.green(), chosen.blue()))

    def _on_rename(self) -> None:
        cid = self.selected_id()
        if cid is None:
            return
        current = self._session.project.palette.by_id(cid).name
        name, ok = QInputDialog.getText(self, "Rename color", "Name:", text=current)
        if ok and name:
            self.rename_selected(name)

    def _on_wall_toggled(self, checked: bool) -> None:  # noqa: FBT001 - Qt slot
        self._session.set_paint_target(PaintTarget.WALL if checked else PaintTarget.FACE)


def _btn(text: str, slot) -> QPushButton:
    button = QPushButton(text)
    button.clicked.connect(lambda _checked=False: slot())
    return button


def _rgb_name(rgb: tuple[int, int, int]) -> str:
    return f"#{rgb[0]:02X}{rgb[1]:02X}{rgb[2]:02X}"
