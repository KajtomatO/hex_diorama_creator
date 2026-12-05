"""Golden fixture for web/test/unit/geometry: display + export geometry from the Python app.

Run from the repo root:
  QT_QPA_PLATFORM=offscreen PYTHONPATH=src .venv/bin/python web/test/fixtures/geometry/gen_geometry_fixture.py
Writes geometry.json next to this script.
"""
import json
import os

import numpy as np
from trimesh.grouping import group_rows

from hexdio.geometry import assemble_mesh, build_display_mesh, build_export_mesh
from hexdio.geometry.builder import _hex_solid_verts
from hexdio.geometry.hexprism import HEX_DISPLAY_FACE_SLOT, HEX_DISPLAY_FACES, HEX_SOLID_FACES
from hexdio.model import GridSize, Parameters, Project


def case_mixed():
    """4x3, default parameters, mixed levels, painted faces/walls, custom groove."""
    p = Project(GridSize(4, 3), name="mixed")
    levels = [0, 3, 1, 5, 0, 2, 2, 2, 4, 0, 1, 7]
    for hid, lv in enumerate(levels):
        p.set_level([(hid // 3, hid % 3)], lv)
    red = p.add_color((200, 30, 40), "Red")
    blue = p.add_color((20, 60, 220), "Blue")
    p.set_face_ref([(0, 1), (2, 2), (3, 0)], red)
    p.set_wall_ref([(0, 1), (1, 2)], blue)
    p.set_groove_ref(blue)
    return p


def case_params():
    """3x4, non-default parameters and a deep spill that reaches the base on low hexes."""
    params = Parameters(
        hex_width_mm=10.0,
        hex_height_mm=3.0,
        plate_min_thickness_mm=1.5,
        groove_width_mm=0.8,
        groove_depth_mm=0.6,
    )
    p = Project(GridSize(3, 4), parameters=params, name="params")
    levels = [0, 1, 0, 2, 0, 0, 3, 1, 2, 0, 0, 1]
    for hid, lv in enumerate(levels):
        p.set_level([(hid // 4, hid % 4)], lv)
    p.set_groove_color_depth(3.0)
    p.set_groove_color_enabled(False)
    return p


def case_flat(cols, rows):
    return Project(GridSize(cols, rows), name=f"flat{cols}x{rows}")


def case_mixed_5x5():
    """The Python tests' mixed 5x5 (tests/geometry/test_export_mesh.py)."""
    p = Project(GridSize(5, 5), name="mixed5x5")
    p.set_level([(0, 0), (2, 2), (4, 1)], 3)
    p.set_level([(1, 1)], 1)
    return p


def describe(p, full):
    union = assemble_mesh(p)
    export = build_export_mesh(p)
    out = {
        "name": p.name,
        "cols": p.grid.cols,
        "rows": p.grid.rows,
        "params": {k: float(getattr(p.parameters, k)) for k in
                   ["hex_width_mm", "hex_height_mm", "plate_min_thickness_mm", "groove_width_mm", "groove_depth_mm"]},
        "levels": [int(v) for v in p.levels.ravel()],
        "export": {
            "volume": float(export.volume),
            "triangles": int(len(export.faces)),
            "vertices": int(len(export.vertices)),
            "watertight": bool(export.is_watertight),
            "winding_consistent": bool(export.is_winding_consistent),
            "bodies": int(export.body_count),
            "euler_number": int(export.euler_number),
            "open_edges": int(len(group_rows(export.edges_sorted, require_count=1))),
            "bounds": export.bounds.tolist(),
            "union_volume": float(union.volume),
        },
    }
    if full:
        mesh, face_hex, face_rgb = build_display_mesh(p)
        out["groove_color_depth_mm"] = float(p.groove_color_depth_mm)
        out["groove_color_enabled"] = bool(p.groove_color_enabled)
        out["palette"] = [{"id": c.id, "rgb": list(c.rgb), "name": c.name} for c in p.palette.ordered()]
        out["face_ref"] = [int(v) for v in p.face_ref.ravel()]
        out["wall_ref"] = [int(v) for v in p.wall_ref.ravel()]
        out["groove_ref"] = int(p.groove_ref)
        out["display_vertices"] = [float(v) for v in mesh.vertices.ravel()]
        out["display_face_rgb"] = [int(v) for v in face_rgb.ravel()]
        out["export_vertices"] = [float(v) for v in _hex_solid_verts(p).ravel()]
    return out


fixture = {
    "display_faces": HEX_DISPLAY_FACES.ravel().tolist(),
    "display_slots": HEX_DISPLAY_FACE_SLOT.tolist(),
    "export_faces": HEX_SOLID_FACES.ravel().tolist(),
    "cases": [
        describe(case_mixed(), True),
        describe(case_params(), True),
        describe(case_flat(1, 1), False),
        describe(case_flat(2, 2), False),
        describe(case_flat(3, 3), False),
        describe(case_flat(5, 5), False),
        describe(case_mixed_5x5(), False),
    ],
}

with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "geometry.json"), "w") as f:
    json.dump(fixture, f, separators=(",", ":"))
