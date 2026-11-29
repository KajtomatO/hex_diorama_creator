"""Geometry Builder: a ``Project`` -> meshes for the fused solid-block design.

The diorama is one contiguous solid: full-hex columns fused at shared walls, with a
shallow flat-bottom channel carved around every hex's top edge (see ARCHITECTURE.md
"Geometry & Mesh Design" and :mod:`hexdio.geometry.hexprism`).

Two outputs, two strategies:

- :func:`build_display_mesh` — per-hex display solids (with a wall-split ring) simply
  **concatenated** (unwelded, fast). Not watertight, but renders correctly: the
  coincident internal walls between fused hexes are hidden inside the solid. Every
  face is tagged with its owning hex for picking; coloring is by face group.
- :func:`build_export_mesh` — the simpler per-hex solids fused with a **boolean union**
  (manifold3d) into a single watertight solid, Z-up, translated to ``min Z == 0``.
  This is the "contiguous shared-wall mode" the architecture earmarked for a boolean
  union. Export is not the interactive hot path, so the union cost is acceptable.

Coloring (view-only), by face group:
  - top cap + inset ("groove") walls -> the hex's ``model.colors`` face color;
  - channel floor + wall spill band  -> ``model.groove_color`` (or the face color when
    ``groove_color_enabled`` is False); the band height is ``groove_color_depth_mm``;
  - lower hex wall + base            -> the hex's ``wall_colors`` (inheriting the face
    color where ``wall_color_set`` is False).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import trimesh
from trimesh.grouping import group_rows

from hexdio.model import (
    DEFAULT_REF,
    INHERIT_REF,
    ChangeEvent,
    ChangeKind,
    ColorSource,
    Project,
)

from .errors import GeometryError
from .hexmath import all_cell_centers, cell_to_hex_id
from .hexprism import (
    DISPLAY_VERTS_PER_HEX,
    HEX_DISPLAY_FACE_SLOT,
    HEX_DISPLAY_FACES,
    HEX_SOLID_FACES,
    cap_z,
    display_hex_vertices,
    groove_floor_z,
    hex_vertices,
)

#: hex_id for faces that belong to no hex (unused in the current display tagging,
#: where every face belongs to a hex; kept for picking "misses" / background).
NO_HEX = -1

_DISPLAY_FACES_PER_HEX = HEX_DISPLAY_FACES.shape[0]


def build_export_mesh(project: Project) -> trimesh.Trimesh:
    """Return the strictly watertight export solid, Z-up and translated to ``min Z == 0``.

    Colors are ignored (STL carries none). Raises :class:`GeometryError` with
    diagnostics if the fused mesh is not watertight / winding-consistent.
    """
    mesh = assemble_mesh(project)
    min_z = mesh.bounds[0][2]
    if min_z != 0.0:
        mesh.apply_translation([0.0, 0.0, -min_z])
    _validate_printable(mesh)
    return mesh


@dataclass(frozen=True)
class ColoredExport:
    """Colored export geometry for the 3MF writer (display mesh; not watertight).

    ``materials``/``names`` are the colors actually emitted, in **export order**:
    every IMPORTED color first (by ``import_index``, so their extruder slots stay stable
    across a re-export), then each USED non-imported color in palette position order.
    Unused builtin colors are not emitted, so extruder numbering stays compact.
    ``face_material[i]`` indexes into ``materials`` for face ``i``. ``vertices`` rests on
    the build plate (``min Z == 0``).

    The display mesh is a soup of per-hex closed solids with coincident internal walls,
    so ``body_count`` is the number of hexes (> 1 for any real diorama); the slicer
    unions them on import. (trimesh's ``is_watertight`` is edge-based and reports True
    for this soup, so it is *not* the right "single clean solid" signal.)
    """

    vertices: np.ndarray  # (V, 3) float, min Z == 0
    faces: np.ndarray  # (F, 3) int64
    materials: list[tuple[int, int, int]]  # export order -> rgb
    names: list[str]  # export order -> name
    material_import_slots: list[int | None]  # per material: source 3MF slot, or None
    face_material: np.ndarray  # (F,) int64 -> index into materials
    body_count: int  # separate solids (> 1 -> slicer unions on import)


def build_colored_export(project: Project) -> ColoredExport:
    """Build the colored export geometry from the display mesh (palette-resolved).

    Materials are the used + imported colors (see :class:`ColoredExport`). The display
    mesh is not watertight by design (the slicer unions/repairs on import).
    """
    mesh, _face_hex_id, _face_rgb = build_display_mesh(project)
    verts = mesh.vertices.copy()
    min_z = float(verts[:, 2].min()) if len(verts) else 0.0
    if min_z != 0.0:
        verts[:, 2] -= min_z

    # Resolve every slot to a concrete palette color id.
    palette = project.palette
    default_id = palette.default_color().id
    face_ids = _resolve_face_ids(project.face_ref, default_id)
    wall_ids = _resolve_wall_ids(project.wall_ref, face_ids, default_id)
    groove_id = default_id if project.groove_ref == DEFAULT_REF else int(project.groove_ref)

    used: set[int] = set(np.unique(face_ids).tolist()) | set(np.unique(wall_ids).tolist())
    if project.groove_color_enabled:
        used.add(groove_id)

    ordered_colors = _export_material_colors(palette, used)
    id_to_index = {c.id: i for i, c in enumerate(ordered_colors)}
    materials = [c.rgb for c in ordered_colors]
    names = [c.name for c in ordered_colors]
    import_slots = [
        c.import_index if c.source is ColorSource.IMPORTED else None for c in ordered_colors
    ]

    n = project.hex_count
    face_mat = _ids_to_indices(face_ids, id_to_index).reshape(-1)
    wall_mat = _ids_to_indices(wall_ids, id_to_index).reshape(-1)
    if project.groove_color_enabled:
        groove_mat = np.full(n, id_to_index[groove_id], dtype=np.int64)
    else:
        groove_mat = face_mat
    slots = np.stack([face_mat, groove_mat, wall_mat], axis=1)  # (N, 3) -> [face, groove, wall]
    face_hex = np.repeat(np.arange(n), _DISPLAY_FACES_PER_HEX)
    face_slot = np.tile(HEX_DISPLAY_FACE_SLOT, n)
    face_material = slots[face_hex, face_slot].astype(np.int64)

    return ColoredExport(
        vertices=verts,
        faces=mesh.faces.copy(),
        materials=materials,
        names=names,
        material_import_slots=import_slots,
        face_material=face_material,
        body_count=int(mesh.body_count),
    )


def _resolve_face_ids(face_ref: np.ndarray, default_id: int) -> np.ndarray:
    return np.where(face_ref == DEFAULT_REF, default_id, face_ref)


def _resolve_wall_ids(wall_ref: np.ndarray, face_ids: np.ndarray, default_id: int) -> np.ndarray:
    ids = np.where(wall_ref == DEFAULT_REF, default_id, wall_ref)
    return np.where(wall_ref == INHERIT_REF, face_ids, ids)


def _export_material_colors(palette, used: set[int]):
    """Imported colors (by import_index) first, then used non-imported (palette order)."""
    imported = [c for c in palette.ordered() if c.source is ColorSource.IMPORTED]
    imported.sort(key=lambda c: c.import_index if c.import_index is not None else 1 << 30)
    non_imported_used = [
        c for c in palette.ordered() if c.source is not ColorSource.IMPORTED and c.id in used
    ]
    return imported + non_imported_used


def _ids_to_indices(id_grid: np.ndarray, id_to_index: dict[int, int]) -> np.ndarray:
    out = np.empty_like(id_grid)
    for cid in np.unique(id_grid):
        out[id_grid == cid] = id_to_index[int(cid)]
    return out


def assemble_mesh(project: Project) -> trimesh.Trimesh:
    """Fuse all per-hex solids into one watertight manifold via boolean union."""
    verts = _hex_solid_verts(project)  # (N, 25, 3)
    solids = [
        trimesh.Trimesh(vertices=verts[k], faces=HEX_SOLID_FACES, process=False)
        for k in range(verts.shape[0])
    ]
    if len(solids) == 1:
        return solids[0]
    return trimesh.boolean.union(solids, engine="manifold")


def build_display_mesh(
    project: Project,
) -> tuple[trimesh.Trimesh, np.ndarray, np.ndarray]:
    """Return ``(mesh, face_hex_id, face_rgb)`` for interactive rendering and picking.

    Per-hex display solids are concatenated unwelded (``process=False``) so face
    order is stable. Every face belongs to a hex, so ``face_hex_id`` is that hex's
    id for all faces. ``face_rgb`` applies the coloring rules (top cap + inset walls =
    face color; channel floor + wall spill band = groove color, or face color when
    the groove color is disabled; lower wall + base = wall color, inheriting the face
    color when unset). It is also attached as ``mesh.visual.face_colors``.
    """
    n, vertices = _display_vertices(project)
    faces = (
        HEX_DISPLAY_FACES[None, :, :] + (np.arange(n) * DISPLAY_VERTS_PER_HEX)[:, None, None]
    ).reshape(-1, 3)
    mesh = trimesh.Trimesh(vertices=vertices, faces=faces, process=False)

    face_hex_id = np.repeat(np.arange(n), _DISPLAY_FACES_PER_HEX)
    face_rgb = _display_face_colors(project, n)
    _attach_face_colors(mesh, face_rgb)
    return mesh, face_hex_id, face_rgb


def update_display_mesh(
    project: Project,
    mesh: trimesh.Trimesh,
    face_hex_id: np.ndarray,
    face_rgb: np.ndarray,
    event: ChangeEvent,
) -> tuple[trimesh.Trimesh, np.ndarray, np.ndarray]:
    """Patch a display mesh in place for ``event``, avoiding a full rebuild where possible.

    - ``LEVELS``: only the changed hexes' top vertices (cap + channel) move in Z.
    - ``COLORS``: recompute ``face_rgb`` (hex caps + groove color); geometry untouched.
    - ``PARAMETERS``: everything rescales -> full :func:`build_display_mesh`.

    The result is identical (vertices/faces/ids) to a full rebuild of the same state.
    """
    if event.kind is ChangeKind.PARAMETERS:
        return build_display_mesh(project)

    if event.kind is ChangeKind.LEVELS:
        params = project.parameters
        grid = project.grid
        spill = project.groove_color_depth_mm
        verts = mesh.vertices
        for col, row in event.cells:
            hex_id = cell_to_hex_id(col, row, grid)
            level = project.level_at(col, row)
            z_top = cap_z(params, level)
            z_groove = groove_floor_z(params, level)
            z_band = max(z_groove - spill, 0.0)
            base = hex_id * DISPLAY_VERTS_PER_HEX
            verts[base : base + 6, 2] = z_top  # T cap rim
            verts[base + 6 : base + 18, 2] = z_groove  # Gi + Gf channel rims
            verts[base + 18 : base + 24, 2] = z_band  # M wall split ring
            verts[base + 30, 2] = z_top  # C cap centre
            # B (base+24..29) stays at z=0
        mesh.vertices = verts
        return mesh, face_hex_id, face_rgb

    if event.kind is ChangeKind.COLORS:
        # Recolor, and refresh the wall split ring (covers groove-color-depth changes).
        n = len(face_hex_id) // _DISPLAY_FACES_PER_HEX
        _refresh_wall_split(project, mesh, n)
        face_rgb = _display_face_colors(project, n)
        _attach_face_colors(mesh, face_rgb)
        return mesh, face_hex_id, face_rgb

    raise ValueError(f"unhandled change kind: {event.kind}")


def mesh_diagnostics(mesh: trimesh.Trimesh) -> str:
    """One-line summary of a mesh's printability (for error messages / debugging)."""
    open_edges = len(group_rows(mesh.edges_sorted, require_count=1))
    return (
        f"watertight={mesh.is_watertight}, "
        f"winding_consistent={mesh.is_winding_consistent}, "
        f"open_edges={open_edges}, bodies={mesh.body_count}, "
        f"euler_number={mesh.euler_number}"
    )


# --- internals -----------------------------------------------------------


def _hex_solid_verts(project: Project) -> np.ndarray:
    """Export per-hex vertex blocks ``(N, 25, 3)`` in hex_id order (``col*rows + row``)."""
    params = project.parameters
    centers = all_cell_centers(params, project.grid)
    levels = project.levels.ravel().astype(float)
    z_top = params.plate_min_thickness_mm + levels * params.hex_height_mm
    z_groove = z_top - params.groove_depth_mm
    return hex_vertices(centers, z_top, z_groove, params)


def _display_vertices(project: Project) -> tuple[int, np.ndarray]:
    """``(n_hexes, flat_vertices (n*31, 3))`` for the display solid (with wall split)."""
    params = project.parameters
    centers = all_cell_centers(params, project.grid)
    levels = project.levels.ravel().astype(float)
    z_top = params.plate_min_thickness_mm + levels * params.hex_height_mm
    z_groove = z_top - params.groove_depth_mm
    z_band = np.maximum(z_groove - project.groove_color_depth_mm, 0.0)
    verts = display_hex_vertices(centers, z_top, z_groove, z_band, params)
    n = verts.shape[0]
    return n, verts.reshape(n * DISPLAY_VERTS_PER_HEX, 3)


def _refresh_wall_split(project: Project, mesh: trimesh.Trimesh, n: int) -> None:
    """Reposition every hex's wall split ring ``M`` (z_band) in place."""
    params = project.parameters
    levels = project.levels.ravel().astype(float)
    z_groove = (
        params.plate_min_thickness_mm + levels * params.hex_height_mm - params.groove_depth_mm
    )
    z_band = np.maximum(z_groove - project.groove_color_depth_mm, 0.0)
    m_idx = (np.arange(n)[:, None] * DISPLAY_VERTS_PER_HEX + np.arange(18, 24)[None, :]).ravel()
    verts = mesh.vertices
    verts[m_idx, 2] = np.repeat(z_band, 6)
    mesh.vertices = verts


def _display_face_colors(project: Project, n: int) -> np.ndarray:
    """``uint8 (faces, 3)`` per the coloring rules, resolving palette references."""
    colors_flat = project.face_rgb_grid().reshape(-1, 3)  # resolved face color
    wall_eff = project.wall_rgb_grid().reshape(-1, 3)  # INHERIT already folded to face
    groove = project.groove_rgb_grid().reshape(-1, 3)  # global, or face when disabled
    # per-hex slots: [SLOT_FACE, SLOT_GROOVE, SLOT_WALL]
    slots = np.stack([colors_flat, groove, wall_eff], axis=1)  # (N, 3, 3)
    face_hex = np.repeat(np.arange(n), _DISPLAY_FACES_PER_HEX)
    face_slot = np.tile(HEX_DISPLAY_FACE_SLOT, n)
    return slots[face_hex, face_slot].astype(np.uint8)


def _attach_face_colors(mesh: trimesh.Trimesh, face_rgb: np.ndarray) -> None:
    rgba = np.empty((len(face_rgb), 4), dtype=np.uint8)
    rgba[:, :3] = face_rgb
    rgba[:, 3] = 255
    mesh.visual.face_colors = rgba


def _validate_printable(mesh: trimesh.Trimesh) -> None:
    if not (mesh.is_watertight and mesh.is_winding_consistent):
        raise GeometryError(f"mesh is not printable: {mesh_diagnostics(mesh)}")
