// Port of tests/model/test_mutators.py and the project-level parts of test_palette.py, plus: every mutator emits
// exactly one event, a refused change emits nothing and changes nothing, removeColor/restoreColor round-trip,
// setColorImport, the groove settings (PLAN.md D4) and setName / METADATA (PLAN.md D5).
import { describe, expect, it } from 'vitest';
import {
  type ChangeEvent,
  DEFAULT_REF,
  INHERIT_REF,
  Project,
  ValidationError,
} from '../../../src/core/model';

const make = (): Project => Project.create({ cols: 5, rows: 5 });

function recording(p: Project): ChangeEvent[] {
  const events: ChangeEvent[] = [];
  p.subscribe((e) => events.push(e));
  return events;
}

describe('levels', () => {
  it('adjustLevel clamps at zero', () => {
    const p = make();
    p.adjustLevel([0, 0], -5);
    expect(p.levelAt(0, 0)).toBe(0);
  });

  it('adjustLevel raises and lowers', () => {
    const p = make();
    p.adjustLevel([1, 2], 3);
    expect(p.levelAt(1, 2)).toBe(3);
    p.adjustLevel([1, 2], -1);
    expect(p.levelAt(1, 2)).toBe(2);
  });

  it('setLevel updates exactly those cells', () => {
    const p = make();
    const cells = [[0, 0], [4, 4], [2, 3]] as const;
    p.setLevel(cells, 7);
    const touched = new Set(cells.map(([c, r]) => p.hexIdAt(c, r)));
    for (let id = 0; id < p.hexCount; id++) expect(p.level(id)).toBe(touched.has(id) ? 7 : 0);
  });

  it('setLevel clamps negative values to zero', () => {
    const p = make();
    p.setLevel([0, 0], -3);
    expect(p.levelAt(0, 0)).toBe(0);
  });

  it('a duplicated cell is adjusted once', () => {
    const p = make();
    p.adjustLevel([[1, 1], [1, 1], [1, 1]], 2);
    expect(p.levelAt(1, 1)).toBe(2);
  });

  it('refuses non-integer levels and deltas, and overflow past safe integers, changing nothing', () => {
    const p = make();
    const events = recording(p);
    expect(() => p.setLevel([0, 0], 1.5)).toThrow(ValidationError);
    expect(() => p.setLevel([0, 0], NaN)).toThrow(ValidationError);
    expect(() => p.setLevel([0, 0], 2 ** 53)).toThrow(ValidationError);
    expect(() => p.adjustLevel([0, 0], 0.5)).toThrow(ValidationError);
    p.setLevel([0, 1], Number.MAX_SAFE_INTEGER - 1);
    events.length = 0;
    expect(() => p.adjustLevel([[0, 0], [0, 1]], 5)).toThrow(/safe integer/);
    expect(p.levelAt(0, 0)).toBe(0); // the first cell was not written either
    expect(p.levelAt(0, 1)).toBe(Number.MAX_SAFE_INTEGER - 1);
    expect(events).toEqual([]);
  });

  it('single cell and collection are equivalent', () => {
    const p1 = make();
    const p2 = make();
    p1.setLevel([3, 3], 5);
    p2.setLevel([[3, 3]], 5);
    expect(p1.levels).toEqual(p2.levels);
  });

  it('out-of-bounds cells are refused, never wrapped', () => {
    const p = make();
    const events = recording(p);
    expect(() => p.setLevel([5, 0], 1)).toThrow(ValidationError);
    expect(() => p.setLevel([-1, 0], 1)).toThrow(ValidationError);
    expect(() => p.setLevel([[0, 0], [0, -1]], 1)).toThrow(ValidationError);
    expect(p.levelAt(0, 0)).toBe(0);
    expect(events).toEqual([]);
  });
});

describe('paint', () => {
  it('setFaceRef changes only colors', () => {
    const p = make();
    const before = p.levels.slice();
    const c = p.addColor([10, 20, 30], 'Test');
    p.setFaceRef([[0, 0], [1, 1]], c.id);
    expect(p.faceRgb(p.hexIdAt(0, 0))).toEqual([10, 20, 30]);
    expect(p.faceRgb(p.hexIdAt(1, 1))).toEqual([10, 20, 30]);
    expect(p.levels).toEqual(before);
  });

  it('validates references: unknown ids and INHERIT on faces / groove are refused', () => {
    const p = make();
    const events = recording(p);
    expect(() => p.setFaceRef([0, 0], 9999)).toThrow(ValidationError);
    expect(() => p.setFaceRef([0, 0], INHERIT_REF)).toThrow(ValidationError);
    expect(() => p.setFaceRef([0, 0], 1.5)).toThrow(ValidationError);
    expect(() => p.setWallRef([0, 0], 9999)).toThrow(ValidationError);
    expect(() => p.setWallRef([0, 0], -2)).toThrow(ValidationError);
    expect(() => p.setGrooveRef(INHERIT_REF)).toThrow(ValidationError);
    expect(() => p.setGrooveRef(9999)).toThrow(ValidationError);
    expect(events).toEqual([]);
    p.setWallRef([0, 0], INHERIT_REF);
    p.setWallRef([0, 0], DEFAULT_REF);
    p.setWallRef([0, 0], 3);
    p.setFaceRef([0, 0], DEFAULT_REF);
    p.setGrooveRef(DEFAULT_REF);
    expect(events).toHaveLength(5);
  });

  it('a removed id is no longer a valid reference', () => {
    const p = make();
    p.removeColor(4);
    expect(() => p.setFaceRef([0, 0], 4)).toThrow(ValidationError);
  });
});

describe('palette mutators', () => {
  it('setColorRgb repaints every referencing hex', () => {
    const p = Project.create({ cols: 3, rows: 3 });
    const c = p.addColor([1, 1, 1], 'X');
    p.setFaceRef([[0, 0], [2, 2]], c.id);
    p.setColorRgb(c.id, [9, 8, 7]);
    expect(p.faceRgb(p.hexIdAt(0, 0))).toEqual([9, 8, 7]);
    expect(p.faceRgb(p.hexIdAt(2, 2))).toEqual([9, 8, 7]);
  });

  it('removeColor sends face, wall and groove references to DEFAULT', () => {
    const p = Project.create({ cols: 2, rows: 2 });
    const c = p.addColor([1, 2, 3], 'X');
    p.setFaceRef([0, 0], c.id);
    p.setWallRef([1, 1], c.id);
    p.setGrooveRef(c.id);
    const removed = p.removeColor(c.id);
    expect(p.faceRefAt(0, 0)).toBe(DEFAULT_REF);
    expect(p.wallRefAt(1, 1)).toBe(DEFAULT_REF);
    expect(p.grooveRef).toBe(DEFAULT_REF);
    expect(removed).toEqual({ color: c, position: 10, faceHexIds: [0], wallHexIds: [3], grooveWasRef: true });
  });

  it('removing the groove color falls back to DEFAULT', () => {
    const p = Project.create({ cols: 2, rows: 2 });
    p.removeColor(p.grooveRef);
    expect(p.grooveRef).toBe(DEFAULT_REF);
  });

  it('removeColor refuses the last color and unknown ids, changing nothing', () => {
    const p = Project.create({ cols: 2, rows: 2 });
    for (const c of p.palette.colors.slice(1)) p.removeColor(c.id);
    expect(p.palette.size).toBe(1);
    p.setFaceRef([0, 0], 1);
    const events = recording(p);
    expect(() => p.removeColor(1)).toThrow(/last/);
    expect(p.faceRefAt(0, 0)).toBe(1); // the Python model rewrote references before refusing; this one does not
    expect(() => p.removeColor(99)).toThrow(ValidationError);
    expect(events).toEqual([]);
  });

  it('restoreColor undoes removeColor exactly: id, position, references', () => {
    const p = Project.create({ cols: 3, rows: 3 });
    p.setFaceRef([[0, 0], [1, 2]], 6);
    p.setWallRef([[2, 2], [0, 1]], 6);
    p.setWallRef([1, 1], INHERIT_REF);
    p.setGrooveRef(6);
    const before = p.toState();
    const removed = p.removeColor(6);
    expect(removed.position).toBe(5);
    expect(removed.faceHexIds).toEqual([0, 5]);
    expect(removed.wallHexIds).toEqual([1, 8]);
    const events = recording(p);
    p.restoreColor(removed.color, removed.position, removed);
    expect(events).toEqual([{ kind: 'COLORS', cells: [] }]);
    expect(p.toState()).toEqual(before);
    // redo removes the same things again
    expect(p.removeColor(6)).toEqual(removed);
  });

  it('restoreColor re-inserts an added color with the same id (redo of AddColor)', () => {
    const p = make();
    const c = p.addColor([5, 5, 5], 'Added', 'imported', 4);
    const { position } = p.removeColor(c.id);
    p.restoreColor(c, position);
    expect(p.palette.byId(c.id)).toEqual(c);
    expect(p.palette.indexOf(c.id)).toBe(10);
    expect(p.addColor([6, 6, 6], 'Next').id).toBe(c.id + 1); // never reused
  });

  it('restoreColor refuses an id that is present or hex ids out of range, changing nothing', () => {
    const p = make();
    const events = recording(p);
    expect(() => p.restoreColor(p.palette.byId(3), 0)).toThrow(/already/);
    const removed = p.removeColor(3);
    events.length = 0;
    expect(() => p.restoreColor(removed.color, 0, { faceHexIds: [25], wallHexIds: [], grooveWasRef: false })).toThrow(ValidationError);
    expect(p.palette.contains(3)).toBe(false);
    expect(events).toEqual([]);
  });

  it('renameColor and moveColor', () => {
    const p = make();
    p.renameColor(3, 'Pale');
    expect(p.palette.byId(3).name).toBe('Pale');
    p.moveColor(3, 0);
    expect(p.palette.defaultColor().id).toBe(3);
    expect(p.faceRgb(0)).toEqual([200, 200, 200]);
  });

  it('setColorImport pins and unpins (PLAN.md D14, D24)', () => {
    const p = make();
    p.setColorImport(7, 3);
    expect(p.palette.byId(7)).toMatchObject({ source: 'imported', importIndex: 3 });
    p.setColorImport(7, undefined);
    expect(p.palette.byId(7).source).toBe('builtin');
    expect(p.palette.byId(7).importIndex).toBeUndefined();
    expect(() => p.setColorImport(7, -1)).toThrow(ValidationError);
    expect(() => p.setColorImport(99, 0)).toThrow(ValidationError);
  });

  it('addColor returns the entry with source and import index', () => {
    const p = make();
    const c = p.addColor([1, 2, 3], 'Extruder 1', 'imported', 0);
    expect(c).toEqual({ id: 11, rgb: [1, 2, 3], name: 'Extruder 1', source: 'imported', importIndex: 0 });
  });
});

describe('groove settings (PLAN.md D4)', () => {
  it('set the groove reference', () => {
    const p = Project.create({ cols: 2, rows: 2 });
    const c = p.addColor([12, 34, 56], 'Groove');
    p.setGrooveRef(c.id);
    expect(p.grooveRgb(0)).toEqual([12, 34, 56]);
  });

  it('enable and depth', () => {
    const p = Project.create({ cols: 2, rows: 2 });
    p.setGrooveColorEnabled(false);
    expect(p.grooveColorEnabled).toBe(false);
    p.setGrooveColorDepth(0.0);
    expect(p.grooveColorDepthMm).toBe(0);
    p.setGrooveColorDepth(1.25);
    expect(p.grooveColorDepthMm).toBe(1.25);
    p.setGrooveColorDepth(500); // no upper limit (§5.5)
    expect(p.grooveColorDepthMm).toBe(500);
  });

  it('depth must be finite and >= 0; enabled must be a boolean', () => {
    const p = Project.create({ cols: 2, rows: 2 });
    const events = recording(p);
    expect(() => p.setGrooveColorDepth(-0.1)).toThrow(ValidationError);
    expect(() => p.setGrooveColorDepth(NaN)).toThrow(ValidationError);
    expect(() => p.setGrooveColorDepth(Infinity)).toThrow(ValidationError);
    expect(() => p.setGrooveColorEnabled('false' as unknown as boolean)).toThrow(ValidationError);
    expect(p.grooveColorDepthMm).toBe(0.5);
    expect(p.grooveColorEnabled).toBe(true);
    expect(events).toEqual([]);
  });
});

describe('parameters', () => {
  it('a valid change', () => {
    const p = make();
    p.setParameter('hex_width_mm', 12.0);
    expect(p.params.hex_width_mm).toBe(12);
  });

  it('an invalid change leaves the state unchanged and emits nothing', () => {
    const p = make();
    const before = p.params;
    const events = recording(p);
    expect(() => p.setParameter('groove_depth_mm', 999)).toThrow(ValidationError);
    expect(() => p.setParameter('nonexistent_mm', 1)).toThrow(ValidationError);
    expect(() => p.setParameter('hex_height_mm', NaN)).toThrow(ValidationError);
    expect(p.params).toBe(before);
    expect(p.params.groove_depth_mm).toBe(0.4);
    expect(events).toEqual([]);
  });
});

describe('name (PLAN.md D5)', () => {
  it('setName renames and emits METADATA', () => {
    const p = make();
    const events = recording(p);
    p.setName('Castle');
    expect(p.name).toBe('Castle');
    expect(events).toEqual([{ kind: 'METADATA' }]);
    expect(() => p.setName(null as unknown as string)).toThrow(ValidationError);
    expect(p.name).toBe('Castle');
  });
});

describe('events (§3.1)', () => {
  it('LEVELS carries the cells', () => {
    const p = make();
    const events = recording(p);
    p.setLevel([[0, 0], [1, 1]], 4);
    expect(events).toEqual([{ kind: 'LEVELS', cells: [[0, 0], [1, 1]] }]);
  });

  it('cells are deduplicated in first-seen order', () => {
    const p = make();
    const events = recording(p);
    p.adjustLevel([[2, 2], [0, 1], [2, 2]], 1);
    expect(events[0]).toEqual({ kind: 'LEVELS', cells: [[2, 2], [0, 1]] });
  });

  it('COLORS carries the painted cells', () => {
    const p = make();
    const events = recording(p);
    p.setFaceRef([2, 2], DEFAULT_REF);
    p.setWallRef([[1, 0], [0, 1]], 3);
    expect(events).toEqual([
      { kind: 'COLORS', cells: [[2, 2]] },
      { kind: 'COLORS', cells: [[1, 0], [0, 1]] },
    ]);
  });

  it('palette edits emit a global COLORS (empty cells)', () => {
    const p = make();
    const events = recording(p);
    const c = p.addColor([9, 9, 9], 'Groove');
    p.setGrooveRef(c.id);
    expect(events.at(-1)).toEqual({ kind: 'COLORS', cells: [] });
    expect(p.grooveRgb(0)).toEqual([9, 9, 9]);
  });

  it('PARAMETERS carries the parameter name', () => {
    const p = make();
    const events = recording(p);
    p.setParameter('hex_width_mm', 9.0);
    expect(events).toEqual([{ kind: 'PARAMETERS', name: 'hex_width_mm' }]);
  });

  it('every mutator emits exactly one event of the right kind', () => {
    const cases: [string, ChangeEvent['kind'], (p: Project) => unknown][] = [
      ['setLevel', 'LEVELS', (p) => p.setLevel([0, 0], 1)],
      ['setLevel no-op', 'LEVELS', (p) => p.setLevel([0, 0], 0)],
      ['setLevel no cells', 'LEVELS', (p) => p.setLevel([], 1)],
      ['adjustLevel', 'LEVELS', (p) => p.adjustLevel([[0, 0], [1, 1]], 1)],
      ['adjustLevel clamped no-op', 'LEVELS', (p) => p.adjustLevel([0, 0], -1)],
      ['setFaceRef', 'COLORS', (p) => p.setFaceRef([0, 0], 2)],
      ['setWallRef', 'COLORS', (p) => p.setWallRef([0, 0], INHERIT_REF)],
      ['addColor', 'COLORS', (p) => p.addColor([1, 2, 3], 'X')],
      ['removeColor', 'COLORS', (p) => p.removeColor(2)],
      ['restoreColor', 'COLORS', (p) => p.restoreColor({ id: 50, rgb: [1, 1, 1], name: 'R', source: 'builtin' }, 0)],
      ['setColorRgb', 'COLORS', (p) => p.setColorRgb(1, [0, 0, 0])],
      ['renameColor', 'COLORS', (p) => p.renameColor(1, 'Y')],
      ['moveColor', 'COLORS', (p) => p.moveColor(1, 3)],
      ['setColorImport', 'COLORS', (p) => p.setColorImport(1, 0)],
      ['setGrooveRef', 'COLORS', (p) => p.setGrooveRef(3)],
      ['setGrooveColorEnabled', 'COLORS', (p) => p.setGrooveColorEnabled(false)],
      ['setGrooveColorDepth', 'COLORS', (p) => p.setGrooveColorDepth(1)],
      ['setParameter', 'PARAMETERS', (p) => p.setParameter('hex_height_mm', 4)],
      ['setName', 'METADATA', (p) => p.setName('N')],
    ];
    for (const [label, kind, mutate] of cases) {
      const p = make();
      const events = recording(p);
      mutate(p);
      expect(events.map((e) => e.kind), label).toEqual([kind]);
      expect(Object.isFrozen(events[0]), label).toBe(true);
    }
  });

  it('unsubscribe stops events (both forms)', () => {
    const p = make();
    const events: ChangeEvent[] = [];
    const listener = (e: ChangeEvent): void => void events.push(e);
    const unsubscribe = p.subscribe(listener);
    p.setLevel([0, 0], 1);
    unsubscribe();
    p.setLevel([0, 0], 2);
    expect(events).toHaveLength(1);
    p.subscribe(listener);
    p.subscribe(listener); // subscribing twice is one subscription
    p.setLevel([0, 0], 3);
    expect(events).toHaveLength(2);
    p.unsubscribe(listener);
    p.setLevel([0, 0], 4);
    expect(events).toHaveLength(2);
  });

  it('a listener may unsubscribe while being called; the others still run', () => {
    const p = make();
    const calls: string[] = [];
    const off = p.subscribe(() => {
      calls.push('a');
      off();
    });
    p.subscribe(() => calls.push('b'));
    p.setLevel([0, 0], 1);
    p.setLevel([0, 0], 2);
    expect(calls).toEqual(['a', 'b', 'b']);
  });

  it('listeners see the state after the change', () => {
    const p = make();
    let seen = -1;
    p.subscribe(() => (seen = p.levelAt(1, 1)));
    p.adjustLevel([1, 1], 3);
    expect(seen).toBe(3);
  });
});
