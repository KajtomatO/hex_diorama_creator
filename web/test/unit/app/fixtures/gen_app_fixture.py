"""Reference strings of the Python app's shell for test/unit/app (the STL export summary, the window title).

Run from the repo root:
  QT_QPA_PLATFORM=offscreen PYTHONPATH=src .venv/bin/python web/test/unit/app/fixtures/gen_app_fixture.py
It writes app.json next to this file.
"""

import json
import tempfile
from pathlib import Path

from hexdio.io.stl_exporter import export_stl
from hexdio.model.grid import GridSize
from hexdio.model.parameters import Parameters
from hexdio.model.project import Project

HERE = Path(__file__).parent

CASES = [
    {"cols": 3, "rows": 3, "levels": {(1, 1): 2, (0, 2): 1}, "params": {}},
    {"cols": 4, "rows": 2, "levels": {(0, 0): 5, (3, 1): 3, (2, 0): 1}, "params": {"hex_width_mm": 10.0, "plate_min_thickness_mm": 3.0}},
    {"cols": 1, "rows": 1, "levels": {}, "params": {}},
]


def stl_case(case):
    project = Project(GridSize(case["cols"], case["rows"]), Parameters(**case["params"]), name="Case")
    for (c, r), v in case["levels"].items():
        project.set_level((c, r), v)
    with tempfile.TemporaryDirectory() as tmp:
        result = export_stl(project, Path(tmp) / "case.stl")
    x, y, z = result.size_mm
    # The exact text MainWindow.do_export shows (src/hexdio/ui/main_window.py).
    text = (
        f"Wrote {result.path.name}\n"
        f"{result.triangle_count} triangles · "
        f"{x:.1f} × {y:.1f} × {z:.1f} mm · {result.volume_mm3:.0f} mm³"
    )
    return {
        "cols": case["cols"],
        "rows": case["rows"],
        "levels": [[c, r, v] for (c, r), v in case["levels"].items()],
        "params": case["params"],
        "triangles": result.triangle_count,
        "volume": result.volume_mm3,
        "size": list(result.size_mm),
        "text": text,
    }


def title(name, dirty, file_name):
    # MainWindow._update_title
    star = " *" if dirty else ""
    where = f" — {file_name}" if file_name else ""
    return f"{name}{star}{where} — Hex Diorama Creator"


out = {
    "stl": [stl_case(c) for c in CASES],
    "titles": [
        {"name": n, "dirty": d, "file": f, "title": title(n, d, f)}
        for n, d, f in [("Untitled", False, None), ("Castle", True, "castle.hexdio"), ("Żółw ✓", True, None), ("x", False, "a b.hexdio")]
    ],
}
(HERE / "app.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print("wrote", HERE / "app.json")
