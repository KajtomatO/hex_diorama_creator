"""Step 2 — paint-reference and parameter commands."""

import numpy as np
import pytest

from hexdio.editing import ChangeParameter, EditingEngine, PaintFaceRef
from hexdio.model import DEFAULT_REF, GridSize, Project, ValidationError


def make_engine():
    project = Project(GridSize(5, 5))
    return EditingEngine(project), project


def test_paint_ref_changes_targets_and_undoes():
    engine, project = make_engine()
    levels_before = project.levels.copy()
    cid = project.add_color((10, 20, 30), "X")

    engine.push(PaintFaceRef(project, [(0, 0), (1, 1)], cid))
    assert project.face_ref_at(0, 0) == cid
    assert project.face_rgb_at(0, 0) == (10, 20, 30)
    # untouched cell keeps DEFAULT
    assert project.face_ref_at(2, 2) == DEFAULT_REF
    # levels are never touched by a color edit
    assert np.array_equal(project.levels, levels_before)

    engine.undo()
    assert project.face_ref_at(0, 0) == DEFAULT_REF
    assert project.face_ref_at(1, 1) == DEFAULT_REF


def test_paint_ref_undo_restores_distinct_prior_refs():
    engine, project = make_engine()
    a = project.add_color((1, 1, 1), "A")
    b = project.add_color((2, 2, 2), "B")
    project.set_face_ref((0, 0), a)
    project.set_face_ref((1, 1), b)

    new = project.add_color((50, 50, 50), "C")
    engine.push(PaintFaceRef(project, [(0, 0), (1, 1)], new))
    engine.undo()
    assert project.face_ref_at(0, 0) == a
    assert project.face_ref_at(1, 1) == b


def test_change_parameter_applies_and_undoes():
    engine, project = make_engine()
    assert project.parameters.groove_width_mm == 0.5

    engine.push(ChangeParameter(project, "groove_width_mm", 0.8))
    assert project.parameters.groove_width_mm == 0.8

    engine.undo()
    assert project.parameters.groove_width_mm == 0.5


def test_change_parameter_invalid_rejected_without_state_change():
    engine, project = make_engine()
    before = project.parameters

    # groove_width >= hex_width violates an invariant: construction must raise,
    # so nothing is ever pushed and the stack/model stay consistent.
    with pytest.raises(ValidationError):
        engine.push(ChangeParameter(project, "groove_width_mm", 99.0))

    assert project.parameters is before
    assert not engine.can_undo


def test_change_parameter_text():
    _, project = make_engine()
    assert ChangeParameter(project, "hex_width_mm", 9.0).text() == "Change hex_width_mm"
