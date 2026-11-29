"""Pure camera-preset geometry for the viewport (no VTK/GL).

Each preset returns a PyVista ``camera_position`` triple
``(position, focal_point, view_up)`` for a given axis-aligned bounding box
``(xmin, xmax, ymin, ymax, zmin, zmax)``. Keeping this render-free makes the
Top/Iso/Front orientation logic unit-testable; the widget only *applies* the result.

Convention: Z is up (the diorama's print axis). Top looks straight down −Z, Front
looks along +Y from the −Y side, and Iso is the front-right-top three-quarter view.
"""

from __future__ import annotations

import math

Bounds = tuple[float, float, float, float, float, float]
Vec3 = tuple[float, float, float]
CameraPose = tuple[Vec3, Vec3, Vec3]

#: How far back the camera sits, as a multiple of the bounding-sphere radius.
_DISTANCE_FACTOR = 2.5


def _center_radius(bounds: Bounds) -> tuple[Vec3, float]:
    xmin, xmax, ymin, ymax, zmin, zmax = bounds
    center = ((xmin + xmax) / 2.0, (ymin + ymax) / 2.0, (zmin + zmax) / 2.0)
    radius = 0.5 * math.sqrt((xmax - xmin) ** 2 + (ymax - ymin) ** 2 + (zmax - zmin) ** 2)
    return center, max(radius, 1e-6)


def top_view(bounds: Bounds) -> CameraPose:
    """Look straight down (−Z); +Y points up on screen."""
    (cx, cy, cz), r = _center_radius(bounds)
    d = _DISTANCE_FACTOR * r
    return ((cx, cy, cz + d), (cx, cy, cz), (0.0, 1.0, 0.0))


def front_view(bounds: Bounds) -> CameraPose:
    """Look along +Y from the front (−Y side); +Z points up."""
    (cx, cy, cz), r = _center_radius(bounds)
    d = _DISTANCE_FACTOR * r
    return ((cx, cy - d, cz), (cx, cy, cz), (0.0, 0.0, 1.0))


def iso_view(bounds: Bounds) -> CameraPose:
    """Front-right-top three-quarter (isometric-ish) view; +Z points up."""
    (cx, cy, cz), r = _center_radius(bounds)
    d = _DISTANCE_FACTOR * r / math.sqrt(3.0)
    return ((cx + d, cy - d, cz + d), (cx, cy, cz), (0.0, 0.0, 1.0))
