// Port of tests/geometry/test_assembly.py and test_export_mesh.py, cross-checked against the Python export mesh,
// plus the 50×50 random-terrain union (§5.6).
import type { ManifoldToplevel } from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  EXPORT_TRIANGLES,
  buildExportSolids,
  checkMesh,
  dropToPlate,
  exportSolid,
  isPrintable,
  unionExport,
} from '../../../src/core/geometry';
import type { Project } from '../../../src/core/model';
import { flat, golden, loadManifold, mixed5x5, mixed5x5Assembly, projectOf, randomLevels } from '../../fixtures/geometry/helpers';

let wasm: ManifoldToplevel;
beforeAll(async () => {
  wasm = await loadManifold();
});

const exportOf = (p: Project) => {
  const mesh = unionExport(wasm, p);
  return { mesh, report: checkMesh(mesh.positions, mesh.triangles) };
};

describe('per-hex export solids', () => {
  it('hex k owns vertices [25k, 25k+25), each a closed solid on its own', () => {
    const solids = buildExportSolids(mixed5x5());
    expect(solids.count).toBe(25);
    expect(solids.vertices.length).toBe(25 * 25 * 3);
    for (const k of [0, 6, 24]) {
      const s = exportSolid(solids, k);
      expect([...s.triangles]).toEqual([...EXPORT_TRIANGLES]);
      expect(isPrintable(checkMesh(s.vertices, s.triangles))).toBe(true);
    }
    expect(() => exportSolid(solids, 25)).toThrow(RangeError);
  });
});

describe('fused export mesh (test_assembly.py)', () => {
  const cases: [string, () => Project][] = [
    ['1x1', () => flat(1, 1)],
    ['2x2', () => flat(2, 2)],
    ['5x5-flat', () => flat(5, 5)],
    ['5x5-mixed', mixed5x5Assembly],
  ];
  for (const [name, make] of cases) {
    it(`${name} is a watertight single solid`, () => {
      const { mesh, report } = exportOf(make());
      expect(mesh.status).toBe('NoError');
      expect(report.watertight).toBe(true);
      expect(report.windingConsistent).toBe(true);
      expect(report.bodies).toBe(1);
      expect(report.eulerNumber).toBe(2);
      expect(report.volume).toBeGreaterThan(0);
    });
  }

  it('the base sits at z = 0', () => {
    const { report } = exportOf(flat(5, 5));
    expect(report.bounds.min[2]).toBe(0);
  });

  it('raised hexes increase volume and height', () => {
    const a = exportOf(flat(5, 5)).report;
    const b = exportOf(mixed5x5Assembly()).report;
    expect(b.volume).toBeGreaterThan(a.volume);
    expect(b.bounds.max[2]).toBeGreaterThan(a.bounds.max[2]);
  });

  it('a single hex skips the union and keeps its exact double-precision vertices', () => {
    const p = flat(1, 1);
    const { mesh } = exportOf(p);
    expect(mesh.triangles.length).toBe(46 * 3);
    expect(mesh.positions).toEqual(buildExportSolids(p).vertices);
  });
});

describe('export mesh (test_export_mesh.py)', () => {
  for (const [name, make] of [['flat', () => flat(5, 5)], ['mixed', mixed5x5]] as const) {
    it(`${name} is printable and grounded`, () => {
      const { report } = exportOf(make());
      expect(isPrintable(report)).toBe(true);
      expect(report.bounds.min[2]).toBe(0);
    });
  }

  it('a flat plate tops out at the plate thickness', () => {
    expect(exportOf(flat(5, 5)).report.bounds.max[2]).toBeCloseTo(2.0, 6);
  });

  it('flat 5×5 volume regression (2704.16 mm³)', () => {
    expect(exportOf(flat(5, 5)).report.volume).toBeCloseTo(2704.16, 1);
  });

  it('dropToPlate moves the lowest point to exactly 0', () => {
    const v = new Float64Array([0, 0, 3.5, 1, 1, 7, 2, 2, 4]);
    dropToPlate(v);
    expect([v[2], v[5], v[8]]).toEqual([0, 3.5, 0.5]);
  });
});

describe('golden cross-check with the Python export mesh', () => {
  for (const c of golden.cases) {
    it(`${c.name}: watertight like Python, same size, same volume (1e-6 relative), same bounds`, () => {
      const { report } = exportOf(projectOf(c));
      const ref = c.export;
      // Same library (manifold 3.5.0 in Python, 3.5.4 here), same float32 input: the meshes come out the same size.
      expect(report.triangleCount).toBe(ref.triangles);
      expect(report.vertexCount).toBe(ref.vertices);
      expect(report.watertight).toBe(ref.watertight);
      expect(report.windingConsistent).toBe(ref.winding_consistent);
      expect(report.bodies).toBe(ref.bodies);
      expect(report.eulerNumber).toBe(ref.euler_number);
      expect(report.openEdges).toBe(ref.open_edges);
      expect(Math.abs(report.volume - ref.volume) / ref.volume).toBeLessThan(1e-6);
      expect(Math.abs(report.volume - ref.union_volume) / ref.union_volume).toBeLessThan(1e-6);
      for (let a = 0; a < 3; a++) {
        expect(report.bounds.min[a]).toBeCloseTo(ref.bounds[0][a], 5);
        expect(report.bounds.max[a]).toBeCloseTo(ref.bounds[1][a], 5);
      }
    });
  }
});

describe('50×50', () => {
  it('flat 50×50 union is watertight', () => {
    const { report } = exportOf(flat(50, 50));
    expect(report.watertight).toBe(true);
    expect(report.bodies).toBe(1);
  });

  it('random levels 0–4 union completes and is watertight', () => {
    const p = randomLevels(50, 50, 4, 2026);
    const t0 = performance.now();
    const mesh = unionExport(wasm, p);
    const unionMs = performance.now() - t0;
    const t1 = performance.now();
    const report = checkMesh(mesh.positions, mesh.triangles);
    const checkMs = performance.now() - t1;
    console.log(`50x50 random 0-4: union ${unionMs.toFixed(0)} ms, check ${checkMs.toFixed(0)} ms, ${report.triangleCount} triangles, volume ${report.volume.toFixed(1)} mm3`);
    expect(mesh.status).toBe('NoError');
    expect(isPrintable(report)).toBe(true);
    expect(report.bodies).toBe(1);
    expect(report.eulerNumber).toBe(2);
    expect(report.bounds.min[2]).toBe(0);
  });
});
