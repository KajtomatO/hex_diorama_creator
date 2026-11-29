"""Prototype of the NEW geometry: one solid block with shallow top grooves.

This is a throwaway exploration script (not wired into the app) so you can eyeball
the redesigned geometry before I rewrite the real Geometry Builder (Phase 2).

What it builds, per hex:
    a FULL-hex column from z=0 up to its groove-floor height (gh = z_top - depth),
    with the hex's INSET top raised back up to z_top, so the only recess is a
    shallow flat-bottom channel of `width` x `depth` around every hex top edge.
Adjacent hexes share full walls, so the hexes are fused into one contiguous block;
raised hexes create vertical cliffs (no deep separating grooves).

It writes two STLs into exports/:
  * <name>_display.stl  - per-hex solids simply concatenated (fast; NOT watertight,
                          but looks correct - internal shared walls are hidden).
  * <name>_solid.stl    - the same hexes fused with a boolean union (manifold3d),
                          a single watertight solid suitable for printing.
                          (Skipped automatically for very large grids unless --force-union.)

Usage (from repo root):
    uv run python scripts/prototype_solid_block.py
    uv run python scripts/prototype_solid_block.py --cols 12 --rows 12 --width 1.0 --depth 0.6
    uv run python scripts/prototype_solid_block.py --flat   # all level 0 (groove-visibility test)
    uv run python scripts/prototype_solid_block.py --cols 50 --rows 50 --force-union
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path

import numpy as np
import trimesh

from hexdio.geometry.hexmath import all_cell_centers, hex_corner_offsets, hex_metrics
from hexdio.model import GridSize, Parameters, Project


def hex_solid(
    center: tuple[float, float],
    z_top: float,
    *,
    depth: float,
    width: float,
    metrics,
) -> trimesh.Trimesh:
    """One closed full-hex column with a shallow inset groove ring carved on top."""
    gh = z_top - depth  # groove-floor height (flat channel bottom)
    full = hex_corner_offsets(metrics.R)
    scale = (metrics.a - width / 2.0) / metrics.a
    inset = full * scale
    cx, cy = center

    def rim(off: np.ndarray, z: float) -> np.ndarray:
        return np.column_stack((off[:, 0] + cx, off[:, 1] + cy, np.full(6, z)))

    top = rim(inset, z_top)  # 0..5   flat top face
    gi = rim(inset, gh)  # 6..11  inner groove edge
    gf = rim(full, gh)  # 12..17 outer groove edge (channel floor at full edge)
    base = rim(full, 0.0)  # 18..23 base @ z=0
    center_v = np.array([[cx, cy, z_top]])  # 24

    verts = np.vstack((top, gi, gf, base, center_v))
    faces: list[list[int]] = []
    for i in range(6):
        j = (i + 1) % 6
        faces.append([24, i, j])  # top cap fan (+Z)
        faces.append([i, 6 + i, 6 + j])  # inset wall (top -> groove inner)
        faces.append([i, 6 + j, j])
        faces.append([6 + i, 12 + i, 12 + j])  # groove ring floor (inner -> outer)
        faces.append([6 + i, 12 + j, 6 + j])
        faces.append([12 + i, 18 + i, 18 + j])  # full-hex wall (groove outer -> base)
        faces.append([12 + i, 18 + j, 12 + j])
    for k in range(1, 5):
        faces.append([18, 18 + k + 1, 18 + k])  # base fan (-Z)

    return trimesh.Trimesh(vertices=verts, faces=np.asarray(faces), process=True)


def sample_project(cols: int, rows: int, flat: bool) -> Project:
    p = Project(GridSize(cols, rows), name="Prototype")
    if not flat:
        # a little terrain so cliffs/grooves are both visible
        p.set_level([(c, c) for c in range(min(cols, rows))], 4)
        plateau = [
            (c, r) for c in range(cols // 3, 2 * cols // 3) for r in range(rows // 3, 2 * rows // 3)
        ]
        p.set_level(plateau, 2)
        p.set_level([(0, rows - 1), (cols - 1, 0)], 6)
    return p


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--cols", type=int, default=10)
    ap.add_argument("--rows", type=int, default=10)
    ap.add_argument("--width", type=float, default=0.5, help="groove channel width (mm)")
    ap.add_argument("--depth", type=float, default=0.4, help="groove channel depth (mm)")
    ap.add_argument("--flat", action="store_true", help="all hexes level 0")
    ap.add_argument("--name", default="solid_block")
    ap.add_argument(
        "--force-union",
        action="store_true",
        help="run the boolean union even for large grids (may be slow)",
    )
    args = ap.parse_args()

    params = Parameters()
    metrics = hex_metrics(params)
    project = sample_project(args.cols, args.rows, args.flat)
    centers = all_cell_centers(params, project.grid)
    levels = project.levels.ravel()
    n = len(centers)

    print(
        f"Building {args.cols}x{args.rows} = {n} hexes (width={args.width}mm depth={args.depth}mm)"
    )
    t = time.perf_counter()
    solids = [
        hex_solid(
            tuple(centers[k]),
            params.plate_min_thickness_mm + float(levels[k]) * params.hex_height_mm,
            depth=args.depth,
            width=args.width,
            metrics=metrics,
        )
        for k in range(n)
    ]
    print(f"  built {n} per-hex solids in {time.perf_counter() - t:.2f}s")

    out_dir = Path("exports")
    out_dir.mkdir(exist_ok=True)

    display = trimesh.util.concatenate(solids)
    display_path = out_dir / f"{args.name}_display.stl"
    display.export(str(display_path))
    print(f"  wrote {display_path}  ({len(display.faces)} tris, NOT watertight - view only)")

    if n <= 900 or args.force_union:
        t = time.perf_counter()
        solid = trimesh.boolean.union(solids, engine="manifold")
        dt = time.perf_counter() - t
        min_z = solid.bounds[0][2]
        if min_z != 0.0:
            solid.apply_translation([0.0, 0.0, -min_z])
        solid_path = out_dir / f"{args.name}_solid.stl"
        solid.export(str(solid_path))
        print(
            f"  wrote {solid_path}  ({len(solid.faces)} tris) "
            f"watertight={solid.is_watertight} winding={solid.is_winding_consistent} "
            f"bodies={solid.body_count}  union_time={dt:.2f}s"
        )
    else:
        print(f"  skipped boolean union ({n} hexes > 900); pass --force-union to run it anyway.")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
