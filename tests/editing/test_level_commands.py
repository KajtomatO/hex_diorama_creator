"""Step 1 — level commands push/undo/redo to exact prior values."""

from hexdio.editing import AdjustLevels, EditingEngine, SetLevels
from hexdio.model import GridSize, Project


def make_engine():
    project = Project(GridSize(5, 5))
    return EditingEngine(project), project


def test_adjust_levels_applies_and_undoes_exactly():
    engine, project = make_engine()
    engine.push(AdjustLevels(project, [(0, 0), (1, 0)], 2))
    assert project.level_at(0, 0) == 2
    assert project.level_at(1, 0) == 2

    engine.undo()
    assert project.level_at(0, 0) == 0
    assert project.level_at(1, 0) == 0


def test_undo_restores_prior_not_delta_inverse_when_clamped():
    """Lowering past 0 clamps; undo must restore the *captured* 1, not 0 + 10."""
    engine, project = make_engine()
    project.set_level([(2, 2), (3, 3)], 1)

    engine.push(AdjustLevels(project, [(2, 2), (3, 3)], -10))
    assert project.level_at(2, 2) == 0
    assert project.level_at(3, 3) == 0

    engine.undo()
    assert project.level_at(2, 2) == 1
    assert project.level_at(3, 3) == 1


def test_set_levels_applies_and_undoes():
    engine, project = make_engine()
    project.set_level((1, 1), 4)
    engine.push(SetLevels(project, [(1, 1), (2, 2)], 7))
    assert project.level_at(1, 1) == 7
    assert project.level_at(2, 2) == 7

    engine.undo()
    assert project.level_at(1, 1) == 4  # restored to its distinct prior value
    assert project.level_at(2, 2) == 0


def test_redo_reapplies():
    engine, project = make_engine()
    engine.push(AdjustLevels(project, [(0, 0)], 3))
    engine.undo()
    assert project.level_at(0, 0) == 0
    engine.redo()
    assert project.level_at(0, 0) == 3


def test_can_undo_redo_flags():
    engine, project = make_engine()
    assert not engine.can_undo
    engine.push(AdjustLevels(project, [(0, 0)], 1))
    assert engine.can_undo
    assert not engine.can_redo
    engine.undo()
    assert engine.can_redo


def test_command_text_is_human_readable():
    _, project = make_engine()
    assert AdjustLevels(project, [(0, 0), (1, 0)], 1).text() == "Raise 2 hexes"
    assert AdjustLevels(project, [(0, 0)], -1).text() == "Lower 1 hex"
    assert SetLevels(project, [(0, 0)], 3).text() == "Set 1 hex to level 3"
