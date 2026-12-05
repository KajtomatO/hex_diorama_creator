// Port of tests/geometry/test_display_mesh.py, plus the golden cross-check against the Python display mesh, the GPU
// expanded layout (§14), triangle → hex (§7.2, PLAN.md D36), centroids (§6.3) and the 50×50 build time.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DISPLAY_TRIANGLE_SLOT,
  DISPLAY_TRIS_PER_HEX,
  DISPLAY_VERTS_PER_HEX,
  DisplayMesh,
  EXPANDED_VERTS_PER_HEX,
  SLOT_FACE,
  SLOT_GROOVE,
  SLOT_WALL,
  hexHeights,
  triangleHex,
} from '../../../src/core/geometry';
import { type Project, cellOf, hexId } from '../../../src/core/model';
import { flat, golden, projectOf, randomLevels } from '../../fixtures/geometry/helpers';

/** The 58 triangle colors of one hex, with their slots. */
function hexColors(mesh: DisplayMesh, id: number): { rgb: number[]; slot: number }[] {
  const out: { rgb: number[]; slot: number }[] = [];
  for (let t = id * 58; t < id * 58 + 58; t++) out.push({ rgb: [...mesh.triangleRgb.subarray(3 * t, 3 * t + 3)], slot: mesh.triangleSlot[t] });
  return out;
}

function slotColors(mesh: DisplayMesh, id: number, slot: number): number[][] {
  return hexColors(mesh, id)
    .filter((x) => x.slot === slot)
    .map((x) => x.rgb);
}

describe('display mesh layout (test_display_mesh.py)', () => {
  it('per-triangle arrays match the triangle count', () => {
    const mesh = new DisplayMesh(flat(5, 5));
    expect(mesh.triangleCount).toBe(25 * 58);
    expect(mesh.triangles.length).toBe(3 * mesh.triangleCount);
    expect(mesh.triangleSlot.length).toBe(mesh.triangleCount);
    expect(mesh.triangleRgb.length).toBe(3 * mesh.triangleCount);
    expect(mesh.triangleRgb).toBeInstanceOf(Uint8Array);
    expect(mesh.positions.length).toBe(3 * 25 * 31);
  });

  it('every triangle belongs to a valid hex, 58 each, and uses only that hex’s 31 vertices', () => {
    const p = flat(4, 6);
    const mesh = new DisplayMesh(p);
    const counts = new Array(24).fill(0);
    for (let t = 0; t < mesh.triangleCount; t++) {
      const k = triangleHex(t);
      counts[k]++;
      for (let c = 0; c < 3; c++) {
        const v = mesh.triangles[3 * t + c];
        expect(Math.floor(v / DISPLAY_VERTS_PER_HEX)).toBe(k);
      }
      const [col, row] = cellOf(k, 6);
      expect(col >= 0 && col < 4 && row >= 0 && row < 6).toBe(true);
    }
    expect(counts.every((n) => n === DISPLAY_TRIS_PER_HEX)).toBe(true);
  });

  it('hex ids round-trip', () => {
    for (let col = 0; col < 7; col++) for (let row = 0; row < 5; row++) expect(cellOf(hexId(col, row, 5), 5)).toEqual([col, row]);
  });

  it('triangleHex is floor(t / 58) (PLAN.md D36)', () => {
    expect(triangleHex(0)).toBe(0);
    expect(triangleHex(57)).toBe(0);
    expect(triangleHex(58)).toBe(1);
    expect(triangleHex(58 * 2499 + 57)).toBe(2499);
  });
});

describe('coloring rules', () => {
  it('face color applies to cap and inset walls', () => {
    const p = flat(5, 5);
    const c = p.addColor([10, 200, 40], 'Face');
    p.setFaceRef([2, 3], c.id);
    const mesh = new DisplayMesh(p);
    const face = slotColors(mesh, hexId(2, 3, 5), SLOT_FACE);
    expect(face).toHaveLength(18);
    expect(face.every((rgb) => rgb.join() === '10,200,40')).toBe(true);
  });

  it('groove color applies to channel floor and spill band', () => {
    const p = flat(3, 3);
    const c = p.addColor([33, 44, 55], 'Groove');
    p.setGrooveRef(c.id);
    const mesh = new DisplayMesh(p);
    const groove = slotColors(mesh, hexId(1, 1, 3), SLOT_GROOVE);
    expect(groove).toHaveLength(24);
    expect(groove.every((rgb) => rgb.join() === '33,44,55')).toBe(true);
  });

  it('disabling the groove color inherits the face color', () => {
    const p = flat(3, 3);
    const c = p.addColor([120, 130, 140], 'Face');
    p.setFaceRef([1, 1], c.id);
    p.setGrooveColorEnabled(false);
    const mesh = new DisplayMesh(p);
    expect(slotColors(mesh, hexId(1, 1, 3), SLOT_GROOVE).every((rgb) => rgb.join() === '120,130,140')).toBe(true);
  });

  it('wall color inherits the face color, then takes an override', () => {
    const p = flat(3, 3);
    const face = p.addColor([10, 20, 30], 'Face');
    const wall = p.addColor([200, 100, 50], 'Wall');
    p.setFaceRef([1, 1], face.id);
    let mesh = new DisplayMesh(p);
    expect(slotColors(mesh, hexId(1, 1, 3), SLOT_WALL).every((rgb) => rgb.join() === '10,20,30')).toBe(true);
    p.setWallRef([1, 1], wall.id);
    mesh = new DisplayMesh(p);
    const walls = slotColors(mesh, hexId(1, 1, 3), SLOT_WALL);
    expect(walls).toHaveLength(16);
    expect(walls.every((rgb) => rgb.join() === '200,100,50')).toBe(true);
  });

  it('slot array is the §5.5 slot pattern repeated per hex', () => {
    const mesh = new DisplayMesh(flat(2, 3));
    for (let t = 0; t < mesh.triangleCount; t++) expect(mesh.triangleSlot[t]).toBe(DISPLAY_TRIANGLE_SLOT[t % 58]);
  });
});

describe('golden cross-check with the Python display mesh', () => {
  for (const c of golden.cases.filter((x) => x.display_vertices)) {
    it(`${c.name}: vertices equal to 1e-9, triangles and colors exact`, () => {
      const mesh = new DisplayMesh(projectOf(c));
      const ref = c.display_vertices!;
      expect(mesh.positions.length).toBe(ref.length);
      let worst = 0;
      for (let i = 0; i < ref.length; i++) worst = Math.max(worst, Math.abs(mesh.positions[i] - ref[i]));
      expect(worst).toBeLessThan(1e-9);
      expect([...mesh.triangleRgb]).toEqual(c.display_face_rgb);
      for (let k = 0; k < mesh.hexCount; k++) {
        for (let i = 0; i < golden.display_faces.length; i++) expect(mesh.triangles[k * 174 + i]).toBe(k * 31 + golden.display_faces[i]);
      }
    });
  }

  it('the params case has degenerate lower walls where the spill reaches the base', () => {
    const c = golden.cases.find((x) => x.name === 'params')!;
    const p = projectOf(c);
    const mesh = new DisplayMesh(p);
    // level 0: z_groove = 1.5 − 0.6 = 0.9 < spill 3.0, so M sits on B and the 12 lower-wall triangles have no area.
    const k = p.levels.indexOf(0);
    let degenerate = 0;
    for (let t = k * 58; t < k * 58 + 58; t++) if (mesh.isDegenerate(t)) degenerate++;
    expect(degenerate).toBe(12);
  });

  it('zero spill makes the 12 spill-band triangles degenerate, and nothing else', () => {
    const p = flat(2, 2);
    p.setGrooveColorDepth(0);
    const mesh = new DisplayMesh(p);
    const bad: number[] = [];
    for (let t = 0; t < 58; t++) if (mesh.isDegenerate(t)) bad.push(t);
    expect(bad).toEqual([30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41]);
  });
});

describe('GPU expanded layout (§14)', () => {
  function project(): Project {
    const p = randomLevels(4, 3, 5, 7);
    const c = p.addColor([1, 2, 255], 'Blue');
    p.setFaceRef([[1, 1], [3, 2]], c.id);
    return p;
  }

  it('positions: 174 vertices per hex, triangle order, 3 per triangle', () => {
    const mesh = new DisplayMesh(project());
    const out = new Float32Array(mesh.expandedLength);
    expect(out.length).toBe(12 * EXPANDED_VERTS_PER_HEX * 3);
    mesh.writeExpandedPositions(out);
    for (let t = 0; t < mesh.triangleCount; t++) {
      for (let c = 0; c < 3; c++) {
        const v = mesh.triangles[3 * t + c];
        for (let a = 0; a < 3; a++) expect(out[(3 * t + c) * 3 + a]).toBe(Math.fround(mesh.positions[3 * v + a]));
      }
    }
  });

  it('colors: each triangle’s RGB on its 3 vertices, as bytes, /255 floats, or linear floats', () => {
    const mesh = new DisplayMesh(project());
    const bytes = new Uint8Array(mesh.expandedLength);
    const floats = new Float32Array(mesh.expandedLength);
    const linear = new Float32Array(mesh.expandedLength);
    mesh.writeExpandedColors(bytes);
    mesh.writeExpandedColors(floats);
    mesh.writeExpandedColors(linear, undefined, { linear: true });
    for (let t = 0; t < mesh.triangleCount; t++) {
      for (let c = 0; c < 3; c++) {
        for (let a = 0; a < 3; a++) {
          const b = mesh.triangleRgb[3 * t + a];
          const o = (3 * t + c) * 3 + a;
          expect(bytes[o]).toBe(b);
          expect(floats[o]).toBe(Math.fround(b / 255));
          const s = b / 255;
          expect(linear[o]).toBeCloseTo(s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4, 6);
        }
      }
    }
  });

  it('writing only some hexes touches only their ranges', () => {
    const mesh = new DisplayMesh(project());
    const out = new Float32Array(mesh.expandedLength).fill(-999);
    mesh.writeExpandedPositions(out, [5]);
    const span = EXPANDED_VERTS_PER_HEX * 3;
    for (let i = 0; i < out.length; i++) {
      const inside = i >= 5 * span && i < 6 * span;
      expect(out[i] === -999).toBe(!inside);
    }
  });

  it('refuses a target that is too small or a hex out of range', () => {
    const mesh = new DisplayMesh(flat(2, 2));
    expect(() => mesh.writeExpandedPositions(new Float32Array(10))).toThrow(RangeError);
    expect(() => mesh.writeExpandedColors(new Uint8Array(mesh.expandedLength), [4])).toThrow(RangeError);
    expect(() => mesh.updateLevels([-1])).toThrow(RangeError);
  });
});

describe('centroids (§6.3) and bounds', () => {
  it('a hex centroid is its centre at (7·z_top + 12·z_groove + 6·z_band) / 31', () => {
    const p = randomLevels(3, 3, 6, 11);
    p.setGrooveColorDepth(0.8);
    const mesh = new DisplayMesh(p);
    for (let k = 0; k < 9; k++) {
      const h = hexHeights(p.params, p.levels[k], 0.8);
      const [x, y, z] = mesh.hexCentroid(k);
      const cx = mesh.positions[3 * (31 * k + 30)];
      const cy = mesh.positions[3 * (31 * k + 30) + 1];
      expect(x).toBeCloseTo(cx, 9);
      expect(y).toBeCloseTo(cy, 9);
      expect(z).toBeCloseTo((7 * h.zTop + 12 * h.zGroove + 6 * h.zBand) / 31, 9);
    }
    const all = mesh.hexCentroids();
    expect([...all.subarray(12, 15)]).toEqual(mesh.hexCentroid(4));
  });

  it('bounds span the base to the tallest top', () => {
    const p = flat(3, 3);
    p.setLevel([[1, 1]], 4);
    const b = new DisplayMesh(p).bounds();
    expect(b.min[2]).toBe(0);
    expect(b.max[2]).toBeCloseTo(p.maxHeightMm(), 12);
    expect(b.max[0]).toBeCloseTo(-b.min[0], 9);
  });
});

describe('performance and layering', () => {
  it('builds 50×50 in well under 50 ms', () => {
    const p = randomLevels(50, 50, 4, 3);
    const mesh = new DisplayMesh(p); // warm-up
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      mesh.build(p);
      times.push(performance.now() - t0);
    }
    const t0 = performance.now();
    const fresh = new DisplayMesh(p);
    const freshMs = performance.now() - t0;
    times.sort((a, b) => a - b);
    console.log(`display build 50x50: rebuild median ${times[2].toFixed(1)} ms, fresh ${freshMs.toFixed(1)} ms`);
    expect(fresh.triangleCount).toBe(2500 * 58);
    expect(times[2]).toBeLessThan(50);
    const out = new Float32Array(fresh.expandedLength);
    const t1 = performance.now();
    fresh.writeExpandedPositions(out);
    fresh.writeExpandedColors(new Float32Array(fresh.expandedLength));
    console.log(`expanded positions + colors 50x50: ${(performance.now() - t1).toFixed(1)} ms`);
  });

  it('src/core/geometry imports no DOM, three.js or app/view/ui code', () => {
    const dir = new URL('../../../src/core/geometry/', import.meta.url);
    for (const file of readdirSync(dir)) {
      const text = readFileSync(new URL(file, dir), 'utf8');
      const imports = [...text.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
      for (const spec of imports) {
        expect(spec === 'manifold-3d' || spec.startsWith('./') || spec === '../model', `${file} imports ${spec}`).toBe(true);
      }
    }
  });
});
