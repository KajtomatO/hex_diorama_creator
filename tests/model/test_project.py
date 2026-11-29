"""Project container: array shapes/dtypes, getters, immutable grid."""

import numpy as np

from hexdio.model import (
    DEFAULT_REF,
    INHERIT_REF,
    GridSize,
    Parameters,
    Project,
    ValidationError,
)


def test_levels_shape_and_dtype():
    p = Project(GridSize(5, 7))
    assert p.levels.shape == (5, 7)
    assert np.issubdtype(p.levels.dtype, np.integer)
    assert np.all(p.levels == 0)


def test_refs_shape_dtype_and_defaults():
    p = Project(GridSize(5, 7))
    assert p.face_ref.shape == (5, 7)
    assert p.wall_ref.shape == (5, 7)
    assert np.all(p.face_ref == DEFAULT_REF)
    assert np.all(p.wall_ref == INHERIT_REF)
    # default face color resolves to the palette's first (green) entry
    assert p.face_rgb_at(0, 0) == p.palette.default_color().rgb


def test_getters():
    p = Project(GridSize(4, 3))
    assert p.level_at(0, 0) == 0
    assert p.face_ref_at(2, 1) == DEFAULT_REF
    assert p.hex_count == 12


def test_defaults_and_metadata():
    p = Project(GridSize(2, 2))
    assert p.name == "Untitled"
    assert p.file_path is None
    assert p.dirty is False
    assert isinstance(p.parameters, Parameters)


def test_custom_parameters_and_name():
    params = Parameters(hex_width_mm=10.0)
    p = Project(GridSize(2, 2), parameters=params, name="My Diorama")
    assert p.name == "My Diorama"
    assert p.parameters.hex_width_mm == 10.0


def test_grid_is_immutable_no_resize_api():
    p = Project(GridSize(3, 3))
    # grid is exposed read-only; there is no resize / set-grid method.
    assert not hasattr(p, "resize")
    assert not hasattr(p, "set_grid_size")
    assert p.grid == GridSize(3, 3)


def test_groove_ref_defaults_to_second_color_dark_grey():
    p = Project(GridSize(2, 2))
    second = p.palette.ordered()[1]
    assert p.groove_ref == second.id  # groove points at the second palette color
    assert p.groove_rgb_at(0, 0) == second.rgb == (70, 70, 70)  # dark grey
    assert p.groove_color_enabled is True
    assert p.groove_color_depth_mm == 0.5


def test_removing_groove_color_falls_back_to_default():
    p = Project(GridSize(2, 2))
    groove_id = p.groove_ref
    p.remove_color(groove_id)
    assert p.groove_ref == DEFAULT_REF  # behaves like any other removed reference


def test_set_groove_ref_setter():
    p = Project(GridSize(2, 2))
    cid = p.add_color((12, 34, 56), "Groove")
    p.set_groove_ref(cid)
    assert p.groove_rgb_at(0, 0) == (12, 34, 56)
    assert p.dirty is True


def test_groove_color_enable_and_depth():
    p = Project(GridSize(2, 2))
    p.set_groove_color_enabled(False)
    assert p.groove_color_enabled is False
    p.set_groove_color_depth(0.0)  # 0 is valid
    assert p.groove_color_depth_mm == 0.0
    p.set_groove_color_depth(1.25)
    assert p.groove_color_depth_mm == 1.25


def test_groove_color_depth_rejects_negative():
    import pytest

    p = Project(GridSize(2, 2))
    with pytest.raises(ValidationError):
        p.set_groove_color_depth(-0.1)


def test_wall_unset_inherits_face_color():
    p = Project(GridSize(3, 3))
    face = p.add_color((10, 20, 30), "Face")
    p.set_face_ref((1, 1), face)
    assert p.wall_ref_at(1, 1) == INHERIT_REF  # not set
    assert p.wall_rgb_at(1, 1) == (10, 20, 30)  # inherits face


def test_set_and_clear_wall_ref():
    p = Project(GridSize(3, 3))
    face = p.add_color((10, 20, 30), "Face")
    wall = p.add_color((200, 100, 50), "Wall")
    p.set_face_ref((1, 1), face)
    p.set_wall_ref((1, 1), wall)
    assert p.wall_rgb_at(1, 1) == (200, 100, 50)
    # setting a wall color does not change the face color
    assert p.face_rgb_at(1, 1) == (10, 20, 30)
    p.clear_wall((1, 1))
    assert p.wall_ref_at(1, 1) == INHERIT_REF
    assert p.wall_rgb_at(1, 1) == (10, 20, 30)


def test_mark_clean_and_dirty():
    p = Project(GridSize(2, 2))
    p.mark_dirty()
    assert p.dirty is True
    p.mark_clean()
    assert p.dirty is False
