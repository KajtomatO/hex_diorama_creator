"""Colored export geometry: used+imported materials + per-face material index."""

import numpy as np

from hexdio.geometry import build_colored_export
from hexdio.geometry.hexprism import HEX_DISPLAY_FACE_SLOT, SLOT_FACE
from hexdio.model import ColorSource, GridSize, Project

_FACES_PER_HEX = len(HEX_DISPLAY_FACE_SLOT)


def test_materials_are_used_colors_only_and_rest_on_plate():
    p = Project(GridSize(3, 3))
    data = build_colored_export(p)
    # a fresh project uses only the default (green, faces+walls) and the groove (dark grey)
    assert data.materials == [p.palette.ordered()[0].rgb, p.palette.ordered()[1].rgb]
    assert len(data.materials) < len(p.palette)  # unused builtins not emitted
    assert data.face_material.shape == (len(data.faces),)
    assert data.face_material.min() >= 0
    assert data.face_material.max() < len(data.materials)
    assert float(data.vertices[:, 2].min()) == 0.0


def test_all_default_project_collapses_to_one_material():
    p = Project(GridSize(2, 2))
    p.set_groove_ref(0)  # DEFAULT_REF -> groove also resolves to the default
    data = build_colored_export(p)
    assert data.materials == [p.palette.default_color().rgb]
    assert np.all(data.face_material == 0)


def test_painted_cap_faces_carry_that_material():
    grid = GridSize(3, 3)
    p = Project(grid)
    cid = p.add_color((10, 20, 30), "Face")
    p.set_face_ref((1, 1), cid)
    data = build_colored_export(p)

    expected = data.materials.index((10, 20, 30))
    hex_id = 1 * grid.rows + 1  # hex_id order = col*rows + row
    start = hex_id * _FACES_PER_HEX
    block = data.face_material[start : start + _FACES_PER_HEX]
    cap_slots = np.asarray(HEX_DISPLAY_FACE_SLOT) == SLOT_FACE
    assert np.all(block[cap_slots] == expected)


def test_imported_color_exported_first_and_stable_after_reorder():
    p = Project(GridSize(2, 2))
    white = p.add_color((255, 255, 255), "White", ColorSource.IMPORTED, import_index=0)
    p.set_face_ref((0, 0), white)

    before = build_colored_export(p)
    assert before.materials[0] == (255, 255, 255)  # imported color first
    slot_before = before.face_material[0]  # first cap face of hex (0,0)

    p.move_color(white, len(p.palette) - 1)  # reorder in the palette
    after = build_colored_export(p)
    assert after.materials[0] == (255, 255, 255)
    assert after.face_material[0] == slot_before == 0  # pinned regardless of palette order


def test_unused_imported_color_still_emitted():
    # imported colors define the printer's slots, so all are emitted even if unpainted.
    p = Project(GridSize(2, 2))
    p.add_color((1, 2, 3), "Fil 1", ColorSource.IMPORTED, import_index=0)
    p.add_color((4, 5, 6), "Fil 2", ColorSource.IMPORTED, import_index=1)
    data = build_colored_export(p)
    assert (1, 2, 3) in data.materials
    assert (4, 5, 6) in data.materials


def test_display_mesh_export_is_multibody_by_design():
    p = Project(GridSize(2, 2))
    data = build_colored_export(p)
    # one closed solid per hex -> slicer unions on import
    assert data.body_count == p.hex_count > 1
