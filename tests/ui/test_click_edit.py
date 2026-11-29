"""Phase 7 · Step 4 — click raise/lower via the edit controller (render-free)."""

from __future__ import annotations

import numpy as np
import pytest

from hexdio.editing.tools import ToolMode
from hexdio.model.events import ChangeEvent, ChangeKind
from hexdio.model.grid import GridSize
from hexdio.model.project import Project
from hexdio.ui.session import Session
from hexdio.ui.viewport.edit_controller import EditController
from hexdio.ui.viewport.interaction import InteractionPhase, MouseButton
from hexdio.ui.viewport.mesh_adapter import DisplayMesh


@pytest.fixture
def session():
    return Session(Project(GridSize(4, 4), name="Edit"))


@pytest.fixture
def controller(session):
    return EditController(session)


def _click(controller, cell, button):
    controller.handle(cell, InteractionPhase.PRESS, button)
    controller.handle(cell, InteractionPhase.RELEASE, button)


def test_left_click_raises_and_undo_reverts(session, controller):
    _click(controller, (1, 1), MouseButton.LEFT)
    assert session.project.level_at(1, 1) == 1
    assert session.engine.undo_stack.count() == 1

    session.engine.undo()
    assert session.project.level_at(1, 1) == 0


def test_right_click_lowers(session, controller):
    _click(controller, (2, 2), MouseButton.LEFT)
    _click(controller, (2, 2), MouseButton.LEFT)
    assert session.project.level_at(2, 2) == 2

    _click(controller, (2, 2), MouseButton.RIGHT)
    assert session.project.level_at(2, 2) == 1


def test_right_click_clamps_at_zero(session, controller):
    _click(controller, (0, 0), MouseButton.RIGHT)
    assert session.project.level_at(0, 0) == 0  # clamped, never negative


def test_press_on_miss_does_nothing(session, controller):
    controller.handle(None, InteractionPhase.PRESS, MouseButton.LEFT)
    controller.handle(None, InteractionPhase.RELEASE, MouseButton.LEFT)
    assert session.engine.undo_stack.count() == 0


def test_non_elevate_tool_ignores_clicks(session, controller):
    session.set_active_tool(ToolMode.SELECT)
    _click(controller, (1, 1), MouseButton.LEFT)
    assert session.project.level_at(1, 1) == 0
    assert session.engine.undo_stack.count() == 0


def test_display_mesh_reflects_new_level(session, controller):
    display = DisplayMesh(session.project)
    before = np.array(display.polydata.points, copy=True)

    _click(controller, (1, 1), MouseButton.LEFT)
    display.apply(session.project, ChangeEvent(ChangeKind.LEVELS, ((1, 1),)))

    assert not np.allclose(display.polydata.points, before)  # cap z moved up
