"""Loads .hexdio files with the Python app's loader and prints each resulting state as JSON.

Used by gen_projectfile_fixtures.py (expected states) and by test/unit/projectfile/python.test.ts (files written
by the TypeScript writer must load in the Python app). Run with PYTHONPATH=<repo>/src.

    python py_load_state.py FILE...   ->   [{"ok": state} | {"error": "..."}, ...]
"""
import json
import sys

from hexdio.io import load

PARAMS = ["hex_width_mm", "hex_height_mm", "plate_min_thickness_mm", "groove_width_mm", "groove_depth_mm"]


def dump(result):
    p = result.project
    cols, rows = p.grid.cols, p.grid.rows
    cells = [(c, r) for c in range(cols) for r in range(rows)]  # hex-id order
    return {
        "name": p.name,
        "cols": cols,
        "rows": rows,
        "parameters": {k: float(getattr(p.parameters, k)) for k in PARAMS},
        "palette": [
            {"id": c.id, "rgb": list(c.rgb), "name": c.name, "source": c.source.value,
             **({"import_index": c.import_index} if c.import_index is not None else {})}
            for c in p.palette.ordered()
        ],
        "next_id": p.palette.next_id,
        "levels": [int(v) for v in p.levels.ravel()],
        "face_ref": [int(v) for v in p.face_ref.ravel()],
        "wall_ref": [int(v) for v in p.wall_ref.ravel()],
        "groove_ref": int(p.groove_ref),
        "groove_color_enabled": bool(p.groove_color_enabled),
        "groove_color_depth_mm": float(p.groove_color_depth_mm),
        "face_rgb": [list(p.face_rgb_at(c, r)) for c, r in cells],
        "wall_rgb": [list(p.wall_rgb_at(c, r)) for c, r in cells],
        "groove_rgb": [list(p.groove_rgb_at(c, r)) for c, r in cells],
        "warnings": list(result.warnings),
    }


def main(paths):
    out = []
    for path in paths:
        try:
            out.append({"ok": dump(load(path))})
        except Exception as exc:  # report, do not stop: the caller compares per file
            out.append({"error": f"{type(exc).__name__}: {exc}"})
    json.dump(out, sys.stdout)


if __name__ == "__main__":
    main(sys.argv[1:])
