"""Phase-5 exit check — a mixed command sequence undoes/redoes to exact states."""

from hexdio.editing import AdjustLevels, ChangeParameter, EditingEngine, PaintFaceRef, SetLevels
from hexdio.model import GridSize, Project


def snapshot(project):
    return (
        project.levels.copy(),
        project.face_ref.copy(),
        project.parameters,
    )


def assert_same(project, snap):
    levels, face_ref, params = snap
    assert (project.levels == levels).all()
    assert (project.face_ref == face_ref).all()
    assert project.parameters == params


def test_mixed_sequence_undo_redo_returns_to_each_prior_state():
    project = Project(GridSize(4, 4))
    engine = EditingEngine(project)
    paint = project.add_color((10, 20, 30), "Paint")

    # Factories: a command captures prior state at construction, so each is built
    # right before it is pushed (mirroring real GUI usage).
    factories = [
        lambda: AdjustLevels(project, [(0, 0), (1, 0)], 2),
        lambda: SetLevels(project, [(0, 0)], 5),
        lambda: PaintFaceRef(project, [(1, 0), (2, 2)], paint),
        lambda: ChangeParameter(project, "groove_width_mm", 0.9),
        lambda: AdjustLevels(project, [(2, 2)], -3),
    ]

    # Record the exact state before each push, then build + apply.
    states_before = []
    for make_cmd in factories:
        states_before.append(snapshot(project))
        engine.push(make_cmd())

    # Undo all the way, checking the model matches each captured prior state.
    for snap in reversed(states_before):
        engine.undo()
        assert_same(project, snap)
    assert not engine.can_undo

    # Redo all the way back, then confirm the independently-derived final state.
    while engine.can_redo:
        engine.redo()
    assert project.level_at(0, 0) == 5  # +2 then SetLevels 5
    assert project.level_at(1, 0) == 2  # +2, untouched after
    assert project.face_rgb_at(1, 0) == (10, 20, 30)
    assert project.parameters.groove_width_mm == 0.9
    assert project.level_at(2, 2) == 0  # never raised, so -3 clamps at 0
