// Port of the stroke parts of tests/editing/test_selection_stroke.py, tests/ui/test_drag_stroke.py,
// tests/ui/test_click_edit.py and the click parts of tests/ui/test_selection.py, plus the PLAN.md decisions:
// a press that misses still starts the stroke (D12), the stroke's tool/target/color are fixed at press (D34),
// undo is ignored during a stroke (D35), a stroke that changes nothing adds no undo step (D15), and the
// palette-click reference rule (§6.2, §8.5).
import { describe, expect, it } from 'vitest';
import {
  type EditContext,
  Selection,
  StrokeController,
  type StrokeOptions,
  UndoStack,
  grooveRefForPaletteClick,
  refForPaletteClick,
  validActiveRef,
} from '../../../src/core/editing';
import { DEFAULT_REF, INHERIT_REF, Project, ValidationError, hexId } from '../../../src/core/model';

const ROWS = 5;
const id = (c: number, r: number) => hexId(c, r, ROWS);

function make(): EditContext & { strokes: StrokeController } {
  const ctx = { project: Project.create({ cols: 5, rows: ROWS, name: 'Stroke' }), history: new UndoStack(), selection: new Selection() };
  return { ...ctx, strokes: new StrokeController(ctx) };
}

const raise: StrokeOptions = { tool: 'raise', button: 'primary', paintWalls: false, activeRef: DEFAULT_REF };
const lower: StrokeOptions = { ...raise, button: 'secondary' };

/** Press on the first hex, enter the rest, release. */
function stroke(s: StrokeController, opts: StrokeOptions, hexes: (number | null)[]): boolean {
  s.begin(opts, hexes[0]);
  for (const h of hexes.slice(1)) s.enter(h);
  return s.end();
}

describe('raise / lower strokes', () => {
  it('a drag across four hexes is one undo step', () => {
    const ctx = make();
    const cells = [id(1, 1), id(1, 2), id(2, 2), id(2, 3)];
    expect(stroke(ctx.strokes, raise, cells)).toBe(true);
    expect(ctx.history.count).toBe(1);
    for (const h of cells) expect(ctx.project.level(h)).toBe(1);
    ctx.history.undo();
    for (const h of cells) expect(ctx.project.level(h)).toBe(0);
  });

  it('revisiting a hex does not apply twice', () => {
    const ctx = make();
    stroke(ctx.strokes, raise, [id(1, 1), id(1, 2), id(1, 1), id(1, 2)]);
    expect(ctx.history.count).toBe(1);
    expect(ctx.project.levelAt(1, 1)).toBe(1);
    expect(ctx.project.levelAt(1, 2)).toBe(1);
  });

  it('edits apply at once: the pressed hex on press, each entered hex on entry', () => {
    const ctx = make();
    ctx.strokes.begin(raise, id(3, 3));
    expect(ctx.project.levelAt(3, 3)).toBe(1);
    ctx.strokes.enter(id(3, 4));
    expect(ctx.project.levelAt(3, 4)).toBe(1);
    ctx.strokes.end();
  });

  it('a single-hex click is one command; right click lowers; clamps at 0', () => {
    const ctx = make();
    stroke(ctx.strokes, raise, [id(2, 2)]);
    stroke(ctx.strokes, raise, [id(2, 2)]);
    expect(ctx.project.levelAt(2, 2)).toBe(2);
    stroke(ctx.strokes, lower, [id(2, 2)]);
    expect(ctx.project.levelAt(2, 2)).toBe(1);
    expect(ctx.history.count).toBe(3);
    expect(stroke(ctx.strokes, lower, [id(0, 0)])).toBe(false);
    expect(ctx.project.levelAt(0, 0)).toBe(0);
    expect(ctx.history.count).toBe(3); // clamped lowering changed nothing: no step (D15)
  });

  it('a right drag lowers the whole stroke', () => {
    const ctx = make();
    stroke(ctx.strokes, raise, [id(0, 0), id(1, 0), id(2, 0)]);
    stroke(ctx.strokes, lower, [id(0, 0), id(1, 0), id(2, 0)]);
    expect(ctx.history.count).toBe(2);
    for (const c of [0, 1, 2]) expect(ctx.project.levelAt(c, 0)).toBe(0);
    expect(ctx.history.undoLabel).toBe('Lower');
  });

  it('a press on a miss with no drag adds nothing', () => {
    const ctx = make();
    expect(stroke(ctx.strokes, raise, [null])).toBe(false);
    expect(ctx.history.count).toBe(0);
    expect(ctx.history.isClean()).toBe(true);
  });

  it('a press that misses still starts the stroke (D12)', () => {
    const ctx = make();
    stroke(ctx.strokes, raise, [null, id(1, 1), null, id(2, 2)]);
    expect(ctx.project.levelAt(1, 1)).toBe(1);
    expect(ctx.project.levelAt(2, 2)).toBe(1);
    expect(ctx.history.count).toBe(1);
  });

  it('enter and end without a press are ignored', () => {
    const ctx = make();
    ctx.strokes.enter(id(1, 1));
    expect(ctx.strokes.end()).toBe(false);
    expect(ctx.project.levelAt(1, 1)).toBe(0);
    expect(ctx.history.count).toBe(0);
  });

  it('undo during a stroke is ignored (D35)', () => {
    const ctx = make();
    stroke(ctx.strokes, raise, [id(0, 0)]);
    ctx.strokes.begin(raise, id(1, 1));
    expect(ctx.history.canUndo).toBe(false);
    ctx.history.undo();
    expect(ctx.project.levelAt(0, 0)).toBe(1);
    expect(ctx.project.levelAt(1, 1)).toBe(1);
    ctx.strokes.end();
    ctx.history.undo();
    expect(ctx.project.levelAt(1, 1)).toBe(0);
    expect(ctx.project.levelAt(0, 0)).toBe(1);
  });

  it('a new begin ends the open stroke first', () => {
    const ctx = make();
    ctx.strokes.begin(raise, id(0, 0));
    ctx.strokes.begin(raise, id(1, 1));
    ctx.strokes.end();
    expect(ctx.history.count).toBe(2);
    expect(ctx.history.macroOpen).toBe(false);
  });

  it('a stroke survives the history being cleared under it (New / Open mid-drag)', () => {
    const ctx = make();
    ctx.strokes.begin(raise, id(0, 0));
    ctx.history.clear();
    expect(ctx.strokes.end()).toBe(false);
    expect(ctx.strokes.active).toBe(false);
  });

  it('reads the context from a getter once per stroke', () => {
    const a = make();
    const b = make();
    let current: EditContext = a;
    const s = new StrokeController(() => current);
    s.begin(raise, id(0, 0));
    current = b;
    s.enter(id(1, 1));
    s.end();
    expect(a.project.levelAt(1, 1)).toBe(1);
    stroke(s, raise, [id(2, 2)]);
    expect(b.project.levelAt(2, 2)).toBe(1);
  });
});

describe('paint strokes', () => {
  it('paint stroke coalesces (test_paint_stroke_coalesces)', () => {
    const ctx = make();
    const cid = ctx.project.addColor([9, 8, 7], 'Paint').id;
    const paint: StrokeOptions = { tool: 'paint', button: 'primary', paintWalls: false, activeRef: cid };
    stroke(ctx.strokes, paint, [id(0, 0), id(1, 1), id(2, 2)]);
    expect(ctx.history.count).toBe(1);
    expect(ctx.project.faceRgb(id(0, 0))).toEqual([9, 8, 7]);
    expect(ctx.project.faceRgb(id(2, 2))).toEqual([9, 8, 7]);
    expect(ctx.history.undoLabel).toBe('Paint');
  });

  it('secondary resets faces to DEFAULT, walls to INHERIT', () => {
    const ctx = make();
    const cid = ctx.project.addColor([9, 8, 7], 'Paint').id;
    ctx.project.setFaceRef([[0, 0], [1, 1]], cid);
    ctx.project.setWallRef([[0, 0], [1, 1]], cid);
    stroke(ctx.strokes, { tool: 'paint', button: 'secondary', paintWalls: false, activeRef: cid }, [id(0, 0)]);
    expect(ctx.project.faceRefAt(0, 0)).toBe(DEFAULT_REF);
    expect(ctx.project.wallRefAt(0, 0)).toBe(cid);
    stroke(ctx.strokes, { tool: 'paint', button: 'secondary', paintWalls: true, activeRef: cid }, [id(1, 1)]);
    expect(ctx.project.wallRefAt(1, 1)).toBe(INHERIT_REF);
    expect(ctx.project.faceRefAt(1, 1)).toBe(cid);
    expect(ctx.history.undoLabel).toBe('Clear walls');
  });

  it('primary with walls paints the walls with the active color', () => {
    const ctx = make();
    const cid = ctx.project.addColor([1, 2, 3], 'W').id;
    stroke(ctx.strokes, { tool: 'paint', button: 'primary', paintWalls: true, activeRef: cid }, [id(0, 0), id(0, 1)]);
    expect(ctx.project.wallRefAt(0, 0)).toBe(cid);
    expect(ctx.project.wallRefAt(0, 1)).toBe(cid);
    expect(ctx.project.faceRefAt(0, 0)).toBe(DEFAULT_REF);
  });

  it('repainting hexes with the color they have adds no undo step (D15)', () => {
    const ctx = make();
    const paint: StrokeOptions = { tool: 'paint', button: 'primary', paintWalls: false, activeRef: DEFAULT_REF };
    expect(stroke(ctx.strokes, paint, [id(0, 0), id(1, 1)])).toBe(false);
    expect(ctx.history.count).toBe(0);
    expect(ctx.history.isClean()).toBe(true);
  });

  it('only the hexes that change are recorded in a mixed stroke', () => {
    const ctx = make();
    const cid = ctx.project.addColor([1, 2, 3], 'W').id;
    ctx.project.setFaceRef([0, 0], cid);
    const paint: StrokeOptions = { tool: 'paint', button: 'primary', paintWalls: false, activeRef: cid };
    stroke(ctx.strokes, paint, [id(0, 0), id(1, 1)]);
    ctx.history.undo();
    expect(ctx.project.faceRefAt(0, 0)).toBe(cid);
    expect(ctx.project.faceRefAt(1, 1)).toBe(DEFAULT_REF);
  });

  it('tool, target and color are fixed at press (D34)', () => {
    const ctx = make();
    const a = ctx.project.addColor([1, 1, 1], 'A').id;
    const opts = { tool: 'paint', button: 'primary', paintWalls: false, activeRef: a } as { -readonly [K in keyof StrokeOptions]: StrokeOptions[K] };
    ctx.strokes.begin(opts, id(0, 0));
    opts.activeRef = DEFAULT_REF;
    opts.paintWalls = true;
    opts.tool = 'raise';
    ctx.strokes.enter(id(1, 1));
    ctx.strokes.end();
    expect(ctx.project.faceRefAt(1, 1)).toBe(a);
    expect(ctx.project.wallRefAt(1, 1)).toBe(INHERIT_REF);
    expect(ctx.project.levelAt(1, 1)).toBe(0);
  });

  it('an active color missing from the palette is refused at press, opening nothing', () => {
    const ctx = make();
    expect(() => ctx.strokes.begin({ tool: 'paint', button: 'primary', paintWalls: false, activeRef: 99 }, id(0, 0))).toThrow(ValidationError);
    expect(() => ctx.strokes.begin({ tool: 'paint', button: 'primary', paintWalls: true, activeRef: INHERIT_REF }, id(0, 0))).toThrow(ValidationError);
    expect(ctx.strokes.active).toBe(false);
    expect(ctx.history.macroOpen).toBe(false);
  });
});

describe('select tool', () => {
  const sel = (button: 'primary' | 'secondary'): StrokeOptions => ({ tool: 'select', button, paintWalls: false, activeRef: DEFAULT_REF });

  it('left click adds, right click removes', () => {
    const ctx = make();
    ctx.strokes.begin(sel('primary'), id(1, 1));
    expect(ctx.selection.size).toBe(0); // nothing until release: the press could become a box drag
    expect(ctx.strokes.end()).toBe(true);
    ctx.strokes.begin(sel('primary'), id(2, 2));
    ctx.strokes.end();
    expect(ctx.selection.values()).toEqual([id(1, 1), id(2, 2)]);
    ctx.strokes.begin(sel('secondary'), id(1, 1));
    ctx.strokes.end();
    expect(ctx.selection.values()).toEqual([id(2, 2)]);
    expect(ctx.history.count).toBe(0);
    expect(ctx.project.levelAt(1, 1)).toBe(0);
  });

  it('the click uses the hex under the pointer at release when given', () => {
    const ctx = make();
    ctx.strokes.begin(sel('primary'), id(1, 1));
    ctx.strokes.end({ hexId: id(3, 3) });
    expect(ctx.selection.values()).toEqual([id(3, 3)]);
  });

  it('clicks that miss are no-ops', () => {
    const ctx = make();
    ctx.strokes.begin(sel('primary'), null);
    expect(ctx.strokes.end()).toBe(false);
    ctx.strokes.begin(sel('primary'), id(0, 0));
    expect(ctx.strokes.end({ hexId: null })).toBe(false);
    expect(ctx.selection.size).toBe(0);
  });

  it('box drag adds or removes a region', () => {
    const ctx = make();
    ctx.strokes.begin(sel('primary'), id(0, 0));
    ctx.strokes.enter(id(1, 1)); // ignored by the select tool
    ctx.strokes.end({ box: [id(0, 0), id(0, 1), id(1, 0), id(1, 1)] });
    expect(ctx.selection.size).toBe(4);
    ctx.strokes.begin(sel('secondary'), null);
    ctx.strokes.end({ box: [id(0, 0), id(1, 1)] });
    expect(ctx.selection.values()).toEqual([id(0, 1), id(1, 0)]);
  });

  it('does not open a macro, so undo stays available', () => {
    const ctx = make();
    stroke(ctx.strokes, raise, [id(0, 0)]);
    ctx.strokes.begin(sel('primary'), id(1, 1));
    expect(ctx.history.canUndo).toBe(true);
    ctx.strokes.end();
  });

  it('cancel drops a Select gesture: its release applies nothing (the tool left Select, §6.2)', () => {
    const ctx = make();
    ctx.strokes.begin(sel('primary'), id(1, 1));
    ctx.strokes.cancel();
    expect(ctx.strokes.active).toBe(false);
    expect(ctx.strokes.end({ box: [id(0, 0), id(1, 1)] })).toBe(false);
    expect(ctx.selection.size).toBe(0);
  });

  it('cancel ends a Raise stroke as end does: what it edited stays one undo step', () => {
    const ctx = make();
    ctx.strokes.begin(raise, id(1, 1));
    ctx.strokes.enter(id(2, 1));
    ctx.strokes.cancel();
    expect(ctx.history.macroOpen).toBe(false);
    expect(ctx.history.count).toBe(1);
    expect([ctx.project.levelAt(1, 1), ctx.project.levelAt(2, 1)]).toEqual([1, 1]);
  });
});

describe('palette click references (§6.2, §8.5)', () => {
  it('position 0 stands for DEFAULT_REF, other rows for their id', () => {
    const { project } = make();
    const first = project.palette.colors[0].id;
    const third = project.palette.colors[2].id;
    expect(refForPaletteClick(project, first)).toBe(DEFAULT_REF);
    expect(refForPaletteClick(project, third)).toBe(third);
    expect(grooveRefForPaletteClick(project, first)).toBe(DEFAULT_REF);
    expect(grooveRefForPaletteClick(project, third)).toBe(third);
    project.moveColor(third, 0);
    expect(refForPaletteClick(project, third)).toBe(DEFAULT_REF);
    expect(refForPaletteClick(project, first)).toBe(first);
    expect(() => refForPaletteClick(project, 99)).toThrow(ValidationError);
  });

  it('the active color falls back to DEFAULT_REF once removed', () => {
    const { project } = make();
    expect(validActiveRef(project, 4)).toBe(4);
    expect(validActiveRef(project, DEFAULT_REF)).toBe(DEFAULT_REF);
    project.removeColor(4);
    expect(validActiveRef(project, 4)).toBe(DEFAULT_REF);
  });
});
