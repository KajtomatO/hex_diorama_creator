"""Convert the Geometry Builder's display mesh into a ``pyvista.PolyData``.

This module is deliberately **render-free**: it only builds VTK *data* (points,
faces, per-cell ``hex_id`` and ``RGB`` arrays), which works headlessly without an
OpenGL context. The actual rendering lives in
:mod:`hexdio.ui.viewport.viewport_widget`, which needs a GPU/context and so is only
exercised in the running app. Keeping the data path separate makes it unit-testable.

Cell ↔ hex mapping: every triangle (VTK "cell") belongs to exactly one hex, tagged
by the builder's ``face_hex_id``. A VTK pick returns a cell id; :func:`cell_to_coord`
maps it back to ``(col, row)`` via :func:`~hexdio.geometry.hex_id_to_cell`.
"""

from __future__ import annotations

import numpy as np
import pyvista as pv

from ...geometry import (
    NO_HEX,
    build_display_mesh,
    cell_to_hex_id,
    hex_id_to_cell,
    update_display_mesh,
)
from ...geometry.hexprism import DISPLAY_VERTS_PER_HEX
from ...model.events import ChangeEvent
from ...model.grid import GridSize
from ...model.project import Project

__all__ = ["DisplayMesh", "polydata_from_display"]


def _trimesh_faces_to_vtk(faces: np.ndarray) -> np.ndarray:
    """``(F, 3)`` triangle indices -> VTK ``[3, i, j, k, 3, ...]`` connectivity."""
    f = np.asarray(faces, dtype=np.int64)
    vtk = np.empty((len(f), 4), dtype=np.int64)
    vtk[:, 0] = 3
    vtk[:, 1:] = f
    return vtk.ravel()


def polydata_from_display(
    vertices: np.ndarray, faces: np.ndarray, face_hex_id: np.ndarray, face_rgb: np.ndarray
) -> pv.PolyData:
    """Build a ``PolyData`` with ``hex_id`` and ``RGB`` cell arrays attached."""
    pd = pv.PolyData(np.asarray(vertices, dtype=float), _trimesh_faces_to_vtk(faces))
    pd.cell_data["hex_id"] = np.asarray(face_hex_id, dtype=np.int64)
    pd.cell_data["RGB"] = np.ascontiguousarray(face_rgb, dtype=np.uint8)
    return pd


class DisplayMesh:
    """The current display ``PolyData`` plus the trimesh state needed for fast updates.

    Holds the builder's ``(trimesh, face_hex_id, face_rgb)`` so model changes can be
    applied with :func:`~hexdio.geometry.update_display_mesh` (incremental where
    possible) and re-pushed into the VTK arrays without a full rebuild.
    """

    def __init__(self, project: Project) -> None:
        self._grid: GridSize = project.grid
        mesh, face_hex_id, face_rgb = build_display_mesh(project)
        self._mesh = mesh
        self._face_hex_id = face_hex_id
        self._face_rgb = face_rgb
        self.polydata = polydata_from_display(mesh.vertices, mesh.faces, face_hex_id, face_rgb)

    @property
    def n_cells(self) -> int:
        return int(self.polydata.n_cells)

    def cell_to_coord(self, cell_id: int) -> tuple[int, int]:
        """Map a picked VTK cell id to its ``(col, row)``."""
        hex_id = int(self._face_hex_id[cell_id])
        return hex_id_to_cell(hex_id, self._grid)

    def resolve_pick(self, cell_id: int | None) -> tuple[int, int] | None:
        """Resolve a VTK pick result to ``(col, row)``, or ``None`` for a miss.

        VTK returns ``-1`` (or ``None``) when nothing was hit; faces tagged with the
        sentinel ``NO_HEX`` also resolve to a miss.
        """
        if cell_id is None or cell_id < 0:
            return None
        hex_id = int(self._face_hex_id[cell_id])
        if hex_id == NO_HEX:
            return None
        return hex_id_to_cell(hex_id, self._grid)

    def cell_ids_for(self, col: int, row: int):
        """The VTK cell ids belonging to hex ``(col, row)`` (for highlight overlays)."""
        hex_id = cell_to_hex_id(col, row, self._grid)
        return np.flatnonzero(self._face_hex_id == hex_id)

    def cell_ids_for_many(self, cells):
        """VTK cell ids for several hexes (for the selection overlay)."""
        if not cells:
            return np.empty(0, dtype=np.intp)
        wanted = {cell_to_hex_id(c, r, self._grid) for c, r in cells}
        mask = np.isin(self._face_hex_id, list(wanted))
        return np.flatnonzero(mask)

    def hex_centers(self) -> tuple[list[tuple[int, int]], np.ndarray]:
        """``(cells, centers)`` — each hex's ``(col,row)`` and its 3D centroid, in hex_id order.

        Used by box-select: the widget projects ``centers`` to screen and tests which
        fall inside the rubber-band rectangle.
        """
        verts = np.asarray(self._mesh.vertices)
        n = verts.shape[0] // DISPLAY_VERTS_PER_HEX
        centers = verts.reshape(n, DISPLAY_VERTS_PER_HEX, 3).mean(axis=1)
        cells = [hex_id_to_cell(i, self._grid) for i in range(n)]
        return cells, centers

    def apply(self, project: Project, event: ChangeEvent) -> None:
        """Apply a model change: patch the trimesh (incrementally) and refresh VTK arrays.

        ``points`` are updated when geometry moved (LEVELS / PARAMETERS) and the
        ``RGB`` cell array is refreshed when colors changed. A PARAMETERS change
        rebuilds the whole mesh; its point count is unchanged, so the same VTK
        topology is reused.
        """
        self._mesh, self._face_hex_id, self._face_rgb = update_display_mesh(
            project, self._mesh, self._face_hex_id, self._face_rgb, event
        )
        # Vertices may have moved (LEVELS/PARAMETERS); points share length/topology.
        self.polydata.points = np.asarray(self._mesh.vertices, dtype=float)
        self.polydata.cell_data["RGB"] = np.ascontiguousarray(self._face_rgb, dtype=np.uint8)
