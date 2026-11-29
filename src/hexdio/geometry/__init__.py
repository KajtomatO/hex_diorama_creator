"""Geometry Builder — converts the domain model into a manifold mesh (no Qt/VTK imports)."""

from .builder import (
    NO_HEX,
    ColoredExport,
    assemble_mesh,
    build_colored_export,
    build_display_mesh,
    build_export_mesh,
    mesh_diagnostics,
    update_display_mesh,
)
from .errors import GeometryError
from .hexmath import (
    HexMetrics,
    all_cell_centers,
    cell_center,
    cell_to_hex_id,
    hex_corner_offsets,
    hex_id_to_cell,
    hex_metrics,
)
from .hexprism import (
    CAP_FACE_COUNT,
    HEX_SOLID_FACES,
    VERTS_PER_HEX,
    cap_z,
    groove_floor_z,
    hex_vertices,
    inset_radius,
    single_hex_solid,
)

__all__ = [
    "CAP_FACE_COUNT",
    "HEX_SOLID_FACES",
    "NO_HEX",
    "VERTS_PER_HEX",
    "ColoredExport",
    "GeometryError",
    "HexMetrics",
    "all_cell_centers",
    "assemble_mesh",
    "build_colored_export",
    "build_display_mesh",
    "build_export_mesh",
    "cap_z",
    "cell_center",
    "cell_to_hex_id",
    "groove_floor_z",
    "hex_corner_offsets",
    "hex_id_to_cell",
    "hex_metrics",
    "hex_vertices",
    "inset_radius",
    "mesh_diagnostics",
    "single_hex_solid",
    "update_display_mesh",
]
