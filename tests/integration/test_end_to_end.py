"""Phase 8 · Step 1 — end-to-end flow across every layer (headless).

Drives the public surface the way the app does — edits through the Editing Engine
(undoable), Persistence for save/load, and the STL Exporter for export — and asserts
the printable invariants hold and that color is viewport-only (round-trips in JSON,
absent from STL).
"""

from __future__ import annotations

import trimesh

from hexdio.editing.commands import AdjustLevels, PaintFaceRef
from hexdio.editing.engine import EditingEngine
from hexdio.io import persistence
from hexdio.io.stl_exporter import export_stl
from hexdio.model.grid import GridSize
from hexdio.model.parameters import Parameters
from hexdio.model.project import Project


def _build_project() -> Project:
    project = Project(GridSize(5, 5), Parameters(), name="Diorama")
    green = project.add_color((30, 160, 60), "Green")
    engine = EditingEngine(project)

    # Raise a ridge, paint it, and a second patch — all undoable.
    engine.push(AdjustLevels(project, [(1, 1), (1, 2), (1, 3)], 2))
    engine.push(AdjustLevels(project, [(2, 2)], 1))
    engine.push(PaintFaceRef(project, [(1, 1), (1, 2)], green))

    # Undo/redo round-trips cleanly.
    engine.undo()  # undo the paint
    assert project.face_rgb_at(1, 1) != (30, 160, 60)
    engine.redo()
    assert project.face_rgb_at(1, 1) == (30, 160, 60)

    assert project.dirty is True
    return project


def test_new_edit_save_load_export(tmp_path):
    project = _build_project()

    # --- save -> load round-trips losslessly --------------------------
    hexdio_path = persistence.save(project, tmp_path / "diorama.hexdio")
    assert project.dirty is False  # save marks clean

    result = persistence.load(hexdio_path)
    loaded = result.project
    assert result.warnings == []
    assert loaded.grid == GridSize(5, 5)
    assert loaded.parameters == Parameters()
    assert loaded.level_at(1, 2) == 2
    assert loaded.level_at(2, 2) == 1
    assert loaded.face_rgb_at(1, 1) == (30, 160, 60)

    # --- export STL is a clean printable solid ------------------------
    stl_path = tmp_path / "diorama.stl"
    export = export_stl(loaded, stl_path)
    assert stl_path.exists()
    assert export.triangle_count > 0

    mesh = trimesh.load(stl_path)
    assert mesh.is_watertight
    assert mesh.is_winding_consistent
    assert mesh.bounds[0][2] == 0.0  # rests on the build plate (min Z = 0)


def test_color_is_viewport_only(tmp_path):
    """Colors round-trip in JSON but never change the exported geometry."""
    project = _build_project()

    before = export_stl(project, tmp_path / "before.stl")

    # Recolor every painted hex — geometry must be identical.
    engine = EditingEngine(project)
    red = project.add_color((200, 30, 30), "Red")
    engine.push(PaintFaceRef(project, [(1, 1), (1, 2)], red))
    after = export_stl(project, tmp_path / "after.stl")

    assert after.triangle_count == before.triangle_count
    assert after.volume_mm3 == before.volume_mm3
    assert after.size_mm == before.size_mm

    # The color does live in the saved project JSON (in the palette).
    saved = persistence.save(project, tmp_path / "p.hexdio")
    text = saved.read_text(encoding="utf-8")
    assert "#C81E1E" in text  # (200, 30, 30) as #RRGGBB
