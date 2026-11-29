"""Phase 7 · Step 1 — viewport mesh adapter (render-free) + gated render smoke."""

from __future__ import annotations

import numpy as np
import pytest

from hexdio.geometry import build_display_mesh
from hexdio.model.grid import GridSize
from hexdio.model.project import Project
from hexdio.ui.viewport.mesh_adapter import DisplayMesh

from .glprobe import opengl_available


@pytest.fixture
def project():
    proj = Project(GridSize(3, 4), name="Viewport")
    proj.set_level((1, 2), 3)
    proj.set_face_ref((0, 0), proj.add_color((200, 10, 10), "Red"))
    return proj


def test_polydata_matches_display_mesh(project):
    mesh, face_hex_id, face_rgb = build_display_mesh(project)
    display = DisplayMesh(project)

    assert display.n_cells == len(mesh.faces)
    assert display.polydata.cell_data["hex_id"].shape == (len(face_hex_id),)
    assert display.polydata.cell_data["RGB"].shape == (len(face_rgb), 3)
    assert display.polydata.n_points == len(mesh.vertices)


def test_cell_to_coord_roundtrip(project):
    display = DisplayMesh(project)
    grid = project.grid
    # First cell belongs to hex_id 0 -> (0, 0); last to the final hex.
    assert display.cell_to_coord(0) == (0, 0)
    last_hex = grid.cols * grid.rows - 1
    assert display.cell_to_coord(display.n_cells - 1) == divmod(last_hex, grid.rows)


def test_apply_levels_moves_points_without_topology_change(project):
    display = DisplayMesh(project)
    before_pts = np.array(display.polydata.points, copy=True)
    before_cells = display.n_cells

    project.set_level((1, 2), 7)
    from hexdio.model.events import ChangeEvent, ChangeKind

    display.apply(project, ChangeEvent(ChangeKind.LEVELS, ((1, 2),)))

    assert display.n_cells == before_cells  # topology stable
    assert not np.allclose(display.polydata.points, before_pts)  # some Z moved


def test_apply_colors_refreshes_rgb(project):
    display = DisplayMesh(project)
    from hexdio.model.events import ChangeEvent, ChangeKind

    project.set_face_ref((2, 3), project.add_color((5, 6, 7), "C"))
    display.apply(project, ChangeEvent(ChangeKind.COLORS, ((2, 3),)))

    rgb = display.polydata.cell_data["RGB"]
    assert ((rgb == [5, 6, 7]).all(axis=1)).any()


@pytest.mark.skipif(not opengl_available(), reason="no OpenGL/VTK rendering in this environment")
def test_offscreen_render_nonempty(project):
    import pyvista as pv

    display = DisplayMesh(project)
    plotter = pv.Plotter(off_screen=True)
    plotter.add_mesh(display.polydata, scalars="RGB", rgb=True)
    img = plotter.screenshot(return_img=True)
    plotter.close()
    assert img is not None and img.any()
