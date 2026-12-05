// Port of tests/io/test_stl.py: binary STL writing (§10), read back watertight with the source's volume and size.
import type { ManifoldToplevel } from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkMesh, isPrintable, unionExport } from '../../../src/core/geometry';
import { readBinaryStl, stlByteLength, writeBinaryStl } from '../../../src/core/io/stl';
import type { Project } from '../../../src/core/model';
import { exportStl, stlFromExportMesh } from '../../../src/workers/exportJob';
import type { ExportStlResult, ExportStlSuccess } from '../../../src/workers/protocol';
import { flat, loadManifold, mixed5x5 } from '../../fixtures/geometry/helpers';

let wasm: ManifoldToplevel;
beforeAll(async () => {
  wasm = await loadManifold();
});

function ok(result: ExportStlResult): ExportStlSuccess {
  if (!result.ok) throw new Error(`${result.error} ${result.diagnostics}`);
  return result;
}

describe('STL export round trip (test_stl.py)', () => {
  for (const [name, make] of [['flat3x3', () => flat(3, 3)], ['mixed5x5', mixed5x5]] as [string, () => Project][]) {
    it(`${name}: reloads watertight and consistently wound, on the plate`, () => {
      const result = ok(exportStl(wasm, make()));
      const back = readBinaryStl(result.stl);
      const r = checkMesh(back.positions, back.triangles);
      expect(r.watertight).toBe(true);
      expect(r.windingConsistent).toBe(true);
      expect(r.bounds.min[2]).toBeCloseTo(0, 6);
    });
  }

  it('reloaded volume matches the source mesh; the result reports volume and triangle count', () => {
    const p = mixed5x5();
    const result = ok(exportStl(wasm, p));
    const source = unionExport(wasm, p);
    const sourceReport = checkMesh(source.positions, source.triangles);
    const back = readBinaryStl(result.stl);
    const r = checkMesh(back.positions, back.triangles);
    expect(r.volume).toBeCloseTo(sourceReport.volume, 1);
    expect(Math.abs(r.volume - sourceReport.volume) / sourceReport.volume).toBeLessThan(1e-4);
    expect(Math.abs(result.volumeMm3 - sourceReport.volume) / sourceReport.volume).toBeLessThan(1e-4);
    expect(result.triangles).toBe(source.triangles.length / 3);
  });

  it('dimensions are millimetres and match the source; a flat plate is T = 2 mm tall', () => {
    const p = flat(3, 3);
    const result = ok(exportStl(wasm, p));
    const mesh = unionExport(wasm, p);
    const source = checkMesh(mesh.positions, mesh.triangles);
    for (let a = 0; a < 3; a++) expect(result.sizeMm[a]).toBeCloseTo(source.bounds.max[a] - source.bounds.min[a], 5);
    expect(result.sizeMm[2]).toBeCloseTo(2.0, 5);
  });

  it('the file is binary STL: 84 + 50·n bytes, not ASCII, count at offset 80', () => {
    const result = ok(exportStl(wasm, flat(3, 3)));
    const bytes = new Uint8Array(result.stl);
    expect(bytes.byteLength).toBe(84 + 50 * result.triangles);
    expect(new TextDecoder().decode(bytes.subarray(0, 5)).toLowerCase()).not.toBe('solid');
    expect(new DataView(result.stl).getUint32(80, true)).toBe(result.triangles);
  });

  it('a non-watertight mesh is refused with diagnostics, and no STL is written', () => {
    const good = unionExport(wasm, flat(2, 2));
    const broken = { ...good, triangles: good.triangles.slice(3) }; // punch a hole
    const result = stlFromExportMesh(broken);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/no STL was written/);
    expect(result.diagnostics).toMatch(/watertight=false/);
    expect(result.diagnostics).toMatch(/open_edges=\d+/);
    expect('stl' in result).toBe(false);
  });

  it('a failed Manifold status is refused even if the edges pair up (PLAN.md D37)', () => {
    const good = unionExport(wasm, flat(2, 2));
    const result = stlFromExportMesh({ ...good, status: 'NotManifold' });
    expect(result).toMatchObject({ ok: false, diagnostics: 'manifold_status=NotManifold' });
  });
});

describe('binary STL writer and reader', () => {
  const tetra = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], triangles: [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3] };

  it('writes 50 bytes per triangle with unit normals from the winding, zero attribute', () => {
    const buf = writeBinaryStl(tetra.positions, tetra.triangles);
    expect(buf.byteLength).toBe(stlByteLength(4));
    const view = new DataView(buf);
    expect(view.getUint32(80, true)).toBe(4);
    expect([view.getFloat32(84, true), view.getFloat32(88, true), view.getFloat32(92, true)]).toEqual([0, 0, -1]);
    expect(view.getUint16(84 + 48, true)).toBe(0);
    const back = readBinaryStl(buf);
    expect(back.triangleCount).toBe(4);
    expect([...back.positions.subarray(0, 9)]).toEqual([0, 0, 0, 0, 1, 0, 1, 0, 0]);
    const n = back.normals.subarray(9, 12);
    expect(Math.hypot(n[0], n[1], n[2])).toBeCloseTo(1, 6);
    expect(isPrintable(checkMesh(back.positions, back.triangles))).toBe(true);
  });

  it('a zero-area triangle gets a zero normal', () => {
    const back = readBinaryStl(writeBinaryStl([0, 0, 0, 1, 1, 1, 2, 2, 2], [0, 1, 2]));
    expect([...back.normals]).toEqual([0, 0, 0]);
  });

  it('the header never starts with "solid" and is ASCII', () => {
    const back = readBinaryStl(writeBinaryStl(tetra.positions, tetra.triangles, 'solid trap ü'));
    expect(back.header.toLowerCase().startsWith('solid')).toBe(false);
    expect(back.header).toBe('STL solid trap ?');
    expect(readBinaryStl(writeBinaryStl([], [])).header).toMatch(/^Hex Diorama Creator/);
  });

  it('the reader refuses truncated files', () => {
    const buf = writeBinaryStl(tetra.positions, tetra.triangles);
    expect(() => readBinaryStl(buf.slice(0, buf.byteLength - 1))).toThrow(/not a binary STL/);
    expect(() => readBinaryStl(new Uint8Array(10))).toThrow(/not a binary STL/);
  });

  it('positions are stored as float32 millimetres', () => {
    const back = readBinaryStl(writeBinaryStl([0.1, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2]));
    expect(back.positions[0]).toBe(Math.fround(0.1));
  });
});
