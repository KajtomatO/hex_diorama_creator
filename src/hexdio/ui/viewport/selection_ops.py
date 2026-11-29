"""Render-free helpers for box selection.

The viewport projects each hex centre to screen coordinates (a GL step) and then
asks :func:`cells_in_rect` which of them fall inside the rubber-band rectangle.
Keeping the enclosure test pure makes the box-select maths unit-testable; the widget
only supplies the projected points.
"""

from __future__ import annotations

import numpy as np

__all__ = ["cells_in_rect"]


def cells_in_rect(points2d: np.ndarray, x0: float, y0: float, x1: float, y1: float) -> np.ndarray:
    """Indices of ``points2d`` (``(N, 2)``) inside the rectangle ``(x0,y0)-(x1,y1)``.

    The corners may be given in any order; the rectangle is normalised here.
    """
    pts = np.asarray(points2d, dtype=float)
    if pts.size == 0:
        return np.empty(0, dtype=np.intp)
    xmin, xmax = sorted((x0, x1))
    ymin, ymax = sorted((y0, y1))
    inside = (pts[:, 0] >= xmin) & (pts[:, 0] <= xmax) & (pts[:, 1] >= ymin) & (pts[:, 1] <= ymax)
    return np.flatnonzero(inside)
