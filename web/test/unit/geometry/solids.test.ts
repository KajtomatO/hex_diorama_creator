// Port of tests/geometry/test_hexprism.py plus the §5.4 / §5.5 index tables checked against the Python app's.
import { describe, expect, it } from 'vitest';
import {
  CAP_TRIANGLE_COUNT,
  DISPLAY_TRIANGLES,
  DISPLAY_TRIANGLE_SLOT,
  DISPLAY_TRIS_PER_HEX,
  DISPLAY_VERTS_PER_HEX,
  EXPANDED_VERTS_PER_HEX,
  EXPORT_TRIANGLES,
  EXPORT_TRIS_PER_HEX,
  EXPORT_VERTS_PER_HEX,
  SLOT_FACE,
  SLOT_GROOVE,
  SLOT_WALL,
  buildExportSolids,
  capZ,
  checkMesh,
  grooveFloorZ,
  hexMetrics,
  insetRadius,
  singleHexSolid,
} from '../../../src/core/geometry';
import { DEFAULT_PARAMETERS } from '../../../src/core/model';
import { golden, goldenCase, projectOf } from '../../fixtures/geometry/helpers';

const CENTER = [1.0, -2.0] as const;
const P = DEFAULT_PARAMETERS;

function normal(v: Float64Array, t: Uint32Array, i: number): [number, number, number] {
  const [a, b, c] = [3 * t[3 * i], 3 * t[3 * i + 1], 3 * t[3 * i + 2]];
  const u = [v[b] - v[a], v[b + 1] - v[a + 1], v[b + 2] - v[a + 2]];
  const w = [v[c] - v[a], v[c + 1] - v[a + 1], v[c + 2] - v[a + 2]];
  return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
}

describe('index tables', () => {
  it('have the §5.4 / §5.5 sizes', () => {
    expect(EXPORT_TRIANGLES.length).toBe(3 * EXPORT_TRIS_PER_HEX);
    expect(EXPORT_TRIS_PER_HEX).toBe(46);
    expect(EXPORT_VERTS_PER_HEX).toBe(25);
    expect(DISPLAY_TRIANGLES.length).toBe(3 * DISPLAY_TRIS_PER_HEX);
    expect(DISPLAY_TRIS_PER_HEX).toBe(58);
    expect(DISPLAY_VERTS_PER_HEX).toBe(31);
    expect(EXPANDED_VERTS_PER_HEX).toBe(174);
    expect(DISPLAY_TRIANGLE_SLOT.length).toBe(58);
  });

  it('are the Python app’s, index for index', () => {
    expect([...EXPORT_TRIANGLES]).toEqual(golden.export_faces);
    expect([...DISPLAY_TRIANGLES]).toEqual(golden.display_faces);
    expect([...DISPLAY_TRIANGLE_SLOT]).toEqual(golden.display_slots);
  });

  it('display slots group as §5.5: 18 face, 24 groove, 16 wall', () => {
    const count = (s: number) => DISPLAY_TRIANGLE_SLOT.filter((x) => x === s).length;
    expect([count(SLOT_FACE), count(SLOT_GROOVE), count(SLOT_WALL)]).toEqual([18, 24, 16]);
    expect(DISPLAY_TRIANGLE_SLOT.slice(0, 18).every((s) => s === SLOT_FACE)).toBe(true);
    expect(DISPLAY_TRIANGLE_SLOT.slice(18, 42).every((s) => s === SLOT_GROOVE)).toBe(true);
    expect(DISPLAY_TRIANGLE_SLOT.slice(42).every((s) => s === SLOT_WALL)).toBe(true);
  });

  it('are frozen', () => {
    expect(Object.isFrozen(EXPORT_TRIANGLES)).toBe(true);
    expect(Object.isFrozen(DISPLAY_TRIANGLES)).toBe(true);
    expect(Object.isFrozen(DISPLAY_TRIANGLE_SLOT)).toBe(true);
  });
});

describe('single export hex (test_hexprism.py)', () => {
  it('is a closed watertight solid', () => {
    const { vertices, triangles } = singleHexSolid(CENTER, P, 2);
    expect(vertices.length).toBe(25 * 3);
    expect(triangles.length).toBe(46 * 3);
    const r = checkMesh(vertices, triangles);
    expect(r.watertight).toBe(true);
    expect(r.windingConsistent).toBe(true);
    expect(r.bodies).toBe(1);
    expect(r.eulerNumber).toBe(2);
    expect(r.volume).toBeGreaterThan(0);
  });

  it('cap Z and groove floor levels', () => {
    expect(capZ(P, 0)).toBeCloseTo(2.0, 12);
    expect(capZ(P, 3)).toBeCloseTo(2.0 + 3 * 5.5, 12);
    expect(grooveFloorZ(P, 0)).toBeCloseTo(1.6, 12);
    expect(grooveFloorZ(P, 2)).toBeCloseTo(capZ(P, 2) - 0.4, 12);
  });

  it('vertex Z layout: T, Gi, Gf, B, C', () => {
    const { vertices: v } = singleHexSolid(CENTER, P, 2);
    const z = (i: number) => v[3 * i + 2];
    for (let i = 0; i < 6; i++) {
      expect(z(i)).toBeCloseTo(capZ(P, 2), 12);
      expect(z(6 + i)).toBeCloseTo(grooveFloorZ(P, 2), 12);
      expect(z(12 + i)).toBeCloseTo(grooveFloorZ(P, 2), 12);
      expect(z(18 + i)).toBe(0);
    }
    expect(z(24)).toBeCloseTo(capZ(P, 2), 12);
    expect([v[72], v[73]]).toEqual([...CENTER]);
  });

  it('spans z = 0 to its top', () => {
    const { vertices: v } = singleHexSolid(CENTER, P, 3);
    const zs = [...v].filter((_, i) => i % 3 === 2);
    expect(Math.min(...zs)).toBe(0);
    expect(Math.max(...zs)).toBeCloseTo(capZ(P, 3), 12);
  });

  it('the cap is inset by exactly gw/2', () => {
    const m = hexMetrics(P);
    const r = insetRadius(P);
    expect(r).toBeLessThan(m.R);
    expect(m.a - (r * Math.sqrt(3)) / 2).toBeCloseTo(P.groove_width_mm / 2, 12);
  });

  it('cap triangles come first and point up; base fan points down; all walls outward', () => {
    const { vertices, triangles } = singleHexSolid(CENTER, P, 1);
    for (let i = 0; i < CAP_TRIANGLE_COUNT; i++) expect(normal(vertices, triangles, i)[2]).toBeGreaterThan(0);
    for (let i = 42; i < 46; i++) expect(normal(vertices, triangles, i)[2]).toBeLessThan(0);
    // Outer wall triangles (30..41) face away from the centre.
    for (let i = 30; i < 42; i++) {
      const n = normal(vertices, triangles, i);
      const a = 3 * triangles[3 * i];
      expect(n[0] * (vertices[a] - CENTER[0]) + n[1] * (vertices[a + 1] - CENTER[1])).toBeGreaterThan(0);
    }
  });
});

describe('export solids vs the Python app', () => {
  for (const name of ['mixed', 'params']) {
    it(`${name}: every vertex equal to 1e-9`, () => {
      const c = goldenCase(name);
      const solids = buildExportSolids(projectOf(c));
      expect(solids.count).toBe(c.cols * c.rows);
      const ref = c.export_vertices!;
      expect(solids.vertices.length).toBe(ref.length);
      let worst = 0;
      for (let i = 0; i < ref.length; i++) worst = Math.max(worst, Math.abs(solids.vertices[i] - ref[i]));
      expect(worst).toBeLessThan(1e-9);
    });
  }
});
