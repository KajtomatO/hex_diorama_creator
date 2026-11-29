"""Export mesh: watertight, grounded, min Z = 0, validation surfaced as GeometryError."""

import numpy as np
import pytest

from hexdio.geometry import GeometryError, build_export_mesh
from hexdio.geometry import builder as builder_mod
from hexdio.model import GridSize, Project


def _flat(cols, rows):
    return Project(GridSize(cols, rows))


def _mixed_5x5():
    p = Project(GridSize(5, 5))
    p.set_level([(0, 0), (2, 2), (4, 1)], 3)
    p.set_level([(1, 1)], 1)
    return p


@pytest.mark.parametrize("project", [_flat(5, 5), _mixed_5x5()], ids=["flat", "mixed"])
def test_export_mesh_is_printable_and_grounded(project):
    mesh = build_export_mesh(project)
    assert mesh.is_watertight
    assert mesh.is_winding_consistent
    assert mesh.bounds[0, 2] == pytest.approx(0.0, abs=1e-9)


def test_flat_plate_top_is_at_plate_thickness():
    mesh = build_export_mesh(_flat(5, 5))
    # all hexes level 0 -> caps flush with plate top at z = T = 2.0
    assert mesh.bounds[1, 2] == pytest.approx(2.0)


def test_flat_5x5_volume_regression():
    mesh = build_export_mesh(_flat(5, 5))
    # regression snapshot of the fused solid block (5x5 flat, subtle grooves).
    assert mesh.volume == pytest.approx(2704.16, rel=1e-3)


def test_broken_assembly_raises_geometry_error(monkeypatch):
    good = builder_mod.assemble_mesh(_flat(2, 2))
    broken = good.copy()
    broken.faces = np.delete(broken.faces, 0, axis=0)  # punch a hole
    monkeypatch.setattr(builder_mod, "assemble_mesh", lambda _project: broken)
    with pytest.raises(GeometryError, match="not printable"):
        build_export_mesh(_flat(2, 2))


def test_geometry_error_message_has_diagnostics(monkeypatch):
    good = builder_mod.assemble_mesh(_flat(2, 2))
    broken = good.copy()
    broken.faces = np.delete(broken.faces, 0, axis=0)
    monkeypatch.setattr(builder_mod, "assemble_mesh", lambda _project: broken)
    with pytest.raises(GeometryError, match="open_edges="):
        build_export_mesh(_flat(2, 2))
