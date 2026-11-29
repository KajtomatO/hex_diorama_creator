"""Mutators and change events."""

import numpy as np
import pytest

from hexdio.model import DEFAULT_REF, ChangeKind, GridSize, Project, ValidationError


def make_project():
    return Project(GridSize(5, 5))


def test_adjust_level_clamps_at_zero():
    p = make_project()
    p.adjust_level((0, 0), -5)
    assert p.level_at(0, 0) == 0


def test_adjust_level_raises_and_lowers():
    p = make_project()
    p.adjust_level((1, 2), 3)
    assert p.level_at(1, 2) == 3
    p.adjust_level((1, 2), -1)
    assert p.level_at(1, 2) == 2


def test_set_level_updates_exactly_those_cells():
    p = make_project()
    cells = [(0, 0), (4, 4), (2, 3)]
    p.set_level(cells, 7)
    for c, r in cells:
        assert p.level_at(c, r) == 7
    # everything else stays 0
    touched = np.zeros((5, 5), dtype=bool)
    for c, r in cells:
        touched[c, r] = True
    assert np.all(p.levels[~touched] == 0)


def test_set_level_clamps_negative_to_zero():
    p = make_project()
    p.set_level((0, 0), -3)
    assert p.level_at(0, 0) == 0


def test_set_face_ref_changes_only_colors():
    p = make_project()
    levels_before = p.levels.copy()
    cid = p.add_color((10, 20, 30), "Test")
    p.set_face_ref([(0, 0), (1, 1)], cid)
    assert p.face_rgb_at(0, 0) == (10, 20, 30)
    assert p.face_rgb_at(1, 1) == (10, 20, 30)
    assert np.array_equal(p.levels, levels_before)


def test_set_parameter_valid():
    p = make_project()
    p.set_parameter("hex_width_mm", 12.0)
    assert p.parameters.hex_width_mm == 12.0


def test_set_parameter_invalid_leaves_state_unchanged():
    p = make_project()
    before = p.parameters
    with pytest.raises(ValidationError):
        p.set_parameter("groove_depth_mm", 999)
    assert p.parameters is before
    assert p.parameters.groove_depth_mm == 0.4


def test_any_mutation_marks_dirty():
    for mutate in (
        lambda p: p.set_level((0, 0), 1),
        lambda p: p.adjust_level((0, 0), 1),
        lambda p: p.set_face_ref((0, 0), DEFAULT_REF),
        lambda p: p.add_color((1, 2, 3), "X"),
        lambda p: p.set_parameter("hex_width_mm", 9.0),
    ):
        p = make_project()
        assert p.dirty is False
        mutate(p)
        assert p.dirty is True


def test_out_of_bounds_cell_rejected():
    p = make_project()
    with pytest.raises(ValueError):
        p.set_level((5, 0), 1)
    with pytest.raises(ValueError):
        p.set_level((-1, 0), 1)


def test_subscriber_receives_level_event():
    p = make_project()
    events = []
    p.subscribe(events.append)
    p.set_level([(0, 0), (1, 1)], 4)
    assert len(events) == 1
    assert events[0].kind is ChangeKind.LEVELS
    assert set(events[0].cells) == {(0, 0), (1, 1)}


def test_subscriber_receives_color_event():
    p = make_project()
    events = []
    p.subscribe(events.append)
    p.set_face_ref((2, 2), DEFAULT_REF)
    assert events[0].kind is ChangeKind.COLORS
    assert set(events[0].cells) == {(2, 2)}


def test_palette_op_emits_global_color_event():
    p = make_project()
    events = []
    p.subscribe(events.append)
    cid = p.add_color((9, 9, 9), "Groove")
    p.set_groove_ref(cid)
    assert events[-1].kind is ChangeKind.COLORS
    assert events[-1].cells == ()  # global recolor, no specific cells
    assert p.groove_rgb_at(0, 0) == (9, 9, 9)


def test_subscriber_receives_parameter_event():
    p = make_project()
    events = []
    p.subscribe(events.append)
    p.set_parameter("hex_width_mm", 9.0)
    assert events[0].kind is ChangeKind.PARAMETERS
    assert events[0].parameter_name == "hex_width_mm"
    assert events[0].cells == ()


def test_invalid_parameter_emits_no_event():
    p = make_project()
    events = []
    p.subscribe(events.append)
    with pytest.raises(ValidationError):
        p.set_parameter("groove_depth_mm", 999)
    assert events == []


def test_unsubscribe_stops_events():
    p = make_project()
    events = []
    unsubscribe = p.subscribe(events.append)
    p.set_level((0, 0), 1)
    unsubscribe()
    p.set_level((0, 0), 2)
    assert len(events) == 1


def test_single_cell_and_iterable_equivalent():
    p1 = make_project()
    p2 = make_project()
    p1.set_level((3, 3), 5)
    p2.set_level([(3, 3)], 5)
    assert np.array_equal(p1.levels, p2.levels)
