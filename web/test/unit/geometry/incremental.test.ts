// Port of tests/geometry/test_incremental.py: an incrementally patched display mesh equals a full rebuild (§5.7).
import { describe, expect, it } from 'vitest';
import { DisplayMesh, type DisplayUpdate } from '../../../src/core/geometry';
import { type ChangeEvent, INHERIT_REF, type Project } from '../../../src/core/model';
import { flat, randomLevels, rng } from '../../fixtures/geometry/helpers';

/** A display mesh kept in step with `project` through its events, as the viewport does. */
function follow(project: Project): { mesh: DisplayMesh; updates: DisplayUpdate[]; events: ChangeEvent[] } {
  const mesh = new DisplayMesh(project);
  const updates: DisplayUpdate[] = [];
  const events: ChangeEvent[] = [];
  project.subscribe((e) => {
    events.push(e);
    updates.push(mesh.applyEvent(e));
  });
  return { mesh, updates, events };
}

function expectSameAsRebuild(mesh: DisplayMesh, project: Project): void {
  const full = new DisplayMesh(project);
  expect(mesh.positions).toEqual(full.positions);
  expect(mesh.triangles).toEqual(full.triangles);
  expect(mesh.triangleSlot).toEqual(full.triangleSlot);
  expect(mesh.triangleRgb).toEqual(full.triangleRgb);
}

describe('incremental display updates', () => {
  it('level edits equal a full rebuild', () => {
    const p = flat(5, 5);
    const { mesh, updates } = follow(p);
    p.setLevel([[1, 1], [2, 3]], 4);
    p.adjustLevel([[0, 4]], 2);
    expectSameAsRebuild(mesh, p);
    expect(updates[0]).toEqual({ moved: [6, 13], recolored: [], resized: false });
    expect(updates[1]).toEqual({ moved: [4], recolored: [], resized: false });
  });

  it('a level edit moves only T, C, Gi, Gf and M of that hex; B stays at 0', () => {
    const p = flat(3, 3);
    const { mesh } = follow(p);
    const before = mesh.positions.slice();
    p.setLevel([[1, 1]], 3);
    const k = 4;
    for (let v = 0; v < mesh.vertexCount; v++) {
      const own = Math.floor(v / 31) === k;
      const local = v % 31;
      expect(mesh.positions[3 * v]).toBe(before[3 * v]);
      expect(mesh.positions[3 * v + 1]).toBe(before[3 * v + 1]);
      const moved = mesh.positions[3 * v + 2] !== before[3 * v + 2];
      expect(moved).toBe(own && !(local >= 24 && local < 30));
    }
  });

  it('color events do not move geometry and equal a full rebuild', () => {
    const p = flat(5, 5);
    const { mesh, updates } = follow(p);
    const before = mesh.positions.slice();
    const face = p.addColor([10, 200, 40], 'Face');
    const wall = p.addColor([5, 6, 7], 'Wall');
    const groove = p.addColor([1, 2, 3], 'Groove');
    p.setFaceRef([2, 3], face.id);
    p.setWallRef([2, 3], wall.id);
    p.setGrooveRef(groove.id);
    expect(mesh.positions).toEqual(before);
    expectSameAsRebuild(mesh, p);
    expect(updates[3]).toEqual({ moved: [], recolored: [13], resized: false });
    expect(updates[5]).toEqual({ moved: 'all', recolored: 'all', resized: false });
  });

  it('a groove spill depth change repositions the wall split ring', () => {
    const p = flat(4, 4);
    p.setLevel([[1, 1]], 3);
    const { mesh } = follow(p);
    p.setGrooveColorDepth(1.5);
    expectSameAsRebuild(mesh, p);
    p.setGrooveColorDepth(100); // reaches the base everywhere
    expectSameAsRebuild(mesh, p);
    for (let k = 0; k < 16; k++) expect(mesh.positions[3 * (31 * k + 18) + 2]).toBe(0);
  });

  it('a parameter change rebuilds in place, reusing the buffers (PLAN.md D11)', () => {
    const p = flat(4, 4);
    const { mesh, updates } = follow(p);
    const buffers = [mesh.positions, mesh.triangles, mesh.triangleRgb];
    p.setParameter('hex_width_mm', 10);
    expectSameAsRebuild(mesh, p);
    expect(updates[0]).toEqual({ moved: 'all', recolored: [], resized: false });
    expect([mesh.positions, mesh.triangles, mesh.triangleRgb]).toEqual(buffers);
    expect(mesh.positions).toBe(buffers[0]);
  });

  it('building a different-size project reallocates and says so', () => {
    const mesh = new DisplayMesh(flat(2, 2));
    expect(mesh.build(flat(2, 2))).toBe(false);
    expect(mesh.build(flat(3, 2))).toBe(true);
    expect(mesh.hexCount).toBe(6);
    expectSameAsRebuild(mesh, flat(3, 2));
  });

  it('metadata changes nothing', () => {
    const p = flat(2, 2);
    const { mesh, updates } = follow(p);
    const before = mesh.positions.slice();
    p.setName('Renamed');
    expect(updates[0]).toEqual({ moved: [], recolored: [], resized: false });
    expect(mesh.positions).toEqual(before);
  });

  it('a seeded random edit sequence stays identical to a full rebuild after every event', () => {
    const p = randomLevels(6, 5, 4, 99);
    const { mesh } = follow(p);
    const r = rng(1234);
    const cell = (): [number, number] => [Math.floor(r() * 6), Math.floor(r() * 5)];
    const ids = () => p.palette.colors.map((c) => c.id);
    for (let step = 0; step < 300; step++) {
      const k = r();
      if (k < 0.25) p.setLevel([cell(), cell()], Math.floor(r() * 8));
      else if (k < 0.4) p.adjustLevel([cell()], r() < 0.5 ? 1 : -1);
      else if (k < 0.55) p.setFaceRef([cell()], ids()[Math.floor(r() * ids().length)]);
      else if (k < 0.65) p.setWallRef([cell()], r() < 0.3 ? INHERIT_REF : ids()[Math.floor(r() * ids().length)]);
      else if (k < 0.7) p.setGrooveRef(ids()[Math.floor(r() * ids().length)]);
      else if (k < 0.75) p.setGrooveColorEnabled(r() < 0.5);
      else if (k < 0.82) p.setGrooveColorDepth(Math.floor(r() * 40) / 10);
      else if (k < 0.87) p.setColorRgb(ids()[Math.floor(r() * ids().length)], [Math.floor(r() * 256), 0, 128]);
      else if (k < 0.9) p.addColor([Math.floor(r() * 256), 1, 2], `c${step}`);
      else if (k < 0.93 && p.palette.size > 2) p.removeColor(ids()[Math.floor(r() * ids().length)]);
      else if (k < 0.96) p.moveColor(ids()[Math.floor(r() * ids().length)], 0);
      else p.setParameter('hex_height_mm', 1 + Math.floor(r() * 50) / 10);
      expectSameAsRebuild(mesh, p);
    }
  });

  it('an incremental level update is faster than a full rebuild at 50×50', () => {
    const p = flat(50, 50);
    const mesh = new DisplayMesh(p);
    mesh.build(p);
    const cells = Array.from({ length: 10 }, (_, c) => [c, c] as [number, number]);
    p.setLevel(cells, 3);
    const ids = cells.map(([c, r]) => c * 50 + r);
    let t0 = performance.now();
    mesh.updateLevels(ids);
    const incremental = performance.now() - t0;
    t0 = performance.now();
    mesh.build(p);
    const full = performance.now() - t0;
    expect(incremental).toBeLessThan(full);
  });
});
