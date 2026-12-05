import { readFileSync } from 'node:fs';
import Module, { type ManifoldToplevel } from 'manifold-3d';
import { type Cell, Project, makeParameters } from '../../../src/core/model';

/** manifold-3d in Node: the emscripten glue finds manifold.wasm next to itself in node_modules. */
let booted: Promise<ManifoldToplevel> | null = null;
export function loadManifold(): Promise<ManifoldToplevel> {
  booted ??= Module().then((api) => {
    api.setup();
    return api;
  });
  return booted;
}

/** A flat project, all levels 0 (Python `Project(GridSize(cols, rows))`). */
export function flat(cols: number, rows: number): Project {
  return Project.create({ cols, rows });
}

/** The Python tests' mixed 5×5 (tests/geometry/test_export_mesh.py, tests/io/test_stl.py). */
export function mixed5x5(): Project {
  const p = Project.create({ cols: 5, rows: 5 });
  p.setLevel([[0, 0], [2, 2], [4, 1]], 3);
  p.setLevel([[1, 1]], 1);
  return p;
}

/** tests/geometry/test_assembly.py's mixed 5×5, which also raises (3, 4). */
export function mixed5x5Assembly(): Project {
  const p = mixed5x5();
  p.setLevel([[3, 4]], 3);
  return p;
}

/** Seeded linear congruential generator, so random cases repeat run to run. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A cols × rows project with random levels 0..maxLevel. */
export function randomLevels(cols: number, rows: number, maxLevel: number, seed: number): Project {
  const p = Project.create({ cols, rows });
  const r = rng(seed);
  for (let c = 0; c < cols; c++) for (let row = 0; row < rows; row++) p.setLevel([[c, row] as Cell], Math.floor(r() * (maxLevel + 1)));
  return p;
}

// --- golden fixture made by gen_geometry_fixture.py -----------------------------------------------------------------

export interface GoldenExport {
  volume: number;
  triangles: number;
  vertices: number;
  watertight: boolean;
  winding_consistent: boolean;
  bodies: number;
  euler_number: number;
  open_edges: number;
  bounds: [[number, number, number], [number, number, number]];
  union_volume: number;
}

export interface GoldenCase {
  name: string;
  cols: number;
  rows: number;
  params: Record<string, number>;
  levels: number[];
  export: GoldenExport;
  groove_color_depth_mm?: number;
  groove_color_enabled?: boolean;
  palette?: { id: number; rgb: [number, number, number]; name: string }[];
  face_ref?: number[];
  wall_ref?: number[];
  groove_ref?: number;
  display_vertices?: number[];
  display_face_rgb?: number[];
  export_vertices?: number[];
}

export interface GoldenFixture {
  display_faces: number[];
  display_slots: number[];
  export_faces: number[];
  cases: GoldenCase[];
}

export const golden = JSON.parse(readFileSync(new URL('./geometry.json', import.meta.url), 'utf8')) as GoldenFixture;

/** Rebuilds the Python project of a golden case through the TS model. */
export function projectOf(c: GoldenCase): Project {
  const p = Project.create({ name: c.name, cols: c.cols, rows: c.rows, params: makeParameters(c.params) });
  c.levels.forEach((lv, id) => p.setLevel([[Math.floor(id / c.rows), id % c.rows]], lv));
  if (c.palette) {
    // The Python palette is the starting one plus added colors, so adding the extra entries reproduces the ids.
    for (const color of c.palette.slice(p.palette.size)) {
      const added = p.addColor(color.rgb, color.name);
      if (added.id !== color.id) throw new Error(`palette id mismatch: ${added.id} vs ${color.id}`);
    }
  }
  const cell = (id: number): Cell => [Math.floor(id / c.rows), id % c.rows];
  c.face_ref?.forEach((ref, id) => p.setFaceRef([cell(id)], ref));
  c.wall_ref?.forEach((ref, id) => p.setWallRef([cell(id)], ref));
  if (c.groove_ref !== undefined) p.setGrooveRef(c.groove_ref);
  if (c.groove_color_depth_mm !== undefined) p.setGrooveColorDepth(c.groove_color_depth_mm);
  if (c.groove_color_enabled !== undefined) p.setGrooveColorEnabled(c.groove_color_enabled);
  return p;
}

export function goldenCase(name: string): GoldenCase {
  const c = golden.cases.find((x) => x.name === name);
  if (!c) throw new Error(`no golden case ${name}`);
  return c;
}
