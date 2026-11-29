"""New-Project dialog: pick the (immutable) grid size and initial parameters.

Grid size is fixed for the life of a project, so it is only ever chosen here.
The five physical parameters seed the project and stay live-editable afterwards
in the Settings panel. Values are validated against the domain value objects on
accept, with inline feedback, so the dialog can only produce a valid project.
"""

from __future__ import annotations

from PySide6.QtWidgets import (
    QDialog,
    QDialogButtonBox,
    QDoubleSpinBox,
    QFormLayout,
    QGroupBox,
    QLabel,
    QLineEdit,
    QSpinBox,
    QVBoxLayout,
    QWidget,
)

from ...model.errors import ValidationError
from ...model.grid import MAX_GRID_DIM, GridSize
from ...model.parameters import Parameters
from ...model.project import Project

__all__ = ["NewProjectDialog"]

#: (label, attribute, step, suffix) for each editable physical parameter.
_PARAM_FIELDS = (
    ("Hex width", "hex_width_mm", 0.5),
    ("Hex height (per level)", "hex_height_mm", 0.5),
    ("Plate min thickness", "plate_min_thickness_mm", 0.5),
    ("Groove width", "groove_width_mm", 0.1),
    ("Groove depth", "groove_depth_mm", 0.1),
)


class NewProjectDialog(QDialog):
    """Collects grid size + initial parameters for a brand-new project."""

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("NewProjectDialog")
        self.setWindowTitle("New Project")
        self._project: Project | None = None

        layout = QVBoxLayout(self)

        self._name_edit = QLineEdit("Untitled")
        self._name_edit.setObjectName("nameEdit")
        name_form = QFormLayout()
        name_form.addRow("Name", self._name_edit)
        layout.addLayout(name_form)

        layout.addWidget(self._build_grid_group())
        layout.addWidget(self._build_params_group())

        self._error = QLabel()
        self._error.setObjectName("errorLabel")
        self._error.setStyleSheet("color: #c0392b;")
        self._error.setWordWrap(True)
        layout.addWidget(self._error)

        buttons = QDialogButtonBox(
            QDialogButtonBox.StandardButton.Ok | QDialogButtonBox.StandardButton.Cancel
        )
        buttons.accepted.connect(self._on_accept)
        buttons.rejected.connect(self.reject)
        layout.addWidget(buttons)

    def _build_grid_group(self) -> QGroupBox:
        group = QGroupBox("Grid size (fixed after creation)")
        form = QFormLayout(group)
        self._cols = QSpinBox()
        self._cols.setObjectName("colsSpin")
        self._cols.setRange(1, MAX_GRID_DIM)
        self._cols.setValue(8)
        self._rows = QSpinBox()
        self._rows.setObjectName("rowsSpin")
        self._rows.setRange(1, MAX_GRID_DIM)
        self._rows.setValue(8)
        form.addRow("Columns", self._cols)
        form.addRow("Rows", self._rows)
        return group

    def _build_params_group(self) -> QGroupBox:
        group = QGroupBox("Parameters (mm, live-editable later)")
        form = QFormLayout(group)
        defaults = Parameters()
        self._param_spins: dict[str, QDoubleSpinBox] = {}
        for label, attr, step in _PARAM_FIELDS:
            spin = QDoubleSpinBox()
            spin.setObjectName(f"{attr}Spin")
            spin.setRange(0.01, 1000.0)
            spin.setDecimals(2)
            spin.setSingleStep(step)
            spin.setSuffix(" mm")
            spin.setValue(getattr(defaults, attr))
            self._param_spins[attr] = spin
            form.addRow(label, spin)
        return group

    # --- result ----------------------------------------------------------

    def grid_size(self) -> GridSize:
        return GridSize(self._cols.value(), self._rows.value())

    def parameters(self) -> Parameters:
        return Parameters(**{attr: spin.value() for attr, spin in self._param_spins.items()})

    def project(self) -> Project | None:
        """The project built on accept, or ``None`` if the dialog was cancelled."""
        return self._project

    def _on_accept(self) -> None:
        try:
            grid = self.grid_size()
            params = self.parameters()
        except ValidationError as exc:
            self._error.setText(str(exc))
            return
        name = self._name_edit.text().strip() or "Untitled"
        self._project = Project(grid, params, name=name)
        self.accept()
