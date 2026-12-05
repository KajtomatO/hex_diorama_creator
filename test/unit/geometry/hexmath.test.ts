// Port of tests/geometry/test_hexmath.py: hex metrics, corner geometry, layout and grid centring (DESIGN.md §5.1, §5.2).
import { describe, expect, it } from 'vitest';
import { allCellCenters, capZ, cellCenter, grooveFloorZ, hexCornerOffsets, hexHeights, hexMetrics, insetRadius } from '../../../src/core/geometry';
import { DEFAULT_PARAMETERS, makeParameters } from '../../../src/core/model';

const W = 8;
const P = DEFAULT_PARAMETERS;

function edgeApothem(corners: Float64Array): number {
  return Math.hypot((corners[0] + corners[2]) / 2, (corners[1] + corners[3]) / 2);
}

describe('hex metrics', () => {
  it('match the §5.1 table at W = 8', () => {
    const m = hexMetrics(P);
    expect(m.a).toBeCloseTo(4.0, 12);
    expect(m.R).toBeCloseTo(4.6188, 4);
    expect(m.colSpacing).toBeCloseTo(6.9282, 4);
    expect(m.rowSpacing).toBeCloseTo(8.0, 12);
  });

  it('column spacing is 1.5·R = (√3/2)·W', () => {
    const m = hexMetrics(P);
    expect(m.colSpacing).toBeCloseTo(1.5 * m.R, 12);
    expect(m.colSpacing).toBeCloseTo((Math.sqrt(3) / 2) * W, 12);
  });

  it('adjacent columns are offset in y by half a width', () => {
    const [, y0] = cellCenter(0, 2, P, 5, 5);
    const [, y1] = cellCenter(1, 2, P, 5, 5);
    expect(y1 - y0).toBeCloseTo(W / 2, 12);
  });
});

describe('corner offsets', () => {
  it('lie on the circumradius circle', () => {
    const m = hexMetrics(P);
    const c = hexCornerOffsets(m.R);
    expect(c.length).toBe(12);
    for (let i = 0; i < 6; i++) expect(Math.hypot(c[2 * i], c[2 * i + 1])).toBeCloseTo(m.R, 12);
  });

  it('give a flat-top hex: points on ±x, flat edges at ±W/2', () => {
    const m = hexMetrics(P);
    const c = hexCornerOffsets(m.R);
    expect(c[0]).toBeCloseTo(m.R, 12);
    expect(c[1]).toBeCloseTo(0, 12);
    expect(c[6]).toBeCloseTo(-m.R, 12);
    expect(c[7]).toBeCloseTo(0, 12);
    const ys = [1, 3, 5, 7, 9, 11].map((i) => c[i]);
    expect(Math.max(...ys)).toBeCloseTo(m.a, 12);
    expect(Math.min(...ys)).toBeCloseTo(-m.a, 12);
  });

  it('an inset moves each edge inward by exactly the inset', () => {
    const m = hexMetrics(P);
    const base = hexCornerOffsets(m.R);
    const inset = hexCornerOffsets(m.R, 0.3);
    expect(edgeApothem(base) - edgeApothem(inset)).toBeCloseTo(0.3, 12);
    for (let i = 0; i < 6; i++) expect(Math.hypot(inset[2 * i], inset[2 * i + 1])).toBeLessThan(Math.hypot(base[2 * i], base[2 * i + 1]));
  });

  it('insetRadius is R·(a − gw/2)/a, and its offsets equal an inset of gw/2', () => {
    const m = hexMetrics(P);
    expect(insetRadius(P)).toBeCloseTo((m.R * (m.a - P.groove_width_mm / 2)) / m.a, 14);
    const a = hexCornerOffsets(insetRadius(P));
    const b = hexCornerOffsets(m.R, P.groove_width_mm / 2);
    for (let i = 0; i < 12; i++) expect(a[i]).toBeCloseTo(b[i], 12);
  });
});

describe('layout', () => {
  it('the centroid of all centres is the origin', () => {
    for (const [cols, rows] of [[1, 1], [5, 5], [4, 7], [50, 50], [3, 2], [7, 1]]) {
      const c = allCellCenters(P, cols, rows);
      expect(c.length).toBe(2 * cols * rows);
      let sx = 0;
      let sy = 0;
      for (let i = 0; i < cols * rows; i++) {
        sx += c[2 * i];
        sy += c[2 * i + 1];
      }
      expect(Math.abs(sx / (cols * rows))).toBeLessThan(1e-9);
      expect(Math.abs(sy / (cols * rows))).toBeLessThan(1e-9);
    }
  });

  it('allCellCenters is in hex-id order and matches cellCenter', () => {
    const c = allCellCenters(P, 4, 3);
    for (let col = 0; col < 4; col++) {
      for (let row = 0; row < 3; row++) {
        const id = col * 3 + row;
        const [x, y] = cellCenter(col, row, P, 4, 3);
        expect(c[2 * id]).toBe(x);
        expect(c[2 * id + 1]).toBe(y);
      }
    }
  });

  it('a 1×1 grid is centred at the origin', () => {
    const [x, y] = cellCenter(0, 0, P, 1, 1);
    expect(x).toBeCloseTo(0, 14);
    expect(y).toBeCloseTo(0, 14);
  });

  it('follows the §5.2 formula, offY including the average odd-column shift', () => {
    const p = makeParameters({ hex_width_mm: 10 });
    const m = hexMetrics(p);
    const cols = 5;
    const rows = 3;
    const offX = ((cols - 1) / 2) * m.colSpacing;
    const offY = ((rows - 1) / 2) * 10 + 5 * (2 / 5);
    const [x, y] = cellCenter(3, 1, p, cols, rows);
    expect(x).toBeCloseTo(3 * m.colSpacing - offX, 12);
    expect(y).toBeCloseTo(1 * 10 + 5 - offY, 12);
  });
});

describe('heights (§5.3)', () => {
  it('cap and channel floor', () => {
    expect(capZ(P, 0)).toBeCloseTo(2.0, 14);
    expect(capZ(P, 3)).toBeCloseTo(2.0 + 3 * 5.5, 14);
    expect(grooveFloorZ(P, 0)).toBeCloseTo(2.0 - 0.4, 14);
    expect(grooveFloorZ(P, 2)).toBeCloseTo(capZ(P, 2) - 0.4, 14);
  });

  it('band = max(z_groove − s, 0), with no upper limit on s', () => {
    expect(hexHeights(P, 0, 0.5).zBand).toBeCloseTo(1.1, 14);
    expect(hexHeights(P, 0, 0).zBand).toBe(hexHeights(P, 0, 0).zGroove);
    expect(hexHeights(P, 0, 100).zBand).toBe(0);
    expect(hexHeights(P, 4, 1.5)).toEqual({ zTop: 24, zGroove: 24 - 0.4, zBand: 24 - 0.4 - 1.5 });
  });

  it('very tall levels stay exact in double precision (PLAN.md D32)', () => {
    const h = hexHeights(P, 1_000_000, 0.5);
    expect(h.zTop).toBe(2 + 1_000_000 * 5.5);
    expect(h.zTop - h.zGroove).toBeCloseTo(0.4, 6);
  });
});
