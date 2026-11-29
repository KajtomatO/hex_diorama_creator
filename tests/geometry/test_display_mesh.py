"""Display mesh: per-face hex tagging and the coloring rules.

Coloring rules (view-only):
  cap + inset ("groove") walls   -> hex face color
  channel floor + wall spill band -> groove color (or face color if groove disabled)
  lower hex wall + base           -> wall color (inherits face color when unset)
"""

import subprocess
import sys

import numpy as np

from hexdio.geometry import build_display_mesh, cell_to_hex_id, hex_id_to_cell
from hexdio.geometry.hexprism import (
    HEX_DISPLAY_FACE_SLOT,
    SLOT_FACE,
    SLOT_GROOVE,
    SLOT_WALL,
)
from hexdio.model import GridSize, Project

_FACES_PER_HEX = len(HEX_DISPLAY_FACE_SLOT)


def _hex_face_rgb(rgb, face_hex_id, hid):
    """The (faces_per_hex, 3) color block and the slot pattern for one hex."""
    return rgb[face_hex_id == hid], HEX_DISPLAY_FACE_SLOT


def test_face_arrays_length_matches_face_count():
    mesh, face_hex_id, face_rgb = build_display_mesh(Project(GridSize(5, 5)))
    assert len(face_hex_id) == len(mesh.faces)
    assert face_rgb.shape == (len(mesh.faces), 3)
    assert face_rgb.dtype == np.uint8


def test_every_face_belongs_to_a_valid_hex():
    grid = GridSize(4, 6)
    _, face_hex_id, _ = build_display_mesh(Project(grid))
    assert face_hex_id.min() >= 0
    assert face_hex_id.max() < grid.cols * grid.rows
    # each hex contributes exactly _FACES_PER_HEX faces
    counts = np.bincount(face_hex_id)
    assert np.all(counts == _FACES_PER_HEX)
    for hid in np.unique(face_hex_id):
        col, row = hex_id_to_cell(int(hid), grid)
        assert 0 <= col < grid.cols and 0 <= row < grid.rows


def test_hex_id_round_trips():
    grid = GridSize(7, 5)
    for col in range(grid.cols):
        for row in range(grid.rows):
            hid = cell_to_hex_id(col, row, grid)
            assert hex_id_to_cell(hid, grid) == (col, row)


def test_face_color_applies_to_cap_and_inset_walls():
    grid = GridSize(5, 5)
    project = Project(grid)
    cid = project.add_color((10, 200, 40), "Face")
    project.set_face_ref((2, 3), cid)
    _, ids, rgb = build_display_mesh(project)
    block, slots = _hex_face_rgb(rgb, ids, cell_to_hex_id(2, 3, grid))
    assert np.all(block[slots == SLOT_FACE] == (10, 200, 40))


def test_groove_color_applies_to_floor_and_band():
    grid = GridSize(3, 3)
    project = Project(grid)
    cid = project.add_color((33, 44, 55), "Groove")
    project.set_groove_ref(cid)
    _, ids, rgb = build_display_mesh(project)
    block, slots = _hex_face_rgb(rgb, ids, cell_to_hex_id(1, 1, grid))
    assert np.all(block[slots == SLOT_GROOVE] == (33, 44, 55))


def test_disabling_groove_color_inherits_face_color():
    grid = GridSize(3, 3)
    project = Project(grid)
    cid = project.add_color((120, 130, 140), "Face")
    project.set_face_ref((1, 1), cid)
    project.set_groove_color_enabled(False)
    _, ids, rgb = build_display_mesh(project)
    block, slots = _hex_face_rgb(rgb, ids, cell_to_hex_id(1, 1, grid))
    assert np.all(block[slots == SLOT_GROOVE] == (120, 130, 140))


def test_wall_color_defaults_to_face_then_overrides():
    grid = GridSize(3, 3)
    project = Project(grid)
    face = project.add_color((10, 20, 30), "Face")
    wall = project.add_color((200, 100, 50), "Wall")
    project.set_face_ref((1, 1), face)
    _, ids, rgb = build_display_mesh(project)
    block, slots = _hex_face_rgb(rgb, ids, cell_to_hex_id(1, 1, grid))
    assert np.all(block[slots == SLOT_WALL] == (10, 20, 30))  # inherits face

    project.set_wall_ref((1, 1), wall)
    _, ids, rgb = build_display_mesh(project)
    block, slots = _hex_face_rgb(rgb, ids, cell_to_hex_id(1, 1, grid))
    assert np.all(block[slots == SLOT_WALL] == (200, 100, 50))  # explicit


def test_importing_geometry_pulls_in_no_qt_or_vtk():
    # Fresh interpreter so the check is independent of modules other tests (e.g. the
    # Qt-using editing suite) have already loaded into this process's sys.modules.
    code = (
        "import sys, importlib; importlib.import_module('hexdio.geometry'); "
        "bad = sorted(n for n in sys.modules "
        "if n.split('.', 1)[0] in {'PySide6', 'vtk', 'pyvista', 'pyvistaqt'}); "
        "assert not bad, bad"
    )
    result = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True)
    assert result.returncode == 0, f"geometry imported GUI/VTK modules:\n{result.stderr}"
