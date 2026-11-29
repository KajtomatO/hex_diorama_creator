"""STL export: write the watertight export mesh as a slicer-ready binary STL.

Guarantees (ARCHITECTURE.md "STL Exporter"): units are millimetres, Z-up, the
solid rests on the build plate (``min Z = 0``), and the mesh is verified
watertight + winding-consistent **before** writing. Color is never exported (STL
carries none).
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from hexdio.geometry import GeometryError, build_export_mesh, mesh_diagnostics
from hexdio.model import Project


class ExportError(RuntimeError):
    """Raised when a project cannot be written as a valid printable STL."""


@dataclass(frozen=True)
class ExportResult:
    """Summary of a successful export, for the UI status bar."""

    path: Path
    triangle_count: int
    volume_mm3: float
    size_mm: tuple[float, float, float]  # bounding-box extents (x, y, z)


def export_stl(model: Project, path: str | Path) -> ExportResult:
    """Build, validate, and write ``model`` to a binary STL at ``path``.

    Raises :class:`ExportError` (with diagnostics) if the mesh is not a watertight,
    winding-consistent manifold. Returns an :class:`ExportResult` with mesh stats.
    """
    path = Path(path)
    try:
        mesh = build_export_mesh(model)
    except GeometryError as exc:
        raise ExportError(f"cannot export STL: {exc}") from exc

    # Re-assert here too: never write a non-manifold STL even if the mesh was
    # produced by some other path.
    if not (mesh.is_watertight and mesh.is_winding_consistent):
        raise ExportError(f"refusing to write non-manifold STL: {mesh_diagnostics(mesh)}")

    path.parent.mkdir(parents=True, exist_ok=True)
    mesh.export(str(path), file_type="stl")  # binary STL

    extents = tuple(float(e) for e in mesh.extents)
    return ExportResult(
        path=path,
        triangle_count=len(mesh.faces),
        volume_mm3=float(mesh.volume),
        size_mm=extents,
    )
