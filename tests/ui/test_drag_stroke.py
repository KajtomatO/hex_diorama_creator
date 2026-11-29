"""Phase 7 · Step 5 — drag-paint coalesces into one undo step (render-free)."""

from __future__ import annotations

import pytest

from hexdio.model.grid import GridSize
from hexdio.model.project import Project
from hexdio.ui.session import Session
from hexdio.ui.viewport.edit_controller import EditController
from hexdio.ui.viewport.interaction import InteractionPhase, MouseButton


@pytest.fixture
def session():
    return Session(Project(GridSize(5, 5), name="Stroke"))


@pytest.fixture
def controller(session):
    return EditController(session)


def _stroke(controller, cells, button=MouseButton.LEFT):
    controller.handle(cells[0], InteractionPhase.PRESS, button)
    for cell in cells[1:]:
        controller.handle(cell, InteractionPhase.DRAG, button)
    controller.handle(cells[-1], InteractionPhase.RELEASE, button)


def test_drag_across_four_hexes_is_one_undo(session, controller):
    cells = [(1, 1), (1, 2), (2, 2), (2, 3)]
    _stroke(controller, cells)

    assert session.engine.undo_stack.count() == 1
    for c in cells:
        assert session.project.level_at(*c) == 1

    session.engine.undo()
    for c in cells:
        assert session.project.level_at(*c) == 0


def test_revisiting_a_hex_does_not_double_apply(session, controller):
    # Cross (1,1) twice within the same stroke.
    _stroke(controller, [(1, 1), (1, 2), (1, 1), (1, 2)])

    assert session.engine.undo_stack.count() == 1
    assert session.project.level_at(1, 1) == 1  # +1 once, not twice
    assert session.project.level_at(1, 2) == 1


def test_single_cell_drag_is_one_command(session, controller):
    _stroke(controller, [(3, 3)])
    assert session.engine.undo_stack.count() == 1
    assert session.project.level_at(3, 3) == 1


def test_drag_with_right_button_lowers_whole_stroke(session, controller):
    # Raise a row first, then lower it in one right-drag.
    _stroke(controller, [(0, 0), (1, 0), (2, 0)], button=MouseButton.LEFT)
    _stroke(controller, [(0, 0), (1, 0), (2, 0)], button=MouseButton.RIGHT)

    assert session.engine.undo_stack.count() == 2
    for col in (0, 1, 2):
        assert session.project.level_at(col, 0) == 0


def test_drag_without_press_is_ignored(session, controller):
    controller.handle((1, 1), InteractionPhase.DRAG, MouseButton.LEFT)
    controller.handle((1, 1), InteractionPhase.RELEASE, MouseButton.LEFT)
    assert session.engine.undo_stack.count() == 0
