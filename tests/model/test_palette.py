"""Palette domain model: entries, references, resolution, import-index."""

import pytest

from hexdio.model import (
    DEFAULT_REF,
    INHERIT_REF,
    ColorSource,
    GridSize,
    Palette,
    Project,
)


def test_default_palette_green_first_and_nonempty():
    pal = Palette.default()
    assert len(pal) >= 1
    assert pal.default_color().name == "Green"
    assert pal.default_color().rgb == (63, 163, 77)
    assert all(c.source is ColorSource.BUILTIN for c in pal.ordered())


def test_add_appends_and_returns_fresh_id():
    pal = Palette.default()
    n = len(pal)
    a = pal.add((1, 2, 3), "A")
    b = pal.add((4, 5, 6), "B")
    assert a != b
    assert len(pal) == n + 2
    assert pal.by_id(a).rgb == (1, 2, 3)


def test_ids_stable_across_move_and_set_rgb():
    pal = Palette.default()
    cid = pal.add((10, 10, 10), "X")
    pal.move(cid, 0)
    pal.set_rgb(cid, (20, 20, 20))
    assert pal.by_id(cid).rgb == (20, 20, 20)
    assert pal.index_of(cid) == 0


def test_remove_last_raises():
    pal = Palette([Palette.default().ordered()[0]], next_id=99)
    with pytest.raises(ValueError):
        pal.remove(pal.ordered()[0].id)


def test_default_ref_tracks_slot_zero_after_move():
    p = Project(GridSize(2, 2))
    first = p.palette.ordered()[0]
    second = p.palette.ordered()[1]
    # an unpainted hex is DEFAULT -> first color
    assert p.face_rgb_at(0, 0) == first.rgb
    p.move_color(second.id, 0)  # second becomes the default
    assert p.face_rgb_at(0, 0) == second.rgb


def test_remove_color_sends_refs_to_default():
    p = Project(GridSize(2, 2))
    cid = p.add_color((1, 2, 3), "X")
    p.set_face_ref((0, 0), cid)
    p.set_wall_ref((1, 1), cid)
    p.set_groove_ref(cid)
    p.remove_color(cid)
    assert p.face_ref_at(0, 0) == DEFAULT_REF
    assert p.wall_ref_at(1, 1) == DEFAULT_REF
    assert p.groove_ref == DEFAULT_REF


def test_set_color_rgb_repaints_all_referencing_hexes():
    p = Project(GridSize(3, 3))
    cid = p.add_color((1, 1, 1), "X")
    p.set_face_ref([(0, 0), (2, 2)], cid)
    p.set_color_rgb(cid, (9, 8, 7))
    assert p.face_rgb_at(0, 0) == (9, 8, 7)
    assert p.face_rgb_at(2, 2) == (9, 8, 7)


def test_inherit_wall_resolves_to_face():
    p = Project(GridSize(2, 2))
    face = p.add_color((10, 20, 30), "Face")
    p.set_face_ref((0, 0), face)
    assert p.wall_ref_at(0, 0) == INHERIT_REF
    assert p.wall_rgb_at(0, 0) == (10, 20, 30)


def test_import_index_recorded_on_entry():
    pal = Palette.default()
    cid = pal.add((1, 1, 1), "Fil 1", ColorSource.IMPORTED, import_index=3)
    assert pal.by_id(cid).source is ColorSource.IMPORTED
    assert pal.by_id(cid).import_index == 3


def test_validate_ref_rejects_unknown_id():
    p = Project(GridSize(2, 2))
    with pytest.raises(ValueError):
        p.set_face_ref((0, 0), 9999)
    with pytest.raises(ValueError):
        p.set_face_ref((0, 0), INHERIT_REF)  # inherit not valid for faces
