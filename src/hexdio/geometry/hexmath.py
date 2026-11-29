"""Flat-top hex metrics and ``(col, row) -> world (x, y)`` layout.

All values are in millimetres. The hexes are **flat-top** in the offset sense used
throughout the app: vertices sit at angles ``0, 60, ... 300`` degrees, so each hex
has a point at left/right (``±R`` on x) and a flat edge at top/bottom (``±W/2`` on
y). See ARCHITECTURE.md "Geometry & Mesh Design → Hex metrics".

Let ``W = hex_width_mm`` (flat-to-flat). Then:

- apothem ``a = W/2`` (centre → edge),
- circumradius ``R = W/√3`` (centre → vertex),
- column spacing (x between adjacent columns) ``= 1.5·R = (√3/2)·W``,
- row spacing (y between centres in a column) ``= W``,
- odd columns are offset up by ``W/2`` (classic offset layout).

The grid is centred on the XY origin (its centroid is ≈ ``(0, 0)``) for pleasant
orbiting; the export pipeline later translates the whole mesh so ``min Z = 0``.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from hexdio.model import GridSize, Parameters

#: Flat-top hex vertex angles, in radians: 0, 60, ... 300 degrees.
_CORNER_ANGLES = np.deg2rad(np.arange(6) * 60.0)


@dataclass(frozen=True)
class HexMetrics:
    """Derived flat-top hex dimensions for a given ``hex_width_mm`` (all mm)."""

    a: float  # apothem (centre -> edge), = W/2
    R: float  # circumradius (centre -> vertex), = W/√3
    col_spacing: float  # x distance between adjacent column centres
    row_spacing: float  # y distance between row centres in a column


def hex_metrics(params: Parameters) -> HexMetrics:
    """Derive :class:`HexMetrics` from ``params.hex_width_mm``."""
    w = params.hex_width_mm
    r = w / math.sqrt(3.0)
    return HexMetrics(
        a=w / 2.0,
        R=r,
        col_spacing=1.5 * r,
        row_spacing=w,
    )


def hex_corner_offsets(radius: float, inset_mm: float = 0.0) -> np.ndarray:
    """The 6 flat-top vertex offsets (relative to centre) as an ``(6, 2)`` array.

    ``inset_mm`` shrinks the hexagon so every edge moves inward by exactly
    ``inset_mm`` along its normal (uniform scale about the centre). Pass
    ``groove_width_mm / 2`` to carve the groove channel between neighbours.
    """
    corners = radius * np.column_stack((np.cos(_CORNER_ANGLES), np.sin(_CORNER_ANGLES)))
    if inset_mm:
        apothem = radius * math.sqrt(3.0) / 2.0
        scale = (apothem - inset_mm) / apothem
        corners = corners * scale
    return corners


def _centering_offset(metrics: HexMetrics, grid: GridSize) -> tuple[float, float]:
    """Offset to subtract from raw centres so the grid centroid is exactly origin."""
    offset_x = (grid.cols - 1) / 2.0 * metrics.col_spacing
    odd_fraction = (grid.cols // 2) / grid.cols
    offset_y = (grid.rows - 1) / 2.0 * metrics.row_spacing
    offset_y += metrics.row_spacing / 2.0 * odd_fraction
    return offset_x, offset_y


def cell_center(col: int, row: int, params: Parameters, grid: GridSize) -> tuple[float, float]:
    """World ``(x, y)`` centre of hex ``(col, row)``, centred on the origin."""
    metrics = hex_metrics(params)
    offset_x, offset_y = _centering_offset(metrics, grid)
    x = col * metrics.col_spacing - offset_x
    y = row * metrics.row_spacing + (col % 2) * (metrics.row_spacing / 2.0) - offset_y
    return x, y


def cell_to_hex_id(col: int, row: int, grid: GridSize) -> int:
    """Map ``(col, row)`` to its flat ``hex_id`` (``col*rows + row``)."""
    return col * grid.rows + row


def hex_id_to_cell(hex_id: int, grid: GridSize) -> tuple[int, int]:
    """Inverse of :func:`cell_to_hex_id`: ``hex_id`` to ``(col, row)``."""
    return divmod(hex_id, grid.rows)


def all_cell_centers(params: Parameters, grid: GridSize) -> np.ndarray:
    """All hex centres as an ``(cols*rows, 2)`` array, ordered ``hex_id = col*rows + row``."""
    metrics = hex_metrics(params)
    offset_x, offset_y = _centering_offset(metrics, grid)
    cols = np.arange(grid.cols)
    rows = np.arange(grid.rows)
    col_grid, row_grid = np.meshgrid(cols, rows, indexing="ij")  # both (cols, rows)
    x = col_grid * metrics.col_spacing - offset_x
    y = row_grid * metrics.row_spacing + (col_grid % 2) * (metrics.row_spacing / 2.0) - offset_y
    return np.column_stack((x.ravel(), y.ravel()))
