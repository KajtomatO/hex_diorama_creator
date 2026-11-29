"""Single hex solid (fused-block design): closed solid, cap/channel/base Z levels."""

import numpy as np
import pytest
import trimesh

from hexdio.geometry import (
    CAP_FACE_COUNT,
    cap_z,
    groove_floor_z,
    hex_metrics,
    inset_radius,
    single_hex_solid,
)
from hexdio.model import Parameters

CENTER = (1.0, -2.0)


def test_single_hex_is_a_closed_watertight_solid():
    verts, faces = single_hex_solid(CENTER, Parameters(), level=2)
    assert verts.shape == (25, 3)
    assert faces.shape == (46, 3)
    mesh = trimesh.Trimesh(vertices=verts, faces=faces, process=True)
    assert mesh.is_watertight
    assert mesh.is_winding_consistent
    assert mesh.volume > 0


def test_cap_z_and_groove_floor_levels():
    p = Parameters()
    assert cap_z(p, 0) == pytest.approx(2.0)  # flush with plate top T
    assert cap_z(p, 3) == pytest.approx(2.0 + 3 * 5.5)
    # channel floor is groove_depth below this hex's own top
    assert groove_floor_z(p, 0) == pytest.approx(2.0 - 0.4)
    assert groove_floor_z(p, 2) == pytest.approx(cap_z(p, 2) - 0.4)


def test_vertex_z_layout():
    p = Parameters()
    level = 2
    verts, _ = single_hex_solid(CENTER, p, level)
    z_top = cap_z(p, level)
    z_groove = groove_floor_z(p, level)
    assert np.allclose(verts[0:6, 2], z_top)  # T cap rim
    assert np.allclose(verts[6:12, 2], z_groove)  # Gi inner channel
    assert np.allclose(verts[12:18, 2], z_groove)  # Gf outer channel
    assert np.allclose(verts[18:24, 2], 0.0)  # B base
    assert verts[24, 2] == pytest.approx(z_top)  # C centre


def test_solid_spans_z_zero_to_top():
    p = Parameters()
    verts, faces = single_hex_solid(CENTER, p, level=3)
    mesh = trimesh.Trimesh(vertices=verts, faces=faces, process=False)
    z_min, z_max = mesh.bounds[:, 2]
    assert z_min == pytest.approx(0.0)
    assert z_max == pytest.approx(cap_z(p, 3))


def test_inset_cap_smaller_than_full_hex():
    p = Parameters()
    metrics = hex_metrics(p)
    r_inset = inset_radius(p)
    assert r_inset < metrics.R
    # the cap edge (apothem) is inset by exactly groove_width/2.
    inset_apothem = r_inset * np.sqrt(3.0) / 2.0
    assert (metrics.a - inset_apothem) == pytest.approx(p.groove_width_mm / 2.0)


def test_cap_faces_are_first_and_point_up():
    p = Parameters()
    verts, faces = single_hex_solid(CENTER, p, level=1)
    mesh = trimesh.Trimesh(vertices=verts, faces=faces, process=False)
    cap_normals = mesh.face_normals[:CAP_FACE_COUNT]
    assert np.all(cap_normals[:, 2] > 0)  # cap faces point +Z
