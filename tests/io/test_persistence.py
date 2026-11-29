"""Project persistence: round-trip equality, format, v1 migration, defensive load."""

import json

import numpy as np
import pytest

from hexdio.io import (
    FORMAT_VERSION,
    HEXDIO_EXTENSION,
    PersistenceError,
    load,
    save,
)
from hexdio.model import (
    DEFAULT_REF,
    INHERIT_REF,
    ColorSource,
    GridSize,
    Parameters,
    Project,
)


def _rich_project():
    p = Project(
        GridSize(5, 4),
        Parameters(hex_width_mm=9.0, groove_width_mm=0.7, groove_depth_mm=0.3),
        name="My Diorama",
    )
    p.set_level([(0, 0), (2, 2), (4, 3)], 3)
    p.adjust_level([(1, 1)], 2)
    blue = p.add_color((48, 80, 200), "Blue")
    brown = p.add_color((128, 64, 32), "Brown")
    imported = p.add_color((255, 255, 255), "Filament 1", ColorSource.IMPORTED, import_index=0)
    p.set_face_ref([(0, 0), (2, 2)], blue)
    p.set_wall_ref((2, 2), brown)
    p.set_face_ref((3, 1), imported)
    p.set_groove_ref(brown)
    p.set_groove_color_enabled(False)
    p.set_groove_color_depth(0.8)
    return p


def test_round_trip_reproduces_project(tmp_path):
    src = _rich_project()
    out = tmp_path / f"d{HEXDIO_EXTENSION}"
    save(src, out)

    result = load(out)
    got = result.project
    assert result.warnings == []

    assert got.name == src.name
    assert got.grid == src.grid
    assert got.parameters == src.parameters
    assert np.array_equal(got.levels, src.levels)
    assert np.array_equal(got.face_ref, src.face_ref)
    assert np.array_equal(got.wall_ref, src.wall_ref)
    assert got.groove_ref == src.groove_ref
    assert got.groove_color_enabled == src.groove_color_enabled
    assert got.groove_color_depth_mm == src.groove_color_depth_mm
    # palette is faithfully restored (ids, rgb, source, import_index)
    assert [(c.id, c.rgb, c.source, c.import_index) for c in got.palette.ordered()] == [
        (c.id, c.rgb, c.source, c.import_index) for c in src.palette.ordered()
    ]
    # resolved colors match
    assert got.face_rgb_at(0, 0) == src.face_rgb_at(0, 0)
    assert got.wall_rgb_at(2, 2) == src.wall_rgb_at(2, 2)


def test_saved_json_is_readable_with_expected_shape(tmp_path):
    src = _rich_project()
    out = tmp_path / f"d{HEXDIO_EXTENSION}"
    save(src, out)

    data = json.loads(out.read_text(encoding="utf-8"))
    assert data["format_version"] == FORMAT_VERSION == 2
    assert data["grid"] == {"cols": 5, "rows": 4}
    assert len(data["levels"]) == 5 and len(data["levels"][0]) == 4  # cols x rows
    assert len(data["face_ref"]) == 5 and len(data["face_ref"][0]) == 4
    assert isinstance(data["palette"], list) and data["palette"][0]["rgb"].startswith("#")
    imported = [c for c in data["palette"] if c.get("source") == "imported"]
    assert imported and imported[0]["import_index"] == 0


def test_save_marks_clean_and_sets_path(tmp_path):
    p = _rich_project()
    assert p.dirty is True
    out = tmp_path / f"d{HEXDIO_EXTENSION}"
    save(p, out)
    assert p.dirty is False
    assert p.file_path == out


def test_hand_edited_level_is_loaded(tmp_path):
    out = tmp_path / f"d{HEXDIO_EXTENSION}"
    save(Project(GridSize(3, 3)), out)
    data = json.loads(out.read_text(encoding="utf-8"))
    data["levels"][1][2] = 7
    out.write_text(json.dumps(data), encoding="utf-8")

    got = load(out).project
    assert got.level_at(1, 2) == 7


def test_negative_level_is_clamped_with_warning(tmp_path):
    out = tmp_path / f"d{HEXDIO_EXTENSION}"
    save(Project(GridSize(3, 3)), out)
    data = json.loads(out.read_text(encoding="utf-8"))
    data["levels"][0][0] = -5
    out.write_text(json.dumps(data), encoding="utf-8")

    result = load(out)
    assert result.project.level_at(0, 0) == 0
    assert any("negative level" in w for w in result.warnings)


def test_unknown_ref_is_repaired_to_default_with_warning(tmp_path):
    out = tmp_path / f"d{HEXDIO_EXTENSION}"
    save(Project(GridSize(2, 2)), out)
    data = json.loads(out.read_text(encoding="utf-8"))
    data["face_ref"][0][0] = 9999  # no such palette id
    out.write_text(json.dumps(data), encoding="utf-8")

    result = load(out)
    assert result.project.face_ref_at(0, 0) == DEFAULT_REF
    assert any("reference" in w for w in result.warnings)


def test_empty_palette_injects_default_with_warning(tmp_path):
    out = tmp_path / f"d{HEXDIO_EXTENSION}"
    save(Project(GridSize(2, 2)), out)
    data = json.loads(out.read_text(encoding="utf-8"))
    data["palette"] = []
    out.write_text(json.dumps(data), encoding="utf-8")

    result = load(out)
    assert len(result.project.palette) >= 1
    assert any("palette" in w for w in result.warnings)


def test_levels_shape_mismatch_raises(tmp_path):
    out = tmp_path / f"d{HEXDIO_EXTENSION}"
    save(Project(GridSize(3, 3)), out)
    data = json.loads(out.read_text(encoding="utf-8"))
    data["levels"] = [[0, 0], [0, 0]]  # 2x2 != 3x3
    out.write_text(json.dumps(data), encoding="utf-8")

    with pytest.raises(PersistenceError, match="shape"):
        load(out)


def test_unsupported_version_raises(tmp_path):
    out = tmp_path / f"d{HEXDIO_EXTENSION}"
    save(Project(GridSize(2, 2)), out)
    data = json.loads(out.read_text(encoding="utf-8"))
    data["format_version"] = 999
    out.write_text(json.dumps(data), encoding="utf-8")

    with pytest.raises(PersistenceError, match="format_version"):
        load(out)


def test_malformed_json_raises(tmp_path):
    out = tmp_path / f"d{HEXDIO_EXTENSION}"
    out.write_text("{ this is not json", encoding="utf-8")
    with pytest.raises(PersistenceError, match="not valid JSON"):
        load(out)


# --- v1 migration --------------------------------------------------------


def _v1_file(tmp_path):
    """A hand-written v1 (raw-RGB) project file."""
    doc = {
        "format_version": 1,
        "name": "Old",
        "grid": {"cols": 3, "rows": 2},
        "parameters": {
            "hex_width_mm": 8.0,
            "hex_height_mm": 5.5,
            "plate_min_thickness_mm": 2.0,
            "groove_width_mm": 0.5,
            "groove_depth_mm": 0.4,
        },
        "groove_color": "#202020",
        "groove_color_enabled": True,
        "groove_color_depth_mm": 0.5,
        "levels": [[0, 1], [0, 0], [2, 0]],
        # cols x rows; (0,0)=blue, (2,0)=blue, rest default grey
        "colors": [
            ["#3050C8", "#C8C8C8"],
            ["#C8C8C8", "#C8C8C8"],
            ["#3050C8", "#C8C8C8"],
        ],
        "wall_colors": [
            [None, None],
            [None, "#804020"],
            [None, None],
        ],
    }
    out = tmp_path / f"old{HEXDIO_EXTENSION}"
    out.write_text(json.dumps(doc), encoding="utf-8")
    return out


def test_v1_migrates_to_palette_preserving_colors(tmp_path):
    out = _v1_file(tmp_path)
    result = load(out)
    got = result.project

    assert any("migrated v1" in w for w in result.warnings)
    # every hex resolves to the same RGB it had in v1
    assert got.face_rgb_at(0, 0) == (0x30, 0x50, 0xC8)  # painted blue
    assert got.face_rgb_at(2, 0) == (0x30, 0x50, 0xC8)
    assert got.face_rgb_at(1, 1) == (200, 200, 200)  # untouched -> default grey
    assert got.face_ref_at(1, 1) == DEFAULT_REF  # untouched maps to DEFAULT
    # wall: set cell explicit, others inherit
    assert got.wall_rgb_at(1, 1) == (0x80, 0x40, 0x20)
    assert got.wall_ref_at(0, 0) == INHERIT_REF
    # groove color preserved
    assert got.groove_rgb_at(0, 0) == (0x20, 0x20, 0x20)
    assert got.level_at(2, 0) == 2


def test_v1_resaves_as_v2(tmp_path):
    out = _v1_file(tmp_path)
    project = load(out).project
    resaved = tmp_path / f"new{HEXDIO_EXTENSION}"
    save(project, resaved)
    data = json.loads(resaved.read_text(encoding="utf-8"))
    assert data["format_version"] == 2
    assert "palette" in data and "face_ref" in data
    assert "colors" not in data  # old keys dropped
