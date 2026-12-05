// Port of the selection parts of tests/editing/test_selection_stroke.py and tests/ui/test_selection.py
// (cells_in_rect), plus: hex-id selection, change notifications, skipping centres behind the camera (§6.3),
// the 4 px drag threshold, and the group operations (one command each, no-op when empty; D6, D15, D32).
import { describe, expect, it } from 'vitest';
import {
  DRAG_THRESHOLD_PX,
  type ProjectedPoint,
  Selection,
  UndoStack,
  boxSelect,
  isDrag,
  lowerSelection,
  paintSelection,
  raiseSelection,
  setSelectionLevel,
} from '../../../src/core/editing';
import { DEFAULT_REF, INHERIT_REF, Project, ValidationError, hexId } from '../../../src/core/model';

describe('Selection', () => {
  it('set, add, toggle, remove, clear (test_single_multi_and_box_selection)', () => {
    const sel = new Selection();
    sel.set(7);
    expect(sel.values()).toEqual([7]);
    sel.add([14, 21]);
    expect(sel.values()).toEqual([7, 14, 21]);
    sel.toggle(14);
    expect(sel.values()).toEqual([7, 21]);
    sel.toggle(28);
    expect(sel.values()).toEqual([7, 21, 28]);
    sel.set([0, 1, 6, 7]);
    expect(sel.values()).toEqual([0, 1, 6, 7]);
    sel.remove([1, 99]);
    expect(sel.values()).toEqual([0, 6, 7]);
    expect(sel.has(6)).toBe(true);
    expect(sel.size).toBe(3);
    sel.clear();
    expect(sel.values()).toEqual([]);
  });

  it('values() is sorted and duplicates collapse', () => {
    const sel = new Selection();
    sel.add([5, 2, 5, 9, 2]);
    expect(sel.values()).toEqual([2, 5, 9]);
  });

  it('notifies only on real changes and reports them', () => {
    const sel = new Selection();
    let n = 0;
    const off = sel.subscribe(() => n++);
    expect(sel.add(3)).toBe(true);
    expect(sel.add(3)).toBe(false);
    expect(sel.remove(4)).toBe(false);
    expect(sel.set([3])).toBe(false);
    expect(sel.set([4])).toBe(true);
    expect(sel.clear()).toBe(true);
    expect(sel.clear()).toBe(false);
    expect(n).toBe(3);
    off();
    sel.add(1);
    expect(n).toBe(3);
  });

  it('refuses ids that are not integers >= 0', () => {
    const sel = new Selection();
    expect(() => sel.add(-1)).toThrow(ValidationError);
    expect(() => sel.add([1.5])).toThrow(ValidationError);
    expect(sel.size).toBe(0);
  });
});

describe('boxSelect (cells_in_rect)', () => {
  const pts = (xy: [number, number][], behind: number[] = []): ProjectedPoint[] =>
    xy.map(([x, y], i) => ({ hexId: i, x, y, behind: behind.includes(i) }));

  it('encloses the expected points, edges included', () => {
    const p = pts([[0, 0], [5, 5], [10, 10], [20, 20]]);
    expect(boxSelect(p, { x: 0, y: 0 }, { x: 10, y: 10 })).toEqual([0, 1, 2]);
  });

  it('normalises corners given in any order', () => {
    const p = pts([[0, 0], [5, 5], [10, 10], [20, 20]]);
    expect(boxSelect(p, { x: 10, y: 10 }, { x: 0, y: 0 })).toEqual([0, 1, 2]);
    expect(boxSelect(p, { x: 10, y: 0 }, { x: 0, y: 10 })).toEqual([0, 1, 2]);
  });

  it('empty input and a box that misses everything', () => {
    expect(boxSelect([], { x: 0, y: 0 }, { x: 10, y: 10 })).toEqual([]);
    expect(boxSelect(pts([[50, 50]]), { x: 0, y: 0 }, { x: 10, y: 10 })).toEqual([]);
  });

  it('skips centres behind the camera', () => {
    const p = pts([[1, 1], [2, 2]], [1]);
    expect(boxSelect(p, { x: 0, y: 0 }, { x: 10, y: 10 })).toEqual([0]);
  });
});

describe('isDrag', () => {
  it('moves of more than 4 px on either axis are drags', () => {
    expect(DRAG_THRESHOLD_PX).toBe(4);
    expect(isDrag(4, 4)).toBe(false);
    expect(isDrag(-4, 0)).toBe(false);
    expect(isDrag(5, 0)).toBe(true);
    expect(isDrag(0, -4.5)).toBe(true);
  });
});

describe('group operations (test_selection_stroke.py)', () => {
  function make() {
    const project = Project.create({ cols: 6, rows: 6 });
    return { project, history: new UndoStack(), selection: new Selection() };
  }
  const id = (c: number, r: number) => hexId(c, r, 6);

  it('setSelectionLevel applies to the whole selection in one command', () => {
    const ctx = make();
    ctx.selection.set([id(0, 0), id(1, 0), id(2, 0)]);
    expect(setSelectionLevel(ctx, 3)).toBe(true);
    expect(ctx.history.count).toBe(1);
    for (const col of [0, 1, 2]) expect(ctx.project.levelAt(col, 0)).toBe(3);
    ctx.history.undo();
    for (const col of [0, 1, 2]) expect(ctx.project.levelAt(col, 0)).toBe(0);
  });

  it('raise and paint the selection', () => {
    const ctx = make();
    ctx.selection.set([id(0, 0), id(1, 1)]);
    const cid = ctx.project.addColor([4, 5, 6], 'Paint').id;
    raiseSelection(ctx);
    raiseSelection(ctx);
    paintSelection(ctx, cid, false);
    expect(ctx.history.count).toBe(3);
    expect(ctx.project.levelAt(0, 0)).toBe(2);
    expect(ctx.project.faceRgb(id(1, 1))).toEqual([4, 5, 6]);
    lowerSelection(ctx);
    expect(ctx.project.levelAt(0, 0)).toBe(1);
  });

  it('operations on an empty selection push nothing', () => {
    const ctx = make();
    const cid = ctx.project.addColor([1, 1, 1], 'Paint').id;
    expect(raiseSelection(ctx)).toBe(false);
    expect(lowerSelection(ctx)).toBe(false);
    expect(setSelectionLevel(ctx, 2)).toBe(false);
    expect(paintSelection(ctx, cid, false)).toBe(false);
    expect(ctx.history.count).toBe(0);
  });

  it('operations that change nothing push nothing (D15)', () => {
    const ctx = make();
    ctx.selection.set([id(0, 0)]);
    expect(lowerSelection(ctx)).toBe(false);
    expect(setSelectionLevel(ctx, 0)).toBe(false);
    expect(paintSelection(ctx, DEFAULT_REF, false)).toBe(false);
    expect(ctx.history.isClean()).toBe(true);
  });

  it('paint selection honours "Paint walls" (D6)', () => {
    const ctx = make();
    ctx.selection.set([id(2, 2), id(3, 3)]);
    const cid = ctx.project.addColor([7, 7, 7], 'Wall').id;
    paintSelection(ctx, cid, true);
    expect(ctx.project.wallRefAt(2, 2)).toBe(cid);
    expect(ctx.project.faceRefAt(2, 2)).toBe(DEFAULT_REF);
    expect(ctx.history.undoLabel).toBe('Paint walls on 2 hexes');
    expect(() => paintSelection(ctx, INHERIT_REF, true)).toThrow(ValidationError);
  });

  it('Set level accepts integers 0..9999 only (D32)', () => {
    const ctx = make();
    ctx.selection.set([id(0, 0)]);
    expect(setSelectionLevel(ctx, 9999)).toBe(true);
    expect(ctx.project.levelAt(0, 0)).toBe(9999);
    expect(() => setSelectionLevel(ctx, 10000)).toThrow(ValidationError);
    expect(() => setSelectionLevel(ctx, -1)).toThrow(ValidationError);
    expect(() => setSelectionLevel(ctx, 2.5)).toThrow(ValidationError);
  });
});
