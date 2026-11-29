"""Geometry builder errors."""

from __future__ import annotations


class GeometryError(RuntimeError):
    """Raised when the builder cannot produce a valid printable mesh.

    Carries human-readable diagnostics (watertightness, winding, open-edge count,
    Euler number) so the STL Exporter can surface a clear message.
    """
