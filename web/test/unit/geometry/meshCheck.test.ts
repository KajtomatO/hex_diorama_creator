// The printability check (§10, PLAN.md D37): edge pairs, winding, bodies, Euler number, volume; and the diagnostics
// line ported from the Python app's mesh_diagnostics (tests/geometry/test_export_mesh.py's broken-mesh cases).
import { describe, expect, it } from 'vitest';
import { checkMesh, isPrintable, meshDiagnostics, signedVolume, singleHexSolid, weldByPosition } from '../../../src/core/geometry';
import { DEFAULT_PARAMETERS } from '../../../src/core/model';

/** Unit cube, outward winding, 8 vertices / 12 triangles. */
function cube(offset = 0): { positions: number[]; triangles: number[] } {
  const positions = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1].map((v, i) => (i % 3 === 0 ? v + offset : v));
  const triangles = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
  return { positions, triangles };
}

/** Repeats every triangle's corners as its own vertices: what an STL holds. */
function soup(positions: number[], triangles: number[]): { positions: number[]; triangles: number[] } {
  const out: number[] = [];
  for (const v of triangles) out.push(positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]);
  return { positions: out, triangles: triangles.map((_, i) => i) };
}

describe('checkMesh', () => {
  it('a closed cube: watertight, consistent, 1 body, Euler 2, volume 1', () => {
    const { positions, triangles } = cube();
    const r = checkMesh(positions, triangles);
    expect(r).toMatchObject({ vertexCount: 8, triangleCount: 12, edgeCount: 18, watertight: true, windingConsistent: true, openEdges: 0, bodies: 1, eulerNumber: 2 });
    expect(r.volume).toBeCloseTo(1, 12);
    expect(r.bounds).toEqual({ min: [0, 0, 0], max: [1, 1, 1] });
    expect(isPrintable(r)).toBe(true);
  });

  it('welds a triangle soup by exact position, so an STL read back checks the same', () => {
    const c = cube();
    const s = soup(c.positions, c.triangles);
    const r = checkMesh(s.positions, s.triangles);
    expect(r.vertexCount).toBe(8);
    expect(isPrintable(r)).toBe(true);
    expect(weldByPosition(s.positions).count).toBe(8);
  });

  it('a punched hole is open: not watertight, open edges counted (the Python broken-mesh case)', () => {
    const { positions, triangles } = cube();
    const r = checkMesh(positions, triangles.slice(3));
    expect(r.watertight).toBe(false);
    expect(r.openEdges).toBe(3);
    expect(r.eulerNumber).toBe(8 - 18 + 11);
    expect(isPrintable(r)).toBe(false);
    expect(meshDiagnostics(r)).toBe('watertight=false, winding_consistent=true, open_edges=3, bodies=1, euler_number=1');
  });

  it('one flipped triangle breaks the winding but not the edge pairing', () => {
    const { positions, triangles } = cube();
    const t = triangles.slice();
    [t[1], t[2]] = [t[2], t[1]];
    const r = checkMesh(positions, t);
    expect(r.watertight).toBe(true);
    expect(r.windingConsistent).toBe(false);
    expect(isPrintable(r)).toBe(false);
  });

  it('an edge used by more than two triangles is neither watertight nor consistent', () => {
    const { positions, triangles } = cube();
    const r = checkMesh(positions, [...triangles, 0, 1, 2]);
    expect(r.overusedEdges).toBeGreaterThan(0);
    expect(r.watertight).toBe(false);
    expect(r.windingConsistent).toBe(false);
  });

  it('counts separate bodies', () => {
    const a = cube();
    const b = cube(5);
    const r = checkMesh([...a.positions, ...b.positions], [...a.triangles, ...b.triangles.map((v) => v + 8)]);
    expect(r.bodies).toBe(2);
    expect(r.eulerNumber).toBe(4);
    expect(r.volume).toBeCloseTo(2, 12);
    expect(isPrintable(r)).toBe(true);
  });

  it('an empty mesh is not printable', () => {
    const r = checkMesh([], []);
    expect(isPrintable(r)).toBe(false);
    expect(r.bodies).toBe(0);
  });

  it('signed volume of an inside-out cube is negative', () => {
    const { positions, triangles } = cube();
    const flipped = triangles.slice();
    for (let i = 0; i < flipped.length; i += 3) [flipped[i + 1], flipped[i + 2]] = [flipped[i + 2], flipped[i + 1]];
    expect(signedVolume(positions, flipped)).toBeCloseTo(-1, 12);
  });

  it('a single export hex: watertight, volume = full prism minus the groove step', () => {
    const p = DEFAULT_PARAMETERS;
    const { vertices, triangles } = singleHexSolid([0, 0], p, 0);
    const r = checkMesh(vertices, triangles);
    expect(isPrintable(r)).toBe(true);
    const area = (r2: number) => ((3 * Math.sqrt(3)) / 2) * r2 * r2;
    const R = p.hex_width_mm / Math.sqrt(3);
    const Ri = (R * (p.hex_width_mm / 2 - p.groove_width_mm / 2)) / (p.hex_width_mm / 2);
    const expected = area(R) * (p.plate_min_thickness_mm - p.groove_depth_mm) + area(Ri) * p.groove_depth_mm;
    expect(r.volume).toBeCloseTo(expected, 9);
  });
});
