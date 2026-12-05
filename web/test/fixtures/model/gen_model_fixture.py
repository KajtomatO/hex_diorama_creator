"""Golden fixture for web/test/unit/model: a seeded random mutation sequence run on the Python model."""
import json, random, sys
from hexdio.model import GridSize, Project, DEFAULT_REF, INHERIT_REF, ColorSource

rng = random.Random(20261205)
COLS, ROWS = 4, 3
p = Project(GridSize(COLS, ROWS))
events = []
p.subscribe(events.append)

def ids():
    return [c.id for c in p.palette.ordered()]

def rand_cells():
    allc = [(c, r) for c in range(COLS) for r in range(ROWS)]
    rng.shuffle(allc)
    return allc[: rng.randint(1, 5)]

def snapshot():
    pal = p.palette.ordered()
    return {
        "levels": [int(v) for v in p.levels.ravel()],
        "face_ref": [int(v) for v in p.face_ref.ravel()],
        "wall_ref": [int(v) for v in p.wall_ref.ravel()],
        "groove_ref": int(p.groove_ref),
        "groove_color_enabled": bool(p.groove_color_enabled),
        "groove_color_depth_mm": float(p.groove_color_depth_mm),
        "parameters": {k: float(getattr(p.parameters, k)) for k in
                       ["hex_width_mm","hex_height_mm","plate_min_thickness_mm","groove_width_mm","groove_depth_mm"]},
        "palette": [{"id": c.id, "rgb": list(c.rgb), "name": c.name, "source": c.source.value,
                     **({"import_index": c.import_index} if c.import_index is not None else {})} for c in pal],
        "next_id": p.palette.next_id,
        "face_rgb": [list(p.face_rgb_at(c, r)) for c in range(COLS) for r in range(ROWS)],
        "wall_rgb": [list(p.wall_rgb_at(c, r)) for c in range(COLS) for r in range(ROWS)],
        "groove_rgb": [list(p.groove_rgb_at(c, r)) for c in range(COLS) for r in range(ROWS)],
    }

steps = []
for i in range(160):
    k = rng.random()
    if k < 0.15:
        op = {"op": "setLevel", "cells": rand_cells(), "value": rng.randint(-3, 9)}
        p.set_level(op["cells"], op["value"])
    elif k < 0.30:
        op = {"op": "adjustLevel", "cells": rand_cells(), "delta": rng.randint(-4, 4)}
        p.adjust_level(op["cells"], op["delta"])
    elif k < 0.40:
        imported = rng.random() < 0.3
        op = {"op": "addColor", "rgb": [rng.randint(-20, 280) for _ in range(3)], "name": f"C{i}",
              "source": "imported" if imported else "builtin"}
        if imported:
            op["importIndex"] = rng.randint(0, 6)
        p.add_color(op["rgb"], op["name"], ColorSource(op["source"]), op.get("importIndex"))
    elif k < 0.52:
        op = {"op": "setFaceRef", "cells": rand_cells(), "ref": rng.choice([DEFAULT_REF] + ids())}
        p.set_face_ref(op["cells"], op["ref"])
    elif k < 0.62:
        op = {"op": "setWallRef", "cells": rand_cells(), "ref": rng.choice([DEFAULT_REF, INHERIT_REF] + ids())}
        p.set_wall_ref(op["cells"], op["ref"])
    elif k < 0.67:
        op = {"op": "setGrooveRef", "ref": rng.choice([DEFAULT_REF] + ids())}
        p.set_groove_ref(op["ref"])
    elif k < 0.75:
        if len(p.palette) <= 1:
            continue
        op = {"op": "removeColor", "id": rng.choice(ids())}
        p.remove_color(op["id"])
    elif k < 0.82:
        op = {"op": "moveColor", "id": rng.choice(ids()), "position": rng.randint(-2, len(p.palette) + 2)}
        p.move_color(op["id"], op["position"])
    elif k < 0.87:
        op = {"op": "setColorRgb", "id": rng.choice(ids()), "rgb": [rng.randint(-20, 280) for _ in range(3)]}
        p.set_color_rgb(op["id"], op["rgb"])
    elif k < 0.90:
        op = {"op": "renameColor", "id": rng.choice(ids()), "name": f"R{i}"}
        p.rename_color(op["id"], op["name"])
    elif k < 0.93:
        op = {"op": "setGrooveColorEnabled", "value": rng.random() < 0.5}
        p.set_groove_color_enabled(op["value"])
    elif k < 0.96:
        op = {"op": "setGrooveColorDepth", "value": rng.choice([0.0, 0.25, 0.5, 1.5, 3.0])}
        p.set_groove_color_depth(op["value"])
    else:
        name, value = rng.choice([("hex_width_mm", 10.0), ("hex_width_mm", 6.5), ("hex_height_mm", 3.0),
                                  ("plate_min_thickness_mm", 2.5), ("groove_width_mm", 0.8), ("groove_depth_mm", 0.3)])
        op = {"op": "setParameter", "name": name, "value": value}
        p.set_parameter(name, value)
    ev = events[-1]
    assert len(events) == 1, events
    events.clear()
    steps.append({"op": op, "event": {"kind": ev.kind.name, "cells": [list(c) for c in ev.cells],
                                      **({"name": ev.parameter_name} if ev.parameter_name else {})},
                  "state": snapshot() if i % 8 == 0 else {k: v for k, v in snapshot().items() if not k.endswith("_rgb")}})

out = {"_comment": "Generated from the Python model by gen_model_fixture.py (seed 20261205): each step's op, the one event it emitted, and the state after it. Grid 4x3, arrays in hex_id order.",
       "cols": COLS, "rows": ROWS, "initial": None, "steps": steps}
p0 = Project(GridSize(COLS, ROWS)); p = p0
out["initial"] = snapshot()
json.dump(out, open(sys.argv[1], "w"), separators=(",", ":"))
print(len(steps), "steps")
