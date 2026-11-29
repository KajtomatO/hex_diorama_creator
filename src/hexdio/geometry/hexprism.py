"""Geometry for a single hex as a closed solid in the fused-block design.

Each hex is a **full-hex column** from ``z = 0`` up to its top, with a shallow
flat-bottom channel carved around the top edge so the hex outline is visible. The
solid stays continuous below the channel; adjacent hexes share full-hex walls, so
concatenating/unioning them yields one contiguous block (see ARCHITECTURE.md
"Geometry & Mesh Design"). All coordinates are world-space millimetres, Z-up.

Z reference for a hex at integer ``level`` ``L`` (``T = plate_min_thickness_mm``,
``h = hex_height_mm``, ``d = groove_depth_mm``):

- ``z_top = T + L*h`` — the flat top cap (inset hexagon).
- ``z_groove = z_top - d`` — the flat channel floor around the cap (measured down
  from this hex's own top, NOT a global floor).

The cap footprint is the hexagon inset by ``groove_width_mm / 2`` on every edge,
so the channel between two equal-level neighbours is ``groove_width_mm`` wide.

Per-hex vertex layout (25 verts):
    T  0..5   inset rim @ z_top      (flat top cap edge)
    Gi 6..11  inset rim @ z_groove   (inner channel edge)
    Gf 12..17 full rim  @ z_groove   (outer channel edge / channel floor)
    B  18..23 full rim  @ z = 0      (base)
    C  24      centre   @ z_top      (cap fan apex)

Faces (46), grouped so the first :data:`CAP_FACE_COUNT` are the top cap:
    cap(6) | inset walls(12) | channel ring(12) | full-hex walls(12) | base fan(4)
All normals face outward (cap +Z, base -Z), so the solid is winding-consistent.
"""

from __future__ import annotations

import numpy as np

from hexdio.model import Parameters

from .hexmath import hex_corner_offsets, hex_metrics

#: Vertices emitted per hex.
VERTS_PER_HEX = 25

#: Number of leading faces that form the top cap (the only faces that take the hex color).
CAP_FACE_COUNT = 6


def inset_radius(params: Parameters) -> float:
    """Circumradius of the inset top-cap hexagon (footprint of the flat top)."""
    metrics = hex_metrics(params)
    scale = (metrics.a - params.groove_width_mm / 2.0) / metrics.a
    return metrics.R * scale


def cap_z(params: Parameters, level: int) -> float:
    """World Z of a hex's flat top cap at the given integer level."""
    return params.plate_min_thickness_mm + level * params.hex_height_mm


def groove_floor_z(params: Parameters, level: int) -> float:
    """World Z of the channel floor for a hex at ``level`` (``cap_z - groove_depth``)."""
    return cap_z(params, level) - params.groove_depth_mm


def _hex_solid_face_pattern() -> np.ndarray:
    faces: list[list[int]] = []
    for i in range(6):
        j = (i + 1) % 6
        faces.append([24, i, j])  # top cap fan (+Z)
    for i in range(6):
        j = (i + 1) % 6
        faces.append([i, 6 + i, 6 + j])  # inset wall: cap edge -> channel inner
        faces.append([i, 6 + j, j])
    for i in range(6):
        j = (i + 1) % 6
        faces.append([6 + i, 12 + i, 12 + j])  # channel ring floor (+Z)
        faces.append([6 + i, 12 + j, 6 + j])
    for i in range(6):
        j = (i + 1) % 6
        faces.append([12 + i, 18 + i, 18 + j])  # full-hex wall: channel outer -> base
        faces.append([12 + i, 18 + j, 12 + j])
    for k in range(1, 5):
        faces.append([18, 18 + k + 1, 18 + k])  # base fan (-Z)
    return np.array(faces, dtype=np.int64)


#: Face index pattern (relative to a hex's 25-vertex block); see module docstring.
HEX_SOLID_FACES = _hex_solid_face_pattern()


def hex_vertices(
    centers: np.ndarray, z_top: np.ndarray, z_groove: np.ndarray, params: Parameters
) -> np.ndarray:
    """Vectorised vertices for many hexes: ``centers (N,2)`` -> ``(N, 25, 3)``.

    ``z_top`` and ``z_groove`` are ``(N,)`` arrays (per-hex cap / channel-floor Z).
    """
    metrics = hex_metrics(params)
    full = hex_corner_offsets(metrics.R)  # (6, 2)
    inset = hex_corner_offsets(inset_radius(params))  # (6, 2)
    n = centers.shape[0]

    full_xy = centers[:, None, :] + full[None, :, :]  # (N, 6, 2)
    inset_xy = centers[:, None, :] + inset[None, :, :]  # (N, 6, 2)
    top_z = np.broadcast_to(z_top[:, None, None], (n, 6, 1))
    groove_z = np.broadcast_to(z_groove[:, None, None], (n, 6, 1))

    cap = np.concatenate([inset_xy, top_z], axis=2)  # T
    chan_inner = np.concatenate([inset_xy, groove_z], axis=2)  # Gi
    chan_outer = np.concatenate([full_xy, groove_z], axis=2)  # Gf
    base = np.concatenate([full_xy, np.zeros((n, 6, 1))], axis=2)  # B
    center = np.concatenate([centers, z_top[:, None]], axis=1).reshape(n, 1, 3)  # C
    return np.concatenate([cap, chan_inner, chan_outer, base, center], axis=1)


def single_hex_solid(
    center: tuple[float, float], params: Parameters, level: int
) -> tuple[np.ndarray, np.ndarray]:
    """Closed full-hex solid (cap + channel + walls + base) for one hex.

    Returns ``(vertices[25, 3], faces[46, 3])``; the mesh is watertight on its own.
    Used for the **export** union (color-free).
    """
    verts = hex_vertices(
        np.asarray([center], dtype=float),
        np.asarray([cap_z(params, level)], dtype=float),
        np.asarray([groove_floor_z(params, level)], dtype=float),
        params,
    ).reshape(VERTS_PER_HEX, 3)
    return verts, HEX_SOLID_FACES


# --- display layout (richer: full-hex wall split at the groove-color spill depth) ---
#
# The DISPLAY solid adds a horizontal split ring (M) on the full-hex wall so the
# groove color can spill down the wall by a configurable depth and be a distinct
# face group. Per-hex vertex layout (31 verts):
#     T  0..5   inset rim @ z_top      (cap)
#     Gi 6..11  inset rim @ z_groove   (channel inner)
#     Gf 12..17 full rim  @ z_groove   (channel outer / top of wall)
#     M  18..23 full rim  @ z_band     (wall colour split; z_band = max(z_groove-spill, 0))
#     B  24..29 full rim  @ z = 0      (base)
#     C  30      centre   @ z_top
DISPLAY_VERTS_PER_HEX = 31

# Color slot each display face draws from: 0 = face (top) color, 1 = groove color,
# 2 = wall color. Cap + inset walls -> face; channel floor + wall spill band ->
# groove; lower wall + base -> wall.
SLOT_FACE, SLOT_GROOVE, SLOT_WALL = 0, 1, 2


def _hex_display_pattern() -> tuple[np.ndarray, np.ndarray]:
    faces: list[list[int]] = []
    slots: list[int] = []

    def add(face: list[int], slot: int) -> None:
        faces.append(face)
        slots.append(slot)

    for i in range(6):
        j = (i + 1) % 6
        add([30, i, j], SLOT_FACE)  # top cap fan
    for i in range(6):
        j = (i + 1) % 6
        add([i, 6 + i, 6 + j], SLOT_FACE)  # inset ("groove") wall
        add([i, 6 + j, j], SLOT_FACE)
    for i in range(6):
        j = (i + 1) % 6
        add([6 + i, 12 + i, 12 + j], SLOT_GROOVE)  # channel floor ring
        add([6 + i, 12 + j, 6 + j], SLOT_GROOVE)
    for i in range(6):
        j = (i + 1) % 6
        add([12 + i, 18 + i, 18 + j], SLOT_GROOVE)  # wall spill band (Gf -> M)
        add([12 + i, 18 + j, 12 + j], SLOT_GROOVE)
    for i in range(6):
        j = (i + 1) % 6
        add([18 + i, 24 + i, 24 + j], SLOT_WALL)  # lower hex wall (M -> B)
        add([18 + i, 24 + j, 18 + j], SLOT_WALL)
    for k in range(1, 5):
        add([24, 24 + k + 1, 24 + k], SLOT_WALL)  # base fan
    return np.array(faces, dtype=np.int64), np.array(slots, dtype=np.int64)


#: Display face index pattern and the per-face color slot (see module docstring).
HEX_DISPLAY_FACES, HEX_DISPLAY_FACE_SLOT = _hex_display_pattern()


def display_hex_vertices(
    centers: np.ndarray,
    z_top: np.ndarray,
    z_groove: np.ndarray,
    z_band: np.ndarray,
    params: Parameters,
) -> np.ndarray:
    """Vectorised display vertices ``(N, 31, 3)`` (adds the wall split ring ``M``)."""
    metrics = hex_metrics(params)
    full = hex_corner_offsets(metrics.R)
    inset = hex_corner_offsets(inset_radius(params))
    n = centers.shape[0]
    full_xy = centers[:, None, :] + full[None, :, :]
    inset_xy = centers[:, None, :] + inset[None, :, :]

    def z(values: np.ndarray) -> np.ndarray:
        return np.broadcast_to(values[:, None, None], (n, 6, 1))

    cap = np.concatenate([inset_xy, z(z_top)], axis=2)  # T
    chan_inner = np.concatenate([inset_xy, z(z_groove)], axis=2)  # Gi
    chan_outer = np.concatenate([full_xy, z(z_groove)], axis=2)  # Gf
    split = np.concatenate([full_xy, z(z_band)], axis=2)  # M
    base = np.concatenate([full_xy, np.zeros((n, 6, 1))], axis=2)  # B
    center = np.concatenate([centers, z_top[:, None]], axis=1).reshape(n, 1, 3)  # C
    return np.concatenate([cap, chan_inner, chan_outer, split, base, center], axis=1)
