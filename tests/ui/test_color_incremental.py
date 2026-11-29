"""Phase 7 · Step 7 — paint routing + incremental color/level mesh updates."""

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
    return Session(Project(GridSize(4, 4), name="Color"))


@pytest.fixture
def controller(session):
    return EditController(session)


# --- paint tool routing --------------------------------------------------


def test_paint_click_colors_one_hex(session, controller):
    session.set_active_tool(ToolMode.PAINT)
    cid = session.project.add_color((10, 20, 30), "X")
    session.set_active_ref(cid)
    controller.handle((1, 1), InteractionPhase.PRESS, MouseButton.LEFT)
    controller.handle((1, 1), InteractionPhase.RELEASE, MouseButton.LEFT)

    assert session.project.face_rgb_at(1, 1) == (10, 20, 30)
    assert session.engine.undo_stack.count() == 1
    assert session.project.face_rgb_at(0, 0) != (10, 20, 30)


def test_paint_right_resets_to_default_color(session, controller):
    default_rgb = session.project.palette.default_color().rgb

    session.set_active_tool(ToolMode.PAINT)
    cid = session.project.add_color((10, 20, 30), "X")
    session.set_active_ref(cid)
    # Left paints the active color...
    controller.handle((1, 1), InteractionPhase.PRESS, MouseButton.LEFT)
    controller.handle((1, 1), InteractionPhase.RELEASE, MouseButton.LEFT)
    assert session.project.face_rgb_at(1, 1) == (10, 20, 30)
    # ...right resets it to DEFAULT (which resolves to the default color).
    controller.handle((1, 1), InteractionPhase.PRESS, MouseButton.RIGHT)
    controller.handle((1, 1), InteractionPhase.RELEASE, MouseButton.RIGHT)
    assert session.project.face_rgb_at(1, 1) == default_rgb


def test_paint_drag_colors_stroke_as_one_command(session, controller):
    session.set_active_tool(ToolMode.PAINT)
    cid = session.project.add_color((1, 2, 3), "X")
    session.set_active_ref(cid)
    cells = [(0, 0), (0, 1), (1, 1)]
    controller.handle(cells[0], InteractionPhase.PRESS, MouseButton.LEFT)
    for c in cells[1:]:
        controller.handle(c, InteractionPhase.DRAG, MouseButton.LEFT)
    controller.handle(cells[-1], InteractionPhase.RELEASE, MouseButton.LEFT)

    assert all(session.project.face_rgb_at(*c) == (1, 2, 3) for c in cells)
    assert session.engine.undo_stack.count() == 1


# --- incremental display updates ----------------------------------------


def test_color_change_updates_rgb_not_geometry(session):
    cid = session.project.add_color((240, 12, 12), "Red")
    display = DisplayMesh(session.project)
    points_before = np.array(display.polydata.points, copy=True)

    session.project.set_face_ref((2, 2), cid)
    display.apply(session.project, ChangeEvent(ChangeKind.COLORS, ((2, 2),)))

    # Geometry untouched...
    assert np.allclose(display.polydata.points, points_before)
    # ...and that hex's face-slot cells (cap + inset walls) carry the new color.
    # (Groove-slot faces keep the global groove color, so not every cell changes.)
    ids = display.cell_ids_for(2, 2)
    rgb = np.asarray(display.polydata.cell_data["RGB"][ids])
    assert (rgb == [240, 12, 12]).all(axis=1).any()
    # No other hex was recolored.
    other = display.cell_ids_for(0, 0)
    other_rgb = np.asarray(display.polydata.cell_data["RGB"][other])
    assert not (other_rgb == [240, 12, 12]).all(axis=1).any()


def test_level_change_matches_full_rebuild(session):
    display = DisplayMesh(session.project)

    session.project.set_level((1, 2), 4)
    display.apply(session.project, ChangeEvent(ChangeKind.LEVELS, ((1, 2),)))

    fresh = DisplayMesh(session.project)
    assert np.allclose(display.polydata.points, fresh.polydata.points)
    assert np.array_equal(display.polydata.cell_data["RGB"], fresh.polydata.cell_data["RGB"])


def test_parameter_change_matches_full_rebuild(session):
    display = DisplayMesh(session.project)

    session.project.set_parameter("hex_height_mm", 9.0)
    display.apply(
        session.project, ChangeEvent(ChangeKind.PARAMETERS, parameter_name="hex_height_mm")
    )

    fresh = DisplayMesh(session.project)
    assert display.polydata.points.shape == fresh.polydata.points.shape
    assert np.allclose(display.polydata.points, fresh.polydata.points)
