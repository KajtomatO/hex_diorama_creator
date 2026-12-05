// Port of tests/model/test_invariants_fuzz.py, widened to every mutator: random sequences never break a model
// invariant (§4.3, §4.4), a successful mutator emits exactly one event and a refused one emits none and changes
// nothing.
import { describe, expect, it } from 'vitest';
import { type ChangeEvent, DEFAULT_REF, INHERIT_REF, PARAM_NAMES, type PaletteColor, Project, type RemovedColor } from '../../../src/core/model';

/** mulberry32: small seeded PRNG so failures reproduce. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function checkInvariants(p: Project): void {
  const n = p.cols * p.rows;
  expect(p.levels.length).toBe(n);
  const pal = p.palette;
  expect(pal.size).toBeGreaterThanOrEqual(1);
  const ids = pal.colors.map((c) => c.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(Math.max(...ids)).toBeLessThan(pal.nextId);
  for (let i = 0; i < n; i++) {
    expect(Number.isSafeInteger(p.levels[i]) && p.levels[i] >= 0).toBe(true);
    const f = p.faceRef[i];
    expect(f === DEFAULT_REF || pal.contains(f)).toBe(true);
    const w = p.wallRef[i];
    expect(w === DEFAULT_REF || w === INHERIT_REF || pal.contains(w)).toBe(true);
    // resolution never throws
    p.faceRgb(i);
    p.wallRgb(i);
    p.grooveRgb(i);
  }
  expect(p.grooveRef === DEFAULT_REF || pal.contains(p.grooveRef)).toBe(true);
  expect(p.grooveColorDepthMm).toBeGreaterThanOrEqual(0);
  for (const c of pal.colors) {
    expect(c.rgb.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)).toBe(true);
    expect(c.source === 'imported').toBe(c.importIndex !== undefined);
  }
}

describe('random mutations preserve invariants', () => {
  it('levels only (the Python fuzz test)', () => {
    const r = rng(1234);
    const cols = 6;
    const rows = 4;
    const p = Project.create({ cols, rows });
    const int = (lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1));
    for (let i = 0; i < 2000; i++) {
      const cell = [int(0, cols - 1), int(0, rows - 1)] as const;
      if (r() < 0.5) p.adjustLevel(cell, int(-5, 5));
      else p.setLevel(cell, int(-3, 9));
      expect(p.levels.length).toBe(cols * rows);
      expect(Math.min(...p.levels)).toBeGreaterThanOrEqual(0);
    }
  });

  it('every mutator, including refused calls', () => {
    const r = rng(99);
    const cols = 5;
    const rows = 3;
    const p = Project.create({ cols, rows });
    const events: ChangeEvent[] = [];
    p.subscribe((e) => events.push(e));
    const int = (lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1));
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
    // ids include unknown ones and sentinels so some calls are refused
    const anyRef = (): number => pick([DEFAULT_REF, INHERIT_REF, 999, ...p.palette.colors.map((c) => c.id)]);
    const anyCells = (): [number, number][] =>
      Array.from({ length: int(0, 4) }, () => [int(-1, cols), int(-1, rows)] as [number, number]);
    const ops: (() => unknown)[] = [
      () => p.setLevel(anyCells(), int(-3, 9)),
      () => p.adjustLevel(anyCells(), int(-4, 4)),
      () => p.setFaceRef(anyCells(), anyRef()),
      () => p.setWallRef(anyCells(), anyRef()),
      () => p.setGrooveRef(anyRef()),
      () => p.addColor([int(-10, 300), int(0, 255), int(0, 255)], 'c', r() < 0.5 ? 'builtin' : 'imported', r() < 0.5 ? int(0, 5) : undefined),
      () => p.removeColor(anyRef()),
      () => p.moveColor(anyRef(), int(-2, 15)),
      () => p.setColorRgb(anyRef(), [int(0, 255), int(0, 255), int(0, 255)]),
      () => p.renameColor(anyRef(), 'n'),
      () => p.setColorImport(anyRef(), r() < 0.5 ? undefined : int(-1, 5)),
      () => p.setGrooveColorEnabled(r() < 0.5),
      () => p.setGrooveColorDepth(int(-1, 3) / 2),
      () => p.setParameter(pick(PARAM_NAMES), int(-1, 12) / 2),
      () => p.setName(`n${int(0, 9)}`),
    ];
    let refused = 0;
    // the last removal, restored now and then so restoreColor is fuzzed too
    let removed: { color: PaletteColor; position: number } | null = null;
    for (let i = 0; i < 3000; i++) {
      const before = JSON.stringify(stateOf(p));
      events.length = 0;
      try {
        if (removed && r() < 0.1) {
          const { color, position } = removed;
          removed = null;
          p.restoreColor(color, position);
        } else {
          const result = pick(ops)();
          if (result && typeof result === 'object' && 'grooveWasRef' in result) removed = result as RemovedColor;
        }
        expect(events).toHaveLength(1);
      } catch (e) {
        if (!(e instanceof Error) || e.name !== 'ValidationError') throw e;
        refused++;
        expect(events).toHaveLength(0);
        expect(JSON.stringify(stateOf(p))).toBe(before);
      }
      checkInvariants(p);
    }
    expect(refused).toBeGreaterThan(100); // the sequence really exercised the refusals
  });
});

function stateOf(p: Project): unknown {
  const s = p.toState();
  return { ...s, levels: [...s.levels], faceRef: [...s.faceRef], wallRef: [...s.wallRef], palette: [s.palette.colors, s.palette.nextId] };
}
