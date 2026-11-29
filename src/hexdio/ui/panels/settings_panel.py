"""Project Settings panel: live-editable parameters + read-only grid size.

The five physical parameters are edited here post-creation. Each commit is pushed
through the Editing Engine as a :class:`~hexdio.editing.commands.ChangeParameter`,
so parameter edits join the undo history and trigger a geometry rescale. Invalid
values (e.g. groove width ≥ hex width) are rejected with inline feedback and the
field reverts to the model's current value. The grid size is shown read-only — it
is immutable after creation.
"""

from __future__ import annotations

from PySide6.QtWidgets import (
    QDoubleSpinBox,
    QFormLayout,
    QLabel,
    QVBoxLayout,
    QWidget,
)

from ...editing.commands import ChangeParameter
from ...model.errors import ValidationError
from ...model.events import ChangeEvent, ChangeKind
from ..session import Session

__all__ = ["SettingsPanel", "BATTLETECH_FULL_SCALE_MM"]

#: Full-scale BattleTech hex flat-to-flat width; 8 mm ≈ 25% of this.
BATTLETECH_FULL_SCALE_MM = 32.0

#: (label, attribute, single-step) for each editable parameter.
_PARAM_FIELDS = (
    ("Hex width", "hex_width_mm", 0.5),
    ("Hex height (per level)", "hex_height_mm", 0.5),
    ("Plate min thickness", "plate_min_thickness_mm", 0.5),
    ("Groove width", "groove_width_mm", 0.1),
    ("Groove depth", "groove_depth_mm", 0.1),
)


class SettingsPanel(QWidget):
    """Edits live parameters via ``ChangeParameter``; shows grid size read-only."""

    def __init__(self, session: Session, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("SettingsPanel")
        self._session = session
        self._syncing = False
        self._spins: dict[str, QDoubleSpinBox] = {}

        layout = QVBoxLayout(self)
        form = QFormLayout()
        layout.addLayout(form)

        # BattleTech scale hint — sits directly under the hex-width field.
        self._scale_hint = QLabel()
        self._scale_hint.setObjectName("battletechHint")
        self._scale_hint.setStyleSheet("color: #555;")

        for label, attr, step in _PARAM_FIELDS:
            spin = QDoubleSpinBox()
            spin.setObjectName(f"{attr}Spin")
            spin.setRange(0.01, 1000.0)
            spin.setDecimals(2)
            spin.setSingleStep(step)
            spin.setSuffix(" mm")
            spin.setKeyboardTracking(False)
            # Commit live (arrow steps included). keyboardTracking=False means typing
            # commits on Enter/focus-out; consecutive same-field edits merge to one undo.
            spin.valueChanged.connect(lambda _value, a=attr: self._commit(a))
            self._spins[attr] = spin
            form.addRow(label, spin)
            if attr == "hex_width_mm":
                # Live hint that tracks the spinbox value (arrows included), not just commits.
                spin.valueChanged.connect(lambda *_: self._update_scale_hint())
                form.addRow("", self._scale_hint)

        self._grid_label = QLabel()
        self._grid_label.setObjectName("gridSizeLabel")
        form.addRow("Grid size", self._grid_label)

        self._error = QLabel()
        self._error.setObjectName("settingsError")
        self._error.setStyleSheet("color: #c0392b;")
        self._error.setWordWrap(True)
        layout.addWidget(self._error)
        layout.addStretch(1)

        session.projectReplaced.connect(self._refresh)
        session.modelChanged.connect(self._on_model_changed)
        self._refresh()

    # --- accessors (used by tests) --------------------------------------

    def spin_for(self, name: str) -> QDoubleSpinBox:
        return self._spins[name]

    # --- commit / sync ---------------------------------------------------

    def _commit(self, name: str) -> None:
        if self._syncing:
            return
        value = self._spins[name].value()
        if value == getattr(self._session.project.parameters, name):
            return  # no real change
        try:
            command = ChangeParameter(self._session.project, name, value)
        except ValidationError as exc:
            self._error.setText(str(exc))
            self._set_field(name, getattr(self._session.project.parameters, name))
            return
        self._error.clear()
        self._session.engine.push(command)
        self._update_scale_hint()

    def _on_model_changed(self, event: ChangeEvent) -> None:
        if event.kind is ChangeKind.PARAMETERS:
            self._refresh_fields()

    def _refresh(self) -> None:
        self._refresh_fields()
        grid = self._session.project.grid
        self._grid_label.setText(f"{grid.cols} × {grid.rows} (fixed)")
        self._error.clear()

    def _refresh_fields(self) -> None:
        params = self._session.project.parameters
        for attr, spin in self._spins.items():
            self._set_field(attr, getattr(params, attr), spin=spin)
        self._update_scale_hint()

    def _set_field(self, name: str, value: float, spin: QDoubleSpinBox | None = None) -> None:
        spin = spin or self._spins[name]
        self._syncing = True
        try:
            spin.setValue(value)
        finally:
            self._syncing = False

    def _update_scale_hint(self) -> None:
        # Read the live spinbox value so the hint tracks arrow steps and typing,
        # not only committed (Enter / focus-out) changes.
        width = self._spins["hex_width_mm"].value()
        percent = width / BATTLETECH_FULL_SCALE_MM * 100.0
        self._scale_hint.setText(f"{width:g} mm = {percent:.0f}% BattleTech scale")
