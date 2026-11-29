"""Fused-block assembly: export = watertight single solid; display = fast concat."""

import time

import pytest

from hexdio.geometry import assemble_mesh, build_display_mesh, build_export_mesh
from hexdio.model import GridSize, Project


def _flat(cols, rows):
    return Project(GridSize(cols, rows))


def _mixed_5x5():
    p = Project(GridSize(5, 5))
    p.set_level([(0, 0), (2, 2), (4, 1), (3, 4)], 3)
    p.set_level([(1, 1)], 1)
    return p


@pytest.mark.parametrize(
    "project",
    [_flat(1, 1), _flat(2, 2), _flat(5, 5), _mixed_5x5()],
    ids=["1x1", "2x2", "5x5-flat", "5x5-mixed"],
)
def test_fused_export_mesh_is_a_watertight_single_solid(project):
    mesh = assemble_mesh(project)
    assert mesh.is_watertight
    assert mesh.is_winding_consistent
    assert mesh.body_count == 1
    assert len(mesh.split(only_watertight=False)) == 1
    assert mesh.volume > 0


def test_export_base_sits_at_z_zero():
    mesh = build_export_mesh(_flat(5, 5))
    assert mesh.bounds[0, 2] == pytest.approx(0.0, abs=1e-9)


def test_raised_hexes_increase_volume_and_height():
    flat = build_export_mesh(_flat(5, 5))
    raised = build_export_mesh(_mixed_5x5())
    assert raised.volume > flat.volume
    assert raised.bounds[1, 2] > flat.bounds[1, 2]


def test_display_mesh_builds_fast_at_50x50():
    project = _flat(50, 50)
    start = time.perf_counter()
    mesh, _, _ = build_display_mesh(project)
    elapsed = time.perf_counter() - start
    assert 10_000 <= len(mesh.faces) <= 200_000
    assert elapsed < 1.0  # interactive hot path stays fast


def test_50x50_export_union_is_watertight():
    mesh = build_export_mesh(_flat(50, 50))
    assert mesh.is_watertight
    assert mesh.body_count == 1
