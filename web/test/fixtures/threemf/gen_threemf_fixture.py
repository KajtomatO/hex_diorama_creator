"""Golden fixture for web/test/unit/threemf: the Python app's 3MF color import and colored 3MF export.

Run from the repo root:
  QT_QPA_PLATFORM=offscreen PYTHONPATH=src .venv/bin/python web/test/fixtures/threemf/gen_threemf_fixture.py
Writes threemf.json next to this script.

- "reads": read_3mf_colors() of the two PrusaSlicer files in files-for-tests/.
- "exports": export_3mf() of small projects described by a replayable spec (the TS test builds the same project).
  Per case: the exported vertex strings ('%.6g'), Python's material-sorted triangles with a flag marking the
  zero-area ones (Python keeps them; the web export drops them, PLAN.md D18), the materials, the two config files.
"""
import json
import os
import tempfile
import zipfile
from xml.etree import ElementTree as ET

import numpy as np

from hexdio.geometry import build_colored_export
from hexdio.io import export_3mf, read_3mf_colors
from hexdio.model import ColorSource, GridSize, Parameters, Project

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
FILES = os.path.join(ROOT, "files-for-tests")
CORE = "{http://schemas.microsoft.com/3dmanufacturing/core/2015/02}"

CASES = [
    {
        # tests/io/test_threemf_export.py::_painted_project, plus a few levels
        "name": "painted",
        "cols": 3,
        "rows": 3,
        "add": [{"rgb": [200, 30, 30], "name": "Red"}],
        "ops": [["face", [[1, 1]], 11], ["level", [[0, 0], [2, 1]], 2]],
    },
    {
        # faces, walls (set and inherited), groove color, imported colors (one unused), spill 0 -> zero-area band
        "name": "mixed",
        "cols": 4,
        "rows": 3,
        "add": [
            {"rgb": [200, 30, 40], "name": "Red"},
            {"rgb": [20, 60, 220], "name": "Blue"},
            {"rgb": [255, 255, 255], "name": "White", "source": "imported", "importIndex": 3},
            {"rgb": [10, 10, 10], "name": "Black", "source": "imported", "importIndex": 0},
            {"rgb": [0, 200, 0], "name": "Unused import", "source": "imported", "importIndex": 1},
        ],
        "ops": [
            ["level", [[0, 1], [1, 1], [3, 2]], 3],
            ["level", [[2, 0]], 1],
            ["face", [[0, 1], [2, 2], [3, 0]], 11],
            ["face", [[1, 0]], 13],
            ["face", [[1, 2]], 14],
            ["wall", [[0, 1], [1, 2]], 12],
            ["wall", [[3, 0]], 13],
            ["groove", 12],
            ["grooveDepth", 0.0],
        ],
    },
    {
        # non-default parameters, groove color off, a spill that reaches the base on low hexes
        "name": "params",
        "cols": 3,
        "rows": 4,
        "params": {
            "hex_width_mm": 10.0,
            "hex_height_mm": 3.0,
            "plate_min_thickness_mm": 1.5,
            "groove_width_mm": 0.8,
            "groove_depth_mm": 0.6,
        },
        "add": [{"rgb": [90, 160, 30], "name": "Moss"}],
        "ops": [
            ["level", [[0, 1], [2, 3]], 1],
            ["level", [[1, 2]], 4],
            ["face", [[1, 2], [0, 0]], 11],
            ["wall", [[1, 2]], 3],
            ["grooveDepth", 3.0],
            ["grooveEnabled", False],
        ],
    },
    {
        # very tall hexes: exponent notation and rounding in '%.6g'
        "name": "tall",
        "cols": 2,
        "rows": 2,
        "add": [],
        "ops": [["level", [[0, 0]], 2000000], ["level", [[1, 1]], 123457], ["face", [[1, 1]], 5]],
    },
]


def build(spec):
    params = Parameters(**spec["params"]) if "params" in spec else None
    p = Project(GridSize(spec["cols"], spec["rows"]), parameters=params, name=spec["name"])
    ids = []
    for c in spec["add"]:
        source = ColorSource.IMPORTED if c.get("source") == "imported" else ColorSource.BUILTIN
        ids.append(p.add_color(tuple(c["rgb"]), c["name"], source, import_index=c.get("importIndex")))
    for op in spec["ops"]:
        kind = op[0]
        if kind == "level":
            p.set_level([tuple(c) for c in op[1]], op[2])
        elif kind == "face":
            p.set_face_ref([tuple(c) for c in op[1]], op[2])
        elif kind == "wall":
            p.set_wall_ref([tuple(c) for c in op[1]], op[2])
        elif kind == "groove":
            p.set_groove_ref(op[1])
        elif kind == "grooveEnabled":
            p.set_groove_color_enabled(op[1])
        elif kind == "grooveDepth":
            p.set_groove_color_depth(op[1])
        else:
            raise ValueError(kind)
    return p, ids


def zero_area(vertices, faces):
    a = vertices[faces[:, 0]]
    b = vertices[faces[:, 1]]
    c = vertices[faces[:, 2]]
    cross = np.cross(b - a, c - a)
    return np.all(cross == 0.0, axis=1)


def describe_export(spec, template=None):
    p, ids = build(spec)
    data = build_colored_export(p)
    order = np.argsort(data.face_material, kind="stable")
    faces = data.faces[order]
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "out.3mf")
        res = export_3mf(p, out, template=template)
        with zipfile.ZipFile(out) as zf:
            names = zf.namelist()
            model = zf.read("3D/3dmodel.model").decode("utf-8")
            model_config = zf.read("Metadata/Slic3r_PE_model.config").decode("utf-8")
            pe_config = zf.read("Metadata/Slic3r_PE.config").decode("utf-8") if template is None else None
    root = ET.fromstring(model)
    verts = [[v.get("x"), v.get("y"), v.get("z")] for v in root.iter(f"{CORE}vertex")]
    tris = [[int(t.get("v1")), int(t.get("v2")), int(t.get("v3"))] for t in root.iter(f"{CORE}triangle")]
    assert tris == faces.tolist()
    return {
        "spec": spec,
        "ids": ids,
        "entries": names,
        "vertices": verts,
        "triangles": tris,
        "zeroArea": [bool(z) for z in zero_area(data.vertices, faces)],
        "materials": [list(m) for m in data.materials],
        "names": list(data.names),
        "importSlots": list(data.material_import_slots),
        "modelConfig": model_config,
        "peConfig": pe_config,
        "sizeMm": list(res.size_mm),
        "modelHead": model[: model.index("<vertices>") + len("<vertices>")],
    }


def main():
    reads = {}
    for fname in ("hex_zestaw_kolorow.3mf", "mini_test.3mf"):
        colors = read_3mf_colors(os.path.join(FILES, fname))
        reads[fname] = [{"rgb": list(c.rgb), "name": c.name, "slot": c.slot} for c in colors]

    exports = [describe_export(spec) for spec in CASES]

    # Template mode with mini_test.3mf: imported colors from the file, one builtin color mapped to the nearest.
    template_spec = {
        "name": "templated",
        "cols": 3,
        "rows": 3,
        "add": [
            {"rgb": [255, 255, 0], "name": "Extruder 2", "source": "imported", "importIndex": 1},
            {"rgb": [121, 144, 192], "name": "Virtual 8", "source": "imported", "importIndex": 7},
            {"rgb": [250, 250, 20], "name": "Yellowish"},
        ],
        "ops": [["face", [[0, 0], [1, 1]], 11], ["face", [[2, 2]], 12], ["wall", [[1, 1]], 13], ["face", [[0, 2]], 13]],
    }
    templated = describe_export(template_spec, template=os.path.join(FILES, "mini_test.3mf"))

    # '%.6g' reference: ties (half to even on the exact binary value), exponent switches, carries, random values.
    rng = np.random.default_rng(7)
    values = [
        0.0, -0.0, 1.0, -1.0, 0.5, 12.03125, 12.09375, 1234565.0, 1234575.0, 123456.5, 123457.5, 999999.5,
        9999995.0, 9999985.0, 0.0001, 0.00001, 0.000123456789, 1e-5, 1.5e-5, 99999.95, 999999.0, 1000000.0,
        1e16, 1.1e7, 5502.0, 0.1, 0.2, 0.3, 1 / 3, 2 / 3, 8.660254037844386, -7.794228634059948, 1e-300, 5e-324,
        1.7976931348623157e308, 0.30000000000000004, 2.675, 1.0000005, 100000.25, 0.000015, 123.4565, 0.1234565,
    ]
    values += [float(v) for v in rng.uniform(-200, 200, 40)]
    values += [float(v) for v in 10.0 ** rng.uniform(-8, 12, 40)]
    values += [float(np.round(v, 4)) + 0.00005 for v in rng.uniform(-50, 50, 20)]
    fmt = [[v, "%.6g" % v] for v in values]

    out = {"reads": reads, "exports": exports, "template": templated, "formatG": fmt}
    with open(os.path.join(HERE, "threemf.json"), "w") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")


if __name__ == "__main__":
    main()
