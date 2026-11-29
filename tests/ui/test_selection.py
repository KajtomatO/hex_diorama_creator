"""Phase 7 · Step 6 — box/multi-select maths, selection logic, group edits."""

from __future__ import annotations

import numpy as np
import pytest

from hexdio.model.grid import GridSize
from hexdio.model.project import Project
from hexdio.ui.main_window import MainWindow
from hexdio.ui.session import Session
from hexdio.ui.viewport.edit_controller import EditController
from hexdio.ui.viewport.selection_ops import cells_in_rect

# --- pure rubber-band maths ---------------------------------------------


def test_cells_in_rect_encloses_expected():
    pts = np.array([[0, 0], [10, 10], [5, 5], [100, 100]], float)
    idx = cells_in_rect(pts, 2, 2, 20, 20)  # corners any order normalised
    assert set(idx.tolist()) == {1, 2}


def test_cells_in_rect_normalises_corners():
    pts = np.array([[5, 5]], float)
    assert cells_in_rect(pts, 20, 20, 0, 0).tolist() == [0]


def test_cells_in_rect_empty():
    assert cells_in_rect(np.empty((0, 2)), 0, 0, 1, 1).size == 0


# --- selection logic (render-free controller) ---------------------------


@pytest.fixture
def session():
    return Session(Project(GridSize(5, 5), name="Sel"))


@pytest.fixture
def controller(session):
    return EditController(session)


def test_left_click_adds_to_selection(session, controller):
    sel = session.engine.selection
    controller.select_add((1, 1))
    controller.select_add((2, 2))
    assert sel.current() == frozenset({(1, 1), (2, 2)})  # accumulates


def test_right_click_removes_from_selection(session, controller):
    sel = session.engine.selection
    controller.select_add((1, 1))
    controller.select_add((2, 2))
    controller.select_remove((1, 1))
    assert sel.current() == frozenset({(2, 2)})
    controller.select_remove((9, 9))  # absent — no error, unchanged
    assert sel.current() == frozenset({(2, 2)})


def test_miss_clicks_are_noops(session, controller):
    controller.select_add(None)
    controller.select_remove(None)
    assert session.engine.selection.current() == frozenset()


def test_box_select_adds_region(session, controller):
    controller.select_add((4, 4))
    cells = [(0, 0), (0, 1), (1, 0)]
    controller.box_select(cells)
    assert session.engine.selection.current() == frozenset({(4, 4), *cells})


def test_box_deselect_removes_region(session, controller):
    controller.box_select([(0, 0), (0, 1), (1, 0), (1, 1)])
    controller.box_deselect([(0, 0), (1, 0)])
    assert session.engine.selection.current() == frozenset({(0, 1), (1, 1)})


# --- group edits via MainWindow (headless) ------------------------------


@pytest.fixture
def window(settings):
    win = MainWindow(settings=settings)
    yield win
    win.session.mark_saved()
    win.close()


def _select(window, cells):
    window.session.engine.selection.set(cells)


def test_set_selection_level_one_command(window, monkeypatch):
    cells = [(1, 1), (2, 2), (3, 3)]
    _select(window, cells)
    monkeypatch.setattr(window, "_ask_level", lambda: 4)

    window.action_set_level.trigger()
    assert all(window.session.project.level_at(*c) == 4 for c in cells)
    assert window.session.engine.undo_stack.count() == 1

    window.session.engine.undo()
    assert all(window.session.project.level_at(*c) == 0 for c in cells)


def test_raise_and_lower_selection(window):
    cells = [(0, 0), (1, 1)]
    _select(window, cells)
    window.action_raise_sel.trigger()
    window.action_raise_sel.trigger()
    assert all(window.session.project.level_at(*c) == 2 for c in cells)
    window.action_lower_sel.trigger()
    assert all(window.session.project.level_at(*c) == 1 for c in cells)


def test_paint_selection_uses_active_color(window):
    cells = [(2, 0), (2, 1)]
    _select(window, cells)
    cid = window.session.project.add_color((10, 20, 30), "X")
    window.session.set_active_ref(cid)
    window.action_paint_sel.trigger()
    assert all(window.session.project.face_rgb_at(*c) == (10, 20, 30) for c in cells)


def test_clear_selection_action(window):
    _select(window, [(1, 1), (2, 2)])
    window.action_clear_sel.trigger()
    assert window.session.engine.selection.current() == frozenset()


def test_set_level_cancelled_does_nothing(window, monkeypatch):
    _select(window, [(1, 1)])
    monkeypatch.setattr(window, "_ask_level", lambda: None)  # user cancelled
    window.action_set_level.trigger()
    assert window.session.engine.undo_stack.count() == 0


def test_selection_overlay_visible_only_in_select_mode(window):
    from hexdio.editing.tools import ToolMode

    window.session.set_active_tool(ToolMode.SELECT)
    assert not window._selection_overlay.isHidden()
    window.session.set_active_tool(ToolMode.ELEVATE)
    assert window._selection_overlay.isHidden()


def test_selection_cleared_when_leaving_select_mode(window):
    from hexdio.editing.tools import ToolMode

    window.session.set_active_tool(ToolMode.SELECT)
    _select(window, [(0, 0), (1, 1)])
    assert len(window.session.engine.selection) == 2

    window.session.set_active_tool(ToolMode.ELEVATE)  # leaving Select clears it
    assert window.session.engine.selection.current() == frozenset()

    # Switching to Paint also clears.
    window.session.set_active_tool(ToolMode.SELECT)
    _select(window, [(2, 2)])
    window.session.set_active_tool(ToolMode.PAINT)
    assert window.session.engine.selection.current() == frozenset()


def test_selection_overlay_buttons_back_the_actions(window):
    from PySide6.QtWidgets import QToolButton

    buttons = window._selection_overlay.findChildren(QToolButton)
    actions = {b.defaultAction() for b in buttons}
    assert window.action_raise_sel in actions
    assert window.action_clear_sel in actions

    # Triggering the backing action applies to the selection.
    _select(window, [(0, 0), (1, 1)])
    window.action_raise_sel.trigger()
    assert all(window.session.project.level_at(*c) == 1 for c in [(0, 0), (1, 1)])
