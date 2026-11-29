"""STL export: binary STL, watertight round-trip, validation."""

import numpy as np
import pytest
import trimesh

from hexdio.geometry import build_export_mesh
from hexdio.io import ExportError, ExportResult, export_stl
from hexdio.io import stl_exporter as stl_mod
from hexdio.model import GridSize, Project


def _flat(cols, rows):
    return Project(GridSize(cols, rows))


def _mixed_5x5():
    p = Project(GridSize(5, 5))
    p.set_level([(0, 0), (2, 2), (4, 1)], 3)
    p.set_level([(1, 1)], 1)
    return p


@pytest.mark.parametrize("project", [_flat(3, 3), _mixed_5x5()], ids=["flat3x3", "mixed5x5"])
def test_export_round_trips_watertight(tmp_path, project):
    out = tmp_path / "diorama.stl"
    result = export_stl(project, out)

    assert isinstance(result, ExportResult)
    assert result.path == out
    assert out.exists()

    reloaded = trimesh.load(out)
    assert reloaded.is_watertight
    assert reloaded.is_winding_consistent
    assert reloaded.bounds[0, 2] == pytest.approx(0.0, abs=1e-6)


def test_reloaded_volume_matches_source(tmp_path):
    project = _mixed_5x5()
    out = tmp_path / "d.stl"
    result = export_stl(project, out)

    source = build_export_mesh(project)
    reloaded = trimesh.load(out)
    assert reloaded.volume == pytest.approx(source.volume, rel=1e-4)
    assert result.volume_mm3 == pytest.approx(source.volume, rel=1e-4)
    assert result.triangle_count == len(source.faces)


def test_dimensions_in_mm_match_expectations(tmp_path):
    project = _flat(3, 3)
    out = tmp_path / "d.stl"
    result = export_stl(project, out)

    source = build_export_mesh(project)
    # extents are millimetres; round-trip preserves them.
    assert result.size_mm == pytest.approx(tuple(source.extents), rel=1e-5)
    assert result.size_mm[2] == pytest.approx(2.0, rel=1e-5)  # flat plate height = T


def test_written_file_is_binary_stl(tmp_path):
    project = _flat(3, 3)
    out = tmp_path / "d.stl"
    result = export_stl(project, out)

    data = out.read_bytes()
    # Binary STL: 80-byte header + uint32 count + 50 bytes per triangle.
    assert len(data) == 84 + 50 * result.triangle_count
    assert not data[:5].lower().startswith(b"solid")  # not ASCII
    count = int(np.frombuffer(data[80:84], dtype="<u4")[0])
    assert count == result.triangle_count


def test_creates_parent_directories(tmp_path):
    out = tmp_path / "nested" / "sub" / "d.stl"
    export_stl(_flat(2, 2), out)
    assert out.exists()


def test_non_watertight_mesh_raises_export_error(tmp_path, monkeypatch):
    good = build_export_mesh(_flat(2, 2))
    broken = good.copy()
    broken.faces = np.delete(broken.faces, 0, axis=0)  # punch a hole
    monkeypatch.setattr(stl_mod, "build_export_mesh", lambda _m: broken)

    with pytest.raises(ExportError, match="non-manifold"):
        export_stl(_flat(2, 2), tmp_path / "bad.stl")
