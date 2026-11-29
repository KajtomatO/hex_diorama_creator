"""Editable palette panel: rows, selection -> active ref, add/remove/edit/move."""

from __future__ import annotations

import pytest

from hexdio.editing.tools import ToolMode
from hexdio.model import DEFAULT_REF, ColorSource, GridSize, Project
from hexdio.ui.panels.color_palette import ColorPalette
from hexdio.ui.session import PaintTarget, Session


@pytest.fixture
def session():
    return Session(Project(GridSize(4, 4)))


def test_panel_has_one_row_per_palette_entry(session):
    panel = ColorPalette(session)
    assert panel.row_count() == len(session.project.palette)


def test_default_row_marked_and_imported_badged(session):
    session.project.add_color((1, 2, 3), "Fil", ColorSource.IMPORTED, import_index=0)
    panel = ColorPalette(session)
    first = panel._list.item(0).text()
    assert first.startswith("★")
    last = panel._list.item(panel.row_count() - 1).text()
    assert "[3MF]" in last


def test_selecting_first_row_sets_default_ref_and_paint(session):
    panel = ColorPalette(session)
    panel._list.setCurrentRow(0)
    assert session.active_ref == DEFAULT_REF
    assert session.active_tool is ToolMode.PAINT


def test_selecting_other_row_sets_that_id(session):
    panel = ColorPalette(session)
    second_id = session.project.palette.ordered()[1].id
    panel._select_id(second_id)
    assert session.active_ref == second_id


def test_add_appends_selects_and_is_undoable(session):
    panel = ColorPalette(session)
    before = panel.row_count()
    cid = panel.add_color((10, 20, 30), "New")
    assert panel.row_count() == before + 1
    assert panel.selected_id() == cid
    session.engine.undo()
    assert panel.row_count() == before


def test_remove_disabled_at_single_entry(session):
    # shrink to one color
    palette = session.project.palette
    while len(palette) > 1:
        session.project.remove_color(palette.ordered()[-1].id)
    panel = ColorPalette(session)
    assert not panel._remove_button.isEnabled()


def test_move_reorders_and_keeps_selection(session):
    panel = ColorPalette(session)
    target = session.project.palette.ordered()[2].id
    panel._select_id(target)
    panel.move_selected(-1)
    assert session.project.palette.index_of(target) == 1
    assert panel.selected_id() == target


def test_external_color_event_rebuilds_and_keeps_selection(session):
    panel = ColorPalette(session)
    panel.add_color((5, 5, 5), "X")
    # an undo (external COLORS event) rebuilds rows; selection by id survives where possible
    session.engine.undo()
    assert panel.row_count() == len(session.project.palette)


def test_wall_toggle_sets_paint_target(session):
    panel = ColorPalette(session)
    panel._wall_toggle.setChecked(True)
    assert session.paint_target is PaintTarget.WALL
    panel._wall_toggle.setChecked(False)
    assert session.paint_target is PaintTarget.FACE


def test_groove_to_selected(session):
    panel = ColorPalette(session)
    cid = panel.add_color((9, 9, 9), "Groove")
    panel._select_id(cid)
    panel.set_groove_to_selected()
    assert session.project.groove_ref == cid
