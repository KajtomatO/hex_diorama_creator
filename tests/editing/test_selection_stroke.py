"""Step 3 — selection set and drag-stroke coalescing."""

from hexdio.editing import AdjustTool, EditingEngine, PaintTool
from hexdio.model import GridSize, Project


def make_engine():
    project = Project(GridSize(6, 6))
    return EditingEngine(project), project


def test_stroke_coalesces_into_single_undo_entry():
    engine, project = make_engine()
    stroke = [(0, 0), (1, 0), (1, 0), (2, 0), (3, 0)]  # note the repeat

    engine.begin_stroke(AdjustTool(delta=1))
    for cell in stroke:
        engine.stroke_touch(cell)
    engine.end_stroke()

    touched = {(0, 0), (1, 0), (2, 0), (3, 0)}
    assert engine.undo_stack.count() == 1
    for c, r in touched:
        assert project.level_at(c, r) == 1

    # one undo reverts the whole stroke
    engine.undo()
    for c, r in touched:
        assert project.level_at(c, r) == 0


def test_empty_stroke_pushes_nothing():
    engine, _ = make_engine()
    engine.begin_stroke(AdjustTool(delta=1))
    engine.end_stroke()
    assert engine.undo_stack.count() == 0
    assert not engine.can_undo


def test_paint_stroke_coalesces():
    engine, project = make_engine()
    cid = project.add_color((9, 8, 7), "Paint")
    engine.begin_stroke(PaintTool(ref=cid))
    for cell in [(0, 0), (1, 1), (2, 2)]:
        engine.stroke_touch(cell)
    engine.end_stroke()

    assert engine.undo_stack.count() == 1
    assert project.face_rgb_at(0, 0) == (9, 8, 7)
    assert project.face_rgb_at(2, 2) == (9, 8, 7)


def test_single_multi_and_box_selection():
    engine, _ = make_engine()
    sel = engine.selection

    sel.set((1, 1))
    assert sel.current() == {(1, 1)}

    sel.add([(2, 2), (3, 3)])
    assert sel.current() == {(1, 1), (2, 2), (3, 3)}

    sel.toggle((2, 2))  # already selected -> removed
    assert sel.current() == {(1, 1), (3, 3)}
    sel.toggle((4, 4))  # not selected -> added
    assert sel.current() == {(1, 1), (3, 3), (4, 4)}

    sel.box_set([(0, 0), (0, 1), (1, 0), (1, 1)])  # replaces
    assert sel.current() == {(0, 0), (0, 1), (1, 0), (1, 1)}

    sel.clear()
    assert sel.current() == frozenset()


def test_set_selection_level_applies_to_whole_selection_in_one_command():
    engine, project = make_engine()
    engine.selection.set([(0, 0), (1, 0), (2, 0)])
    engine.set_selection_level(3)

    assert engine.undo_stack.count() == 1
    for col in (0, 1, 2):
        assert project.level_at(col, 0) == 3

    engine.undo()
    for col in (0, 1, 2):
        assert project.level_at(col, 0) == 0


def test_adjust_and_paint_selection():
    engine, project = make_engine()
    engine.selection.set([(0, 0), (1, 1)])

    cid = project.add_color((4, 5, 6), "Paint")
    engine.adjust_selection(2)
    engine.paint_selection(cid)
    assert engine.undo_stack.count() == 2
    assert project.level_at(0, 0) == 2
    assert project.face_rgb_at(1, 1) == (4, 5, 6)


def test_apply_to_empty_selection_pushes_nothing():
    engine, project = make_engine()
    cid = project.add_color((1, 1, 1), "Paint")
    engine.adjust_selection(1)
    engine.set_selection_level(2)
    engine.paint_selection(cid)
    assert engine.undo_stack.count() == 0
