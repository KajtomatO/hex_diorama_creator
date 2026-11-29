"""Undoable palette and paint-reference commands."""

from hexdio.editing import (
    AddColor,
    EditingEngine,
    MoveColor,
    PaintFaceRef,
    RemoveColor,
    RenameColor,
    SetColorRgb,
    SetGrooveRef,
)
from hexdio.model import DEFAULT_REF, GridSize, Project


def make_engine():
    project = Project(GridSize(4, 4))
    return EditingEngine(project), project


def test_add_color_undo_redo_restores_same_id():
    engine, project = make_engine()
    cmd = AddColor(project, (10, 20, 30), "New")
    engine.push(cmd)
    cid = cmd.color_id
    assert project.palette.contains(cid)

    engine.undo()
    assert not project.palette.contains(cid)

    engine.redo()
    assert project.palette.contains(cid)
    assert project.palette.by_id(cid).rgb == (10, 20, 30)


def test_remove_color_undo_restores_entry_and_refs():
    engine, project = make_engine()
    cid = project.add_color((1, 2, 3), "X")
    position = project.palette.index_of(cid)
    project.set_face_ref((0, 0), cid)
    project.set_wall_ref((1, 1), cid)
    project.set_groove_ref(cid)

    engine.push(RemoveColor(project, cid))
    assert not project.palette.contains(cid)
    assert project.face_ref_at(0, 0) == DEFAULT_REF
    assert project.wall_ref_at(1, 1) == DEFAULT_REF
    assert project.groove_ref == DEFAULT_REF

    engine.undo()
    assert project.palette.contains(cid)
    assert project.palette.index_of(cid) == position
    assert project.face_ref_at(0, 0) == cid
    assert project.wall_ref_at(1, 1) == cid
    assert project.groove_ref == cid


def test_set_color_rgb_merges_consecutive_edits():
    engine, project = make_engine()
    cid = project.add_color((0, 0, 0), "X")
    before = engine.undo_stack.count()

    engine.push(SetColorRgb(project, cid, (10, 10, 10)))
    engine.push(SetColorRgb(project, cid, (20, 20, 20)))
    # two consecutive same-color edits collapse to one undo step
    assert engine.undo_stack.count() == before + 1
    assert project.palette.by_id(cid).rgb == (20, 20, 20)

    engine.undo()
    assert project.palette.by_id(cid).rgb == (0, 0, 0)


def test_move_color_undo_restores_order():
    engine, project = make_engine()
    ordered = project.palette.ordered()
    target = ordered[2].id
    engine.push(MoveColor(project, target, 0))
    assert project.palette.index_of(target) == 0

    engine.undo()
    assert project.palette.index_of(target) == 2


def test_rename_color_undo():
    engine, project = make_engine()
    cid = project.add_color((1, 1, 1), "Old")
    engine.push(RenameColor(project, cid, "New"))
    assert project.palette.by_id(cid).name == "New"
    engine.undo()
    assert project.palette.by_id(cid).name == "Old"


def test_set_groove_ref_undo():
    engine, project = make_engine()
    prior = project.groove_ref  # default groove (the second palette color)
    cid = project.add_color((9, 9, 9), "Groove")
    engine.push(SetGrooveRef(project, cid))
    assert project.groove_ref == cid
    engine.undo()
    assert project.groove_ref == prior


def test_paint_face_ref_drag_is_one_undo_via_macro():
    engine, project = make_engine()
    cid = project.add_color((5, 6, 7), "Paint")
    stack = engine.undo_stack
    stack.beginMacro("stroke")
    for cell in [(0, 0), (1, 0), (2, 0)]:
        engine.push(PaintFaceRef(project, [cell], cid))
    stack.endMacro()

    assert stack.count() == 1
    assert project.face_ref_at(2, 0) == cid
    engine.undo()
    assert project.face_ref_at(0, 0) == DEFAULT_REF
    assert project.face_ref_at(2, 0) == DEFAULT_REF
