"""Golden fixture for web/test/unit/editing, run on the Python app.

- colors: what the Python reader takes from the two PrusaSlicer test files (input to the TS merge tests).
- merge_first / merge_second: the Python merge on a project, importing the first file and then the second.
  The first import matches the web merge; the second shows the §11.3 defects PLAN.md D14/D24 fix.
- sequence: a seeded random command sequence pushed through the Python undo stack, with the state after
  every push, then after undoing everything, then after redoing everything.

Run from the repo root:
  QT_QPA_PLATFORM=offscreen PYTHONPATH=src .venv/bin/python web/test/fixtures/editing/gen_editing_fixture.py \
    > web/test/fixtures/editing/editing.json
"""
import json, random
from PySide6.QtWidgets import QApplication
from hexdio.editing import (EditingEngine, AdjustLevels, SetLevels, PaintFaceRef, PaintWallRef, SetGrooveRef,
                            ChangeParameter, AddColor, RemoveColor, SetColorRgb, RenameColor, MoveColor)
from hexdio.io.threemf_importer import read_3mf_colors, merge_colors_from_3mf
from hexdio.model import GridSize, Project, DEFAULT_REF, INHERIT_REF

app = QApplication.instance() or QApplication([])
FILES = {"hex_zestaw_kolorow": "files-for-tests/hex_zestaw_kolorow.3mf", "mini_test": "files-for-tests/mini_test.3mf"}


def palette(p):
    return [{"id": c.id, "rgb": list(c.rgb), "name": c.name, "source": c.source.value,
             **({"import_index": c.import_index} if c.import_index is not None else {})}
            for c in p.palette.ordered()]


def state(p):
    return {
        "levels": [int(v) for v in p.levels.ravel()],
        "face_ref": [int(v) for v in p.face_ref.ravel()],
        "wall_ref": [int(v) for v in p.wall_ref.ravel()],
        "groove_ref": int(p.groove_ref),
        "params": {k: float(getattr(p.parameters, k)) for k in
                   ["hex_width_mm", "hex_height_mm", "plate_min_thickness_mm", "groove_width_mm", "groove_depth_mm"]},
        "palette": palette(p),
    }


class Session:
    def __init__(self, project):
        self.project = project
        self.engine = EditingEngine(project)


out = {"colors": {k: [{"rgb": list(c.rgb), "name": c.name, "slot": c.slot} for c in read_3mf_colors(v)]
                  for k, v in FILES.items()}}

# --- merge: 8x8, one hex painted Earth Brown (id 5), one wall Water Blue (id 7) ---
p = Project(GridSize(8, 8))
p.set_face_ref((0, 0), 5)
p.set_wall_ref((1, 1), 7)
s = Session(p)
r1 = merge_colors_from_3mf(s, FILES["hex_zestaw_kolorow"])
out["merge_first"] = {"result": {"found": r1.imported, "added": r1.added, "removed": r1.removed},
                      "steps": s.engine.undo_stack.count(), "palette": palette(p)}
r2 = merge_colors_from_3mf(s, FILES["mini_test"])
out["merge_second"] = {"result": {"found": r2.imported, "added": r2.added, "removed": r2.removed},
                       "steps": s.engine.undo_stack.count(), "palette": palette(p)}

# --- random command sequence ---
rng = random.Random(20261205)
COLS, ROWS = 5, 4
p = Project(GridSize(COLS, ROWS))
s = Session(p)
ops = []


def cells():
    allc = [(c, r) for c in range(COLS) for r in range(ROWS)]
    rng.shuffle(allc)
    return allc[: rng.randint(1, 6)]


def some_ref(allow_default=True):
    ids = [c.id for c in p.palette.ordered()]
    if allow_default and rng.random() < 0.25:
        return DEFAULT_REF
    return rng.choice(ids)


states = [state(p)]
for i in range(70):
    k = rng.random()
    if k < 0.2:
        op = {"op": "AdjustLevels", "cells": cells(), "delta": rng.choice([-3, -1, 1, 1, 2, 5])}
        cmd = AdjustLevels(p, op["cells"], op["delta"])
    elif k < 0.3:
        op = {"op": "SetLevels", "cells": cells(), "value": rng.randint(0, 7)}
        cmd = SetLevels(p, op["cells"], op["value"])
    elif k < 0.45:
        op = {"op": "PaintFaceRef", "cells": cells(), "ref": some_ref()}
        cmd = PaintFaceRef(p, op["cells"], op["ref"])
    elif k < 0.55:
        ref = INHERIT_REF if rng.random() < 0.3 else some_ref()
        op = {"op": "PaintWallRef", "cells": cells(), "ref": ref}
        cmd = PaintWallRef(p, op["cells"], op["ref"])
    elif k < 0.6:
        op = {"op": "SetGrooveRef", "ref": some_ref()}
        cmd = SetGrooveRef(p, op["ref"])
    elif k < 0.67:
        name = rng.choice(["hex_width_mm", "hex_height_mm", "plate_min_thickness_mm", "groove_depth_mm"])
        val = {"hex_width_mm": rng.choice([6.0, 8.0, 10.5]), "hex_height_mm": rng.choice([3.0, 5.5, 7.0]),
               "plate_min_thickness_mm": rng.choice([1.5, 2.0, 3.0]), "groove_depth_mm": rng.choice([0.2, 0.4, 0.6])}[name]
        op = {"op": "ChangeParameter", "name": name, "value": val}
        cmd = ChangeParameter(p, name, val)
    elif k < 0.75:
        op = {"op": "AddColor", "rgb": [rng.randint(0, 255) for _ in range(3)], "name": f"C{i}"}
        cmd = AddColor(p, tuple(op["rgb"]), op["name"])
    elif k < 0.82:
        if len(p.palette) <= 2:
            continue
        op = {"op": "RemoveColor", "id": some_ref(False)}
        cmd = RemoveColor(p, op["id"])
    elif k < 0.88:
        op = {"op": "SetColorRgb", "id": some_ref(False), "rgb": [rng.randint(0, 255) for _ in range(3)]}
        cmd = SetColorRgb(p, op["id"], tuple(op["rgb"]))
    elif k < 0.93:
        op = {"op": "RenameColor", "id": some_ref(False), "name": f"N{i}"}
        cmd = RenameColor(p, op["id"], op["name"])
    else:
        op = {"op": "MoveColor", "id": some_ref(False), "position": rng.randint(0, len(p.palette) - 1)}
        cmd = MoveColor(p, op["id"], op["position"])
    s.engine.push(cmd)
    ops.append(op)
    states.append(state(p))

while s.engine.can_undo:
    s.engine.undo()
after_undo = state(p)
while s.engine.can_redo:
    s.engine.redo()
after_redo = state(p)
out["sequence"] = {"cols": COLS, "rows": ROWS, "ops": ops, "states": states,
                   "after_undo_all": after_undo, "after_redo_all": after_redo}
print(json.dumps(out, separators=(",", ":")))
