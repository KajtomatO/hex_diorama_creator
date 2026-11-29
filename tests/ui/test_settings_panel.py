"""Phase 6 · Step 3 — project settings panel."""

from __future__ import annotations

import pytest

from hexdio.model.grid import GridSize
from hexdio.model.project import Project
from hexdio.ui.panels.settings_panel import SettingsPanel
from hexdio.ui.session import Session


@pytest.fixture
def session():
    return Session(Project(GridSize(5, 6), name="S"))


@pytest.fixture
def panel(session):
    return SettingsPanel(session)


def _commit(panel, name, value):
    spin = panel.spin_for(name)
    spin.setValue(value)
    spin.editingFinished.emit()


def test_change_pushes_command_and_undo_restores(session, panel):
    assert session.project.parameters.hex_width_mm == 8.0

    _commit(panel, "hex_width_mm", 10.0)
    assert session.engine.undo_stack.count() == 1
    assert session.project.parameters.hex_width_mm == 10.0
    assert panel.spin_for("hex_width_mm").value() == 10.0

    session.engine.undo()
    assert session.project.parameters.hex_width_mm == 8.0
    assert panel.spin_for("hex_width_mm").value() == 8.0


def test_invalid_value_rejected_with_feedback(session, panel):
    # groove width must stay < hex width (8.0); 9.0 is invalid.
    _commit(panel, "groove_width_mm", 9.0)

    assert session.engine.undo_stack.count() == 0  # nothing pushed
    assert session.project.parameters.groove_width_mm == 0.5  # model unchanged
    assert panel._error.text()  # inline feedback shown
    assert panel.spin_for("groove_width_mm").value() == 0.5  # field reverted


def test_grid_size_is_read_only(session, panel):
    # Grid is shown as a label (no editable spin boxes), marked fixed.
    assert "5" in panel._grid_label.text()
    assert "6" in panel._grid_label.text()
    assert "fixed" in panel._grid_label.text().lower()


def test_battletech_scale_hint(session, panel):
    # 8 mm = 25% of the 32 mm full BattleTech scale.
    assert "25% BattleTech" in panel._scale_hint.text()
    _commit(panel, "hex_width_mm", 16.0)
    assert "50% BattleTech" in panel._scale_hint.text()


def test_fields_resync_on_project_replace(session, panel):
    session.set_project(Project(GridSize(2, 2), name="Other"))
    # Defaults restored for the new project.
    assert panel.spin_for("hex_width_mm").value() == 8.0
    assert "2 × 2" in panel._grid_label.text()
