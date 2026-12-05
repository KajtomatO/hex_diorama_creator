"""Golden fixtures for web/test/unit/projectfile: .hexdio files written (v2) or hand-written (v1, damaged v2) and
the state the Python app loads from each (expected.json, via py_load_state.dump).

Run from the repo root:
    QT_QPA_PLATFORM=offscreen PYTHONPATH=src .venv/bin/python web/test/fixtures/projectfile/gen_projectfile_fixtures.py
"""
import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]
sys.path.insert(0, str(HERE))

from hexdio.io import load, read_3mf_colors, save  # noqa: E402
from hexdio.model import ColorSource, GridSize, Parameters, Project  # noqa: E402
from py_load_state import dump  # noqa: E402

PARAMS = {
    "hex_width_mm": 8.0,
    "hex_height_mm": 5.5,
    "plate_min_thickness_mm": 2.0,
    "groove_width_mm": 0.5,
    "groove_depth_mm": 0.4,
}


def rich_project():
    """tests/io/test_persistence.py::_rich_project."""
    p = Project(GridSize(5, 4), Parameters(hex_width_mm=9.0, groove_width_mm=0.7, groove_depth_mm=0.3), name="My Diorama")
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


def imported_project():
    """Colors read from the PrusaSlicer test file, some builtins removed (id gaps), an imported one made default."""
    p = Project(GridSize(6, 5), name="Imported colors")
    for cid in (3, 4, 5, 9):
        p.remove_color(cid)
    ids = []
    for c in read_3mf_colors(REPO / "files-for-tests" / "mini_test.3mf"):
        ids.append(p.add_color(c.rgb, c.name, ColorSource.IMPORTED, import_index=c.slot))
    p.move_color(ids[3], 0)
    p.move_color(1, 4)
    for i in range(30):
        c, r = divmod(i, 5)
        if i % 3:
            p.set_face_ref((c, r), ids[i % len(ids)])
        if i % 4 == 0:
            p.set_wall_ref((c, r), ids[(i * 7) % len(ids)])
        if i % 7 == 1:
            p.set_wall_ref((c, r), 0)
        p.set_level((c, r), (i * 5) % 9)
    p.set_groove_ref(ids[5])
    p.set_groove_color_depth(0.0)
    return p


def unicode_project():
    """Non-ASCII and control characters in names; floats that Python writes in exponent form; a tall level."""
    p = Project(
        GridSize(3, 2),
        Parameters(hex_width_mm=12.345, hex_height_mm=0.1, plate_min_thickness_mm=3.0,
                   groove_width_mm=1e-05, groove_depth_mm=2.9999999999999996),
        name="Zamek Żółć — 山 🏔 \"q\" \\ tab\t nl\n del\x7f nul\x00",
    )
    a = p.add_color((1, 2, 3), "Bläulich ✓ 🎨")
    p.rename_color(1, "Grün Ⅻ")
    p.set_face_ref((1, 1), a)
    p.set_level((2, 0), 10 ** 15)
    p.set_level((0, 1), 123456789)
    p.set_groove_color_depth(1e16)
    return p


V1_BASE = {"format_version": 1, "name": "Old", "grid": {"cols": 3, "rows": 2}, "parameters": PARAMS}


def v1_basic():
    """tests/io/test_persistence.py::_v1_file."""
    return {
        **V1_BASE,
        "groove_color": "#202020",
        "groove_color_enabled": True,
        "groove_color_depth_mm": 0.5,
        "levels": [[0, 1], [0, 0], [2, 0]],
        "colors": [["#3050C8", "#C8C8C8"], ["#C8C8C8", "#C8C8C8"], ["#3050C8", "#C8C8C8"]],
        "wall_colors": [[None, None], [None, "#804020"], [None, None]],
    }


def v1_no_groove():
    """No groove_color: Python gives DEFAULT (the 200 grey), PLAN.md D16 gives (70,70,70)."""
    return {
        **V1_BASE,
        "name": "Old, no groove",
        "levels": [[0, 0], [1, 0], [0, 4]],
        "colors": [["#C8C8C8", "#112233"], ["#445566", "#112233"], ["#C8C8C8", "#C8C8C8"]],
        "wall_colors": [[None, "#C8C8C8"], [None, None], ["#445566", None]],
    }


def v1_bad_colors():
    """Unparseable colors (silently defaulted by Python, reported by PLAN.md D16), lower case / no '#', short arrays."""
    return {
        **V1_BASE,
        "grid": {"cols": 4, "rows": 3},
        "name": "Old, damaged",
        "groove_color": "bogus",
        "groove_color_enabled": False,
        "groove_color_depth_mm": 1.25,
        "levels": [[0, 1, 2], [3, 4, 5], [0, 0, 0], [1, 1, 1]],
        "colors": [
            ["#GGGGGG", "aabbcc", " #AABBCC "],
            ["nothex", None, "#C8C8C8"],
            ["#102030", 12, "#10203"],
        ],  # column 3 missing -> default, not counted
        "wall_colors": [
            [None, "#12", "#ffffff"],
            ["#C8C8C8", "ffffff", True],
            [],
            [None, None, "#a0b0c0"],
        ],
    }


def v2_repairs():
    """Damage that §9.1 repairs the same way in Python and TypeScript (only warning texts differ)."""
    p = Project(GridSize(3, 3), name="to damage")
    p.add_color((10, 20, 30), "Navy")
    path = HERE / "_tmp.hexdio"
    save(p, path)
    data = json.loads(path.read_text(encoding="utf-8"))
    path.unlink()
    del data["name"]
    data["levels"][0][0] = -5
    data["levels"][2][1] = -1
    data["levels"][1][1] = 7
    data["palette"][0]["rgb"] = "3fa34d"  # lower case, no '#'
    del data["palette"][1]["name"]
    del data["palette"][1]["source"]
    data["palette"].insert(2, "not an object")
    data["palette"].insert(3, {"rgb": "#010203", "name": "no id"})
    data["palette"].insert(4, {"id": 77, "rgb": "#XYZXYZ", "name": "bad rgb"})
    data["palette"].insert(5, {"id": 78, "rgb": "#010203", "name": "bad source", "source": "alien"})
    data["face_ref"][0][0] = 9999
    data["face_ref"][0][1] = -1  # INHERIT is not valid on a face
    data["face_ref"][1][0] = 11  # Navy
    data["face_ref"][2][2] = 77  # skipped entry
    data["wall_ref"][1][1] = 4242
    data["wall_ref"][2][0] = 11
    data["wall_ref"][2][1] = 0
    data["groove_ref"] = 555
    data["groove_color_depth_mm"] = -2.5
    return data


def v2_missing_fields():
    """Only the required fields: every optional one takes its §9.1 value; face_ref has the wrong (rectangular) shape."""
    return {
        "format_version": 2,
        "grid": {"cols": 2, "rows": 3},
        "parameters": {"hex_height_mm": 4.0},
        "levels": [[1, 2, 3], [4, 5, 6]],
        "face_ref": [[1, 2], [3, 4], [5, 6]],
    }


def main():
    files = {}
    for name, project in [
        ("v2_default", Project(GridSize(8, 8))),
        ("v2_rich", rich_project()),
        ("v2_imported", imported_project()),
        ("v2_unicode", unicode_project()),
    ]:
        save(project, HERE / f"{name}.hexdio")
        files[name] = HERE / f"{name}.hexdio"
    for name, doc in [
        ("v1_basic", v1_basic()),
        ("v1_no_groove", v1_no_groove()),
        ("v1_bad_colors", v1_bad_colors()),
        ("v2_repairs", v2_repairs()),
        ("v2_missing_fields", v2_missing_fields()),
    ]:
        (HERE / f"{name}.hexdio").write_text(json.dumps(doc, indent=2), encoding="utf-8")
        files[name] = HERE / f"{name}.hexdio"

    expected = {name: dump(load(path)) for name, path in files.items()}
    (HERE / "expected.json").write_text(json.dumps(expected, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {len(files)} fixtures to {os.path.relpath(HERE, REPO)}")


if __name__ == "__main__":
    main()
