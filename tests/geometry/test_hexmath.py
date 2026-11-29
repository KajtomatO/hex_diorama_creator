"""Hex metrics and layout: spacing, corner geometry, and grid centering."""

import math

import numpy as np
import pytest

from hexdio.geometry import (
    all_cell_centers,
    cell_center,
    hex_corner_offsets,
    hex_metrics,
)
from hexdio.model import GridSize, Parameters

W = 8.0  # default hex_width_mm


def test_metrics_for_default_width():
    m = hex_metrics(Parameters())
    assert m.a == pytest.approx(4.0)
    assert m.R == pytest.approx(4.6188, abs=1e-4)
    assert m.col_spacing == pytest.approx(6.9282, abs=1e-4)
    assert m.row_spacing == pytest.approx(8.0)


def test_col_spacing_identity():
    # 1.5*R == (√3/2)*W
    m = hex_metrics(Parameters())
    assert m.col_spacing == pytest.approx(1.5 * m.R)
    assert m.col_spacing == pytest.approx(math.sqrt(3.0) / 2.0 * W)


def test_adjacent_columns_offset_in_y_by_half_width():
    params = Parameters()
    grid = GridSize(5, 5)
    _, y0 = cell_center(0, 2, params, grid)
    _, y1 = cell_center(1, 2, params, grid)
    assert (y1 - y0) == pytest.approx(W / 2.0)


def test_corner_offsets_lie_on_circumradius_circle():
    m = hex_metrics(Parameters())
    corners = hex_corner_offsets(m.R)
    assert corners.shape == (6, 2)
    radii = np.linalg.norm(corners, axis=1)
    assert np.allclose(radii, m.R)


def test_corner_angles_give_flat_top():
    m = hex_metrics(Parameters())
    corners = hex_corner_offsets(m.R)
    # vertices at 0 deg (+x) and 180 deg (-x): points left/right.
    assert corners[0] == pytest.approx([m.R, 0.0])
    assert corners[3] == pytest.approx([-m.R, 0.0])
    # flat top edge sits at y = +W/2 (= apothem), flat bottom at -W/2.
    assert corners[:, 1].max() == pytest.approx(m.a)
    assert corners[:, 1].min() == pytest.approx(-m.a)


def test_inset_shrinks_each_edge_by_inset_mm():
    m = hex_metrics(Parameters())
    inset = 0.3  # groove_width_mm / 2 for default 0.6
    base = hex_corner_offsets(m.R)
    inset_corners = hex_corner_offsets(m.R, inset_mm=inset)
    # apothem (centre -> edge midpoint) shrinks by exactly inset_mm.
    base_apothem = _edge_apothem(base)
    inset_apothem = _edge_apothem(inset_corners)
    assert (base_apothem - inset_apothem) == pytest.approx(inset)
    # corners move strictly inward.
    assert np.all(np.linalg.norm(inset_corners, axis=1) < np.linalg.norm(base, axis=1))


def test_grid_centroid_is_origin():
    params = Parameters()
    for grid in (GridSize(1, 1), GridSize(5, 5), GridSize(4, 7), GridSize(50, 50)):
        centers = all_cell_centers(params, grid)
        assert centers.shape == (grid.cols * grid.rows, 2)
        assert np.allclose(centers.mean(axis=0), [0.0, 0.0], atol=1e-9)


def test_all_cell_centers_matches_cell_center_ordering():
    params = Parameters()
    grid = GridSize(4, 3)
    centers = all_cell_centers(params, grid)
    for col in range(grid.cols):
        for row in range(grid.rows):
            hex_id = col * grid.rows + row
            assert centers[hex_id] == pytest.approx(cell_center(col, row, params, grid))


def test_single_cell_grid_centered_at_origin():
    assert cell_center(0, 0, Parameters(), GridSize(1, 1)) == pytest.approx((0.0, 0.0))


def _edge_apothem(corners: np.ndarray) -> float:
    """Distance from centre to the midpoint of the first edge."""
    midpoint = (corners[0] + corners[1]) / 2.0
    return float(np.linalg.norm(midpoint))
