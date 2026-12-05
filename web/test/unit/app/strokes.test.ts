// Viewport gestures → edits (DESIGN.md §6.2, §6.3; PLAN.md D10, D12, D34, D35), with a fake view: the hex under
// the pointer is given, and box select gets the projected centres from a fixed list. Ports the behaviour of
// tests/ui/test_click_edit.py, test_drag_stroke.py and test_selection.py that does not need VTK.
import { describe, expect, it } from 'vitest';
import { type BoxView, StrokeInput } from '../../../src/app/strokes';
import type { ProjectedPoint } from '../../../src/core/editing';
import { DEFAULT_REF, INHERIT_REF, hexId } from '../../../src/core/model';
import type { ToolButton, ToolPointer } from '../../../src/view/controls';
import { makeStore } from './helpers';

class FakeView implements BoxView {
  band: [number, number, number, number] | null = null;
  bandShown = 0;
  constructor(public points: ProjectedPoint[] = []) {}
  projectCentroids(): ProjectedPoint[] {
    return this.points;
  }
  showBand(x0: number, y0: number, x1: number, y1: number): void {
    this.band = [x0, y0, x1, y1];
    this.bandShown++;
  }
  hideBand(): void {
    this.band = null;
  }
}

const at = (hexId: number | null, x = 0, y = 0, button: ToolButton = 'primary'): ToolPointer => ({ clientX: x, clientY: y, hexId, button });

function setup() {
  const h = makeStore();
  const view = new FakeView();
  const input = new StrokeInput(h.store, view);
  const rows = h.store.project.value.rows;
  const id = (c: number, r: number) => hexId(c, r, rows);
  return { ...h, view, input, id };
}

describe('raise / lower (§6.2)', () => {
  it('a click raises the hex at once; a right click lowers it, clamped at 0', () => {
    const { store, input, id } = setup();
    input.press(at(id(2, 3)));
    expect(store.project.value.levelAt(2, 3)).toBe(1);
    input.release(at(id(2, 3)));
    input.press(at(id(2, 3), 0, 0, 'secondary'));
    input.release(at(id(2, 3), 0, 0, 'secondary'));
    input.press(at(id(2, 3), 0, 0, 'secondary'));
    input.release(at(id(2, 3), 0, 0, 'secondary'));
    expect(store.project.value.levelAt(2, 3)).toBe(0);
    // The clamped lower changed nothing, so it recorded nothing (D15).
    expect(store.history.count).toBe(2);
  });

  it('a drag edits each hex once, the first time it is entered, as one undo step', () => {
    const { store, input, id } = setup();
    input.press(at(id(0, 0)));
    for (const k of [id(0, 0), id(1, 0), id(1, 0), id(0, 0), id(2, 0), null, id(2, 0)]) input.drag(at(k));
    input.release(at(id(2, 0)));
    expect([0, 1, 2].map((c) => store.project.value.levelAt(c, 0))).toEqual([1, 1, 1]);
    expect(store.history.count).toBe(1);
    expect(store.undoLabel.value).toBe('Raise');
    store.undo();
    expect([0, 1, 2].map((c) => store.project.value.levelAt(c, 0))).toEqual([0, 0, 0]);
  });

  it('D12: a press that misses the model still starts the stroke', () => {
    const { store, input, id } = setup();
    input.press(at(null));
    input.drag(at(id(4, 4)));
    input.release(at(id(4, 4)));
    expect(store.project.value.levelAt(4, 4)).toBe(1);
    expect(store.history.count).toBe(1);
  });

  it('a gesture that touches no hex records no step', () => {
    const { store, input } = setup();
    input.press(at(null));
    input.drag(at(null));
    input.release(at(null));
    expect(store.history.count).toBe(0);
    expect(store.dirty.value).toBe(false);
  });

  it('D35: undo during a stroke is ignored', () => {
    const { store, input, id } = setup();
    input.press(at(id(1, 1)));
    store.undo();
    expect(store.project.value.levelAt(1, 1)).toBe(1);
    expect(store.canUndo.value).toBe(false);
    input.release(at(id(1, 1)));
    expect(store.canUndo.value).toBe(true);
  });

  it('the hover readout follows the pointer through the stroke and shows the new level (D20)', () => {
    const { store, input, id } = setup();
    input.press(at(id(3, 3)));
    expect(store.hoverText.value).toBe('Hover: (3, 3) · level 1');
    input.drag(at(id(3, 4)));
    expect(store.hoverText.value).toBe('Hover: (3, 4) · level 1');
    input.release(at(null));
    expect(store.hoverText.value).toBe('Hover: —');
  });
});

describe('paint (§6.2)', () => {
  it('left paints the face with the active color, right resets it to DEFAULT', () => {
    const { store, input, id } = setup();
    const red = store.paletteColors.value[2].id;
    store.clickPaletteRow(red);
    input.press(at(id(1, 2)));
    input.release(at(id(1, 2)));
    expect(store.project.value.faceRefAt(1, 2)).toBe(red);
    input.press(at(id(1, 2), 0, 0, 'secondary'));
    input.release(at(id(1, 2), 0, 0, 'secondary'));
    expect(store.project.value.faceRefAt(1, 2)).toBe(DEFAULT_REF);
  });

  it('with Paint walls on, left paints the wall and right clears it to INHERIT', () => {
    const { store, input, id } = setup();
    const c = store.paletteColors.value[3].id;
    store.clickPaletteRow(c);
    store.setPaintWalls(true);
    input.press(at(id(0, 1)));
    input.release(at(id(0, 1)));
    expect(store.project.value.wallRefAt(0, 1)).toBe(c);
    expect(store.project.value.faceRefAt(0, 1)).toBe(DEFAULT_REF);
    input.press(at(id(0, 1), 0, 0, 'secondary'));
    input.release(at(id(0, 1), 0, 0, 'secondary'));
    expect(store.project.value.wallRefAt(0, 1)).toBe(INHERIT_REF);
  });

  it('the color at palette position 0 paints DEFAULT, not its id', () => {
    const { store, input, id } = setup();
    const first = store.paletteColors.value[0].id;
    store.clickPaletteRow(store.paletteColors.value[1].id);
    input.press(at(id(0, 0)));
    input.release(at(id(0, 0)));
    store.clickPaletteRow(first);
    expect(store.activeRef.value).toBe(DEFAULT_REF);
    input.press(at(id(0, 0)));
    input.release(at(id(0, 0)));
    expect(store.project.value.faceRefAt(0, 0)).toBe(DEFAULT_REF);
  });

  it('D34: tool, target and color are fixed at press for the whole stroke', () => {
    const { store, input, id } = setup();
    const a = store.paletteColors.value[2].id;
    const b = store.paletteColors.value[4].id;
    store.clickPaletteRow(a);
    input.press(at(id(0, 0)));
    store.clickPaletteRow(b);
    store.setPaintWalls(true);
    store.setTool('raise');
    input.drag(at(id(1, 0)));
    input.release(at(id(1, 0)));
    expect(store.project.value.faceRefAt(0, 0)).toBe(a);
    expect(store.project.value.faceRefAt(1, 0)).toBe(a);
    expect(store.project.value.wallRefAt(1, 0)).toBe(INHERIT_REF);
    expect(store.project.value.levelAt(1, 0)).toBe(0);
    expect(store.history.count).toBe(1);
  });
});

describe('select (§6.3)', () => {
  function grid(store: ReturnType<typeof setup>['store']): ProjectedPoint[] {
    // Hex (c, r) projects to (10c, 10r); the last one is behind the camera.
    const p = store.project.value;
    const out: ProjectedPoint[] = [];
    for (let c = 0; c < p.cols; c++) for (let r = 0; r < p.rows; r++) out.push({ hexId: hexId(c, r, p.rows), x: 10 * c, y: 10 * r, behind: c === 7 && r === 7 });
    return out;
  }

  it('a click adds the hex under the pointer at release; a right click removes it', () => {
    const { store, input, id } = setup();
    store.setTool('select');
    input.press(at(id(2, 2), 100, 100));
    input.drag(at(id(2, 2), 102, 101));
    input.release(at(id(2, 2), 103, 102));
    expect(store.selection.values()).toEqual([id(2, 2)]);
    input.press(at(id(2, 2), 100, 100, 'secondary'));
    input.release(at(id(2, 2), 100, 100, 'secondary'));
    expect(store.selection.values()).toEqual([]);
    // Selecting never touches the undo stack.
    expect(store.history.count).toBe(0);
  });

  it('a press that moves more than 4 px is a box: the band is drawn and the centres inside are added, edges included', () => {
    const { store, input, view, id } = setup();
    view.points = grid(store);
    store.setTool('select');
    input.press(at(null, 10, 10));
    input.drag(at(null, 14, 14));
    expect(view.bandShown).toBe(0);
    input.drag(at(null, 30, 25));
    expect(view.band).toEqual([10, 10, 30, 25]);
    input.release(at(null, 30, 20));
    expect(view.band).toBeNull();
    expect(store.selection.values()).toEqual([id(1, 1), id(1, 2), id(2, 1), id(2, 2), id(3, 1), id(3, 2)].sort((a, b) => a - b));
  });

  it('a right-button box removes; corners in any order; centres behind the camera are skipped', () => {
    const { store, input, view, id } = setup();
    view.points = grid(store);
    store.setTool('select');
    input.press(at(null, 80, 80));
    input.release(at(null, 80, 80));
    input.press(at(null, 80, 80));
    input.drag(at(null, 0, 0));
    input.release(at(null, 0, 0));
    expect(store.selection.has(id(7, 7))).toBe(false);
    expect(store.selection.size).toBe(63);
    input.press(at(null, 25, 25, 'secondary'));
    input.drag(at(null, 0, 0, 'secondary'));
    input.release(at(null, 0, 0, 'secondary'));
    expect(store.selection.size).toBe(63 - 9);
  });

  it('leaving the Select tool clears the selection (§6.2)', () => {
    const { store, input, id } = setup();
    store.setTool('select');
    input.press(at(id(0, 0)));
    input.release(at(id(0, 0)));
    expect(store.selectionCount.value).toBe(1);
    store.setTool('paint');
    expect(store.selectionCount.value).toBe(0);
  });

  it('switching away from Select (keys 1/2) while a click is held drops the click: nothing is selected (§6.2)', () => {
    const { store, input, id } = setup();
    store.setTool('select');
    input.press(at(id(3, 3)));
    store.setTool('raise');
    expect(store.strokes.active).toBe(false);
    input.release(at(id(3, 3)));
    expect(store.selection.size).toBe(0);
    // Nothing was raised either: the gesture began as a Select one (D34).
    expect(store.project.value.levelAt(3, 3)).toBe(0);
    expect(store.history.count).toBe(0);
  });

  it('switching away from Select during a box drag drops the box and hides the band', () => {
    const { store, input, view } = setup();
    view.points = grid(store);
    store.setTool('select');
    input.press(at(null, 10, 10));
    input.drag(at(null, 30, 25));
    expect(view.band).not.toBeNull();
    store.setTool('paint');
    input.drag(at(null, 40, 40));
    expect(view.band).toBeNull();
    input.release(at(null, 40, 40));
    expect(store.selection.size).toBe(0);
  });

  it('switching tool during a Raise stroke keeps the stroke to its release (D34)', () => {
    const { store, input, id } = setup();
    input.press(at(id(0, 0)));
    store.setTool('paint');
    input.drag(at(id(1, 0)));
    input.release(at(id(1, 0)));
    expect([store.project.value.levelAt(0, 0), store.project.value.levelAt(1, 0)]).toEqual([1, 1]);
    expect(store.history.count).toBe(1);
  });
});
