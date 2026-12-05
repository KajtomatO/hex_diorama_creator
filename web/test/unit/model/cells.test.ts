import { describe, expect, it } from 'vitest';
import { cellOf, hexId, isSingleCell, normalizeCellIds, normalizeCells, ValidationError } from '../../../src/core/model';

describe('hex ids (§4.1)', () => {
  it('hexId = col * rows + row and cellOf inverts it', () => {
    expect(hexId(0, 0, 7)).toBe(0);
    expect(hexId(0, 6, 7)).toBe(6);
    expect(hexId(1, 0, 7)).toBe(7);
    expect(hexId(4, 3, 7)).toBe(31);
    for (let id = 0; id < 5 * 7; id++) {
      const [c, r] = cellOf(id, 7);
      expect(hexId(c, r, 7)).toBe(id);
    }
    expect(cellOf(31, 7)).toEqual([4, 3]);
  });
});

describe('normalizeCells', () => {
  it('accepts one cell or a collection of cells', () => {
    expect(normalizeCells([3, 3], 5, 5)).toEqual([[3, 3]]);
    expect(normalizeCells([[3, 3]], 5, 5)).toEqual([[3, 3]]);
    // a collection of exactly two cells is not mistaken for one cell
    expect(normalizeCells([[1, 2], [3, 4]], 5, 5)).toEqual([[1, 2], [3, 4]]);
    expect(isSingleCell([1, 2])).toBe(true);
    expect(isSingleCell([[1, 2], [3, 4]])).toBe(false);
    // any iterable works
    expect(normalizeCells(new Set([[0, 1] as const]), 5, 5)).toEqual([[0, 1]]);
  });

  it('drops duplicates, keeping the first-seen order (§6.1: each hex captured once)', () => {
    const { cells, ids } = normalizeCellIds([[2, 1], [0, 0], [2, 1], [4, 4], [0, 0]], 5, 5);
    expect(cells).toEqual([[2, 1], [0, 0], [4, 4]]);
    expect(ids).toEqual([11, 0, 24]);
  });

  it('returns an empty list for no cells', () => {
    expect(normalizeCellIds([], 5, 5)).toEqual({ cells: [], ids: [] });
  });

  it('rejects out-of-range cells instead of wrapping', () => {
    expect(() => normalizeCells([5, 0], 5, 5)).toThrow(ValidationError);
    expect(() => normalizeCells([-1, 0], 5, 5)).toThrow(/out of bounds/);
    expect(() => normalizeCells([[0, 0], [0, 5]], 5, 5)).toThrow(ValidationError);
  });

  it('rejects non-integer and malformed cells', () => {
    expect(() => normalizeCells([1.5, 0], 5, 5)).toThrow(/integers/);
    expect(() => normalizeCells([NaN, 0], 5, 5)).toThrow(ValidationError);
    expect(() => normalizeCells([[0, 0, 0] as unknown as readonly [number, number]], 5, 5)).toThrow(ValidationError);
    expect(() => normalizeCells([['1', 0] as unknown as readonly [number, number]], 5, 5)).toThrow(ValidationError);
  });
});
