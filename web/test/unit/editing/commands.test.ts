// Port of tests/editing/test_level_commands.py, test_color_param_commands.py, test_palette_commands.py and
// test_undo_sequence.py, plus: duplicates collapsed, no-op detection (PLAN.md D15), validation at construction,
// the groove switch / spill depth commands (D4), RenameProject (D5) and SetColorImport (D14, D24).
import { describe, expect, it } from 'vitest';
import {
  AddColor,
  AdjustLevels,
  ChangeParameter,
  type Command,
  MoveColor,
  PaintFaceRef,
  PaintWallRef,
  RemoveColor,
  RenameColor,
  RenameProject,
  SetColorImport,
  SetColorRgb,
  SetGrooveColorDepth,
  SetGrooveColorEnabled,
  SetGrooveRef,
  SetLevels,
  UndoStack,
} from '../../../src/core/editing';
import { type ChangeEvent, DEFAULT_REF, INHERIT_REF, Project, ValidationError } from '../../../src/core/model';

function make(cols = 5, rows = 5) {
  const project = Project.create({ cols, rows });
  return { project, history: new UndoStack() };
}

describe('level commands (test_level_commands.py)', () => {
  it('AdjustLevels applies and undoes exactly', () => {
    const { project, history } = make();
    history.push(new AdjustLevels(project, [[0, 0], [1, 0]], 2));
    expect(project.levelAt(0, 0)).toBe(2);
    expect(project.levelAt(1, 0)).toBe(2);
    history.undo();
    expect(project.levelAt(0, 0)).toBe(0);
    expect(project.levelAt(1, 0)).toBe(0);
  });

  it('undo restores the prior value, not the delta inverse, when clamped', () => {
    const { project, history } = make();
    project.setLevel([[2, 2], [3, 3]], 1);
    history.push(new AdjustLevels(project, [[2, 2], [3, 3]], -10));
    expect(project.levelAt(2, 2)).toBe(0);
    expect(project.levelAt(3, 3)).toBe(0);
    history.undo();
    expect(project.levelAt(2, 2)).toBe(1);
    expect(project.levelAt(3, 3)).toBe(1);
  });

  it('SetLevels applies and undoes to distinct prior values', () => {
    const { project, history } = make();
    project.setLevel([1, 1], 4);
    history.push(new SetLevels(project, [[1, 1], [2, 2]], 7));
    expect(project.levelAt(1, 1)).toBe(7);
    expect(project.levelAt(2, 2)).toBe(7);
    history.undo();
    expect(project.levelAt(1, 1)).toBe(4);
    expect(project.levelAt(2, 2)).toBe(0);
  });

  it('redo reapplies', () => {
    const { project, history } = make();
    history.push(new AdjustLevels(project, [[0, 0]], 3));
    history.undo();
    expect(project.levelAt(0, 0)).toBe(0);
    history.redo();
    expect(project.levelAt(0, 0)).toBe(3);
  });

  it('canUndo / canRedo flags', () => {
    const { project, history } = make();
    expect(history.canUndo).toBe(false);
    history.push(new AdjustLevels(project, [[0, 0]], 1));
    expect(history.canUndo).toBe(true);
    expect(history.canRedo).toBe(false);
    history.undo();
    expect(history.canRedo).toBe(true);
  });

  it('labels are human readable', () => {
    const { project } = make();
    expect(new AdjustLevels(project, [[0, 0], [1, 0]], 1).label).toBe('Raise 2 hexes');
    expect(new AdjustLevels(project, [[0, 0]], -1).label).toBe('Lower 1 hex');
    expect(new SetLevels(project, [[0, 0]], 3).label).toBe('Set 1 hex to level 3');
  });

  it('duplicate cells are captured once', () => {
    const { project, history } = make();
    const cmd = new AdjustLevels(project, [[1, 1], [1, 1], [2, 2]], 1);
    expect(cmd.hexCount).toBe(2);
    expect(cmd.label).toBe('Raise 2 hexes');
    history.push(cmd);
    expect(project.levelAt(1, 1)).toBe(1); // raised once, not twice
    history.undo();
    expect(project.levelAt(1, 1)).toBe(0);
  });

  it('SetLevels clamps a negative value to 0', () => {
    const { project, history } = make();
    project.setLevel([0, 0], 3);
    const cmd = new SetLevels(project, [[0, 0]], -4);
    expect(cmd.value).toBe(0);
    history.push(cmd);
    expect(project.levelAt(0, 0)).toBe(0);
  });

  it('refuses non-integer values, out-of-range cells and overflow at construction', () => {
    const { project } = make();
    expect(() => new AdjustLevels(project, [[0, 0]], 0.5)).toThrow(ValidationError);
    expect(() => new SetLevels(project, [[0, 0]], 1.5)).toThrow(ValidationError);
    expect(() => new AdjustLevels(project, [[5, 0]], 1)).toThrow(ValidationError);
    expect(() => new AdjustLevels(project, [[-1, 0]], 1)).toThrow(ValidationError);
    project.setLevel([0, 0], Number.MAX_SAFE_INTEGER);
    expect(() => new AdjustLevels(project, [[0, 0]], 1)).toThrow(ValidationError);
  });

  it('no-op detection (D15): lowering level 0, raising by 0, setting the same level, no cells', () => {
    const { project, history } = make();
    expect(new AdjustLevels(project, [[0, 0]], -1).isNoop()).toBe(true);
    expect(new AdjustLevels(project, [[0, 0]], 0).isNoop()).toBe(true);
    expect(new SetLevels(project, [[0, 0]], 0).isNoop()).toBe(true);
    expect(new AdjustLevels(project, [], 1).isNoop()).toBe(true);
    project.setLevel([1, 1], 2);
    expect(new AdjustLevels(project, [[0, 0], [1, 1]], -1).isNoop()).toBe(false);
    expect(history.push(new AdjustLevels(project, [[0, 0]], -1))).toBe(false);
    expect(history.count).toBe(0);
    expect(history.isClean()).toBe(true);
  });

  it('undo emits LEVELS events only for the touched cells', () => {
    const { project, history } = make();
    project.setLevel([0, 0], 2);
    history.push(new AdjustLevels(project, [[0, 0], [1, 1]], 1));
    const events: ChangeEvent[] = [];
    project.subscribe((e) => events.push(e));
    history.undo();
    expect(events.every((e) => e.kind === 'LEVELS')).toBe(true);
    const touched = events.flatMap((e) => (e.kind === 'LEVELS' ? e.cells.map((c) => c.join(',')) : []));
    expect(touched.sort()).toEqual(['0,0', '1,1']);
  });
});

describe('paint and parameter commands (test_color_param_commands.py)', () => {
  it('PaintFaceRef changes the targets and undoes', () => {
    const { project, history } = make();
    const levelsBefore = project.levels.slice();
    const cid = project.addColor([10, 20, 30], 'X').id;
    history.push(new PaintFaceRef(project, [[0, 0], [1, 1]], cid));
    expect(project.faceRefAt(0, 0)).toBe(cid);
    expect(project.faceRgb(project.hexIdAt(0, 0))).toEqual([10, 20, 30]);
    expect(project.faceRefAt(2, 2)).toBe(DEFAULT_REF);
    expect(project.levels).toEqual(levelsBefore);
    history.undo();
    expect(project.faceRefAt(0, 0)).toBe(DEFAULT_REF);
    expect(project.faceRefAt(1, 1)).toBe(DEFAULT_REF);
  });

  it('PaintFaceRef undo restores distinct prior refs', () => {
    const { project, history } = make();
    const a = project.addColor([1, 1, 1], 'A').id;
    const b = project.addColor([2, 2, 2], 'B').id;
    project.setFaceRef([0, 0], a);
    project.setFaceRef([1, 1], b);
    const c = project.addColor([50, 50, 50], 'C').id;
    history.push(new PaintFaceRef(project, [[0, 0], [1, 1]], c));
    history.undo();
    expect(project.faceRefAt(0, 0)).toBe(a);
    expect(project.faceRefAt(1, 1)).toBe(b);
  });

  it('ChangeParameter applies and undoes', () => {
    const { project, history } = make();
    expect(project.params.groove_width_mm).toBe(0.5);
    history.push(new ChangeParameter(project, 'groove_width_mm', 0.8));
    expect(project.params.groove_width_mm).toBe(0.8);
    history.undo();
    expect(project.params.groove_width_mm).toBe(0.5);
  });

  it('an invalid ChangeParameter is refused without a state change', () => {
    const { project, history } = make();
    const before = project.params;
    expect(() => history.push(new ChangeParameter(project, 'groove_width_mm', 99))).toThrow(ValidationError);
    expect(() => new ChangeParameter(project, 'nope', 1)).toThrow('unknown parameter: nope');
    expect(() => new ChangeParameter(project, 'hex_width_mm', Number.NaN)).toThrow(ValidationError);
    expect(project.params).toBe(before);
    expect(history.canUndo).toBe(false);
  });

  it('ChangeParameter label', () => {
    const { project } = make();
    expect(new ChangeParameter(project, 'hex_width_mm', 9).label).toBe('Change hex_width_mm');
  });

  it('consecutive changes of one parameter merge; another parameter does not', () => {
    const { project, history } = make();
    history.push(new ChangeParameter(project, 'hex_width_mm', 9));
    history.push(new ChangeParameter(project, 'hex_width_mm', 10));
    expect(history.count).toBe(1);
    history.push(new ChangeParameter(project, 'hex_height_mm', 6));
    expect(history.count).toBe(2);
    history.undo();
    history.undo();
    expect(project.params.hex_width_mm).toBe(8);
  });

  it('the first parameter change after a save is its own step (never merged into the saved one)', () => {
    const { project, history } = make();
    history.push(new ChangeParameter(project, 'hex_width_mm', 9));
    history.setClean();
    history.push(new ChangeParameter(project, 'hex_width_mm', 10));
    expect(history.count).toBe(2);
    history.undo();
    expect(project.params.hex_width_mm).toBe(9);
    expect(history.isClean()).toBe(true);
  });

  it('a parameter set to its current value is a no-op', () => {
    const { project, history } = make();
    expect(history.push(new ChangeParameter(project, 'hex_width_mm', 8))).toBe(false);
  });

  it('PaintWallRef paints, clears with INHERIT_REF, and labels accordingly', () => {
    const { project, history } = make();
    const cid = project.addColor([9, 9, 9], 'W').id;
    const paint = new PaintWallRef(project, [[0, 0]], cid);
    expect(paint.label).toBe('Paint walls on 1 hex');
    history.push(paint);
    expect(project.wallRefAt(0, 0)).toBe(cid);
    const clear = new PaintWallRef(project, [[0, 0], [1, 0]], INHERIT_REF);
    expect(clear.label).toBe('Clear walls on 2 hexes');
    history.push(clear);
    expect(project.wallRefAt(0, 0)).toBe(INHERIT_REF);
    history.undo();
    expect(project.wallRefAt(0, 0)).toBe(cid);
    expect(project.wallRefAt(1, 0)).toBe(INHERIT_REF);
  });

  it('paint refuses bad references at construction', () => {
    const { project } = make();
    expect(() => new PaintFaceRef(project, [[0, 0]], INHERIT_REF)).toThrow(ValidationError);
    expect(() => new PaintFaceRef(project, [[0, 0]], 999)).toThrow(ValidationError);
    expect(() => new PaintWallRef(project, [[0, 0]], 999)).toThrow(ValidationError);
    expect(() => new PaintFaceRef(project, [[0, 0]], 1.5)).toThrow(ValidationError);
  });

  it('painting a hex with the reference it has is a no-op (D15)', () => {
    const { project, history } = make();
    expect(new PaintFaceRef(project, [[0, 0]], DEFAULT_REF).isNoop()).toBe(true);
    expect(new PaintWallRef(project, [[0, 0]], INHERIT_REF).isNoop()).toBe(true);
    expect(new PaintWallRef(project, [[0, 0]], DEFAULT_REF).isNoop()).toBe(false);
    expect(history.push(new PaintFaceRef(project, [[0, 0], [1, 1]], DEFAULT_REF))).toBe(false);
    expect(history.isClean()).toBe(true);
  });
});

describe('palette commands (test_palette_commands.py)', () => {
  it('AddColor undo/redo restores the same id', () => {
    const { project, history } = make(4, 4);
    const cmd = new AddColor(project, [10, 20, 30], 'New');
    expect(cmd.colorId).toBeNull();
    history.push(cmd);
    const cid = cmd.colorId as number;
    expect(project.palette.contains(cid)).toBe(true);
    history.undo();
    expect(project.palette.contains(cid)).toBe(false);
    history.redo();
    expect(project.palette.contains(cid)).toBe(true);
    expect(project.palette.byId(cid).rgb).toEqual([10, 20, 30]);
  });

  it('AddColor redo restores the same position after a later move was undone', () => {
    const { project, history } = make(4, 4);
    const add = new AddColor(project, [1, 2, 3], 'Imp', 'imported', 4);
    history.push(add);
    const id = add.colorId as number;
    const pos = project.palette.indexOf(id);
    history.push(new MoveColor(project, id, 0));
    history.undo();
    history.undo();
    history.redo();
    expect(project.palette.indexOf(id)).toBe(pos);
    expect(project.palette.byId(id)).toEqual({ id, rgb: [1, 2, 3], name: 'Imp', source: 'imported', importIndex: 4 });
  });

  it('AddColor validates at construction', () => {
    const { project } = make();
    expect(() => new AddColor(project, [1, 2], 'x')).toThrow(ValidationError);
    expect(() => new AddColor(project, [1, 2, 3], 'x', 'imported')).toThrow(ValidationError);
    expect(() => new AddColor(project, [1, 2, 3], 'x', 'builtin', 2)).toThrow(ValidationError);
    expect(new AddColor(project, [1, 2, 3], 'Hello').label).toBe('Add color Hello');
  });

  it('RemoveColor undo restores the entry, its position and every reference', () => {
    const { project, history } = make(4, 4);
    const cid = project.addColor([1, 2, 3], 'X').id;
    project.moveColor(cid, 3);
    const position = project.palette.indexOf(cid);
    project.setFaceRef([[0, 0], [2, 3]], cid);
    project.setWallRef([1, 1], cid);
    project.setGrooveRef(cid);

    history.push(new RemoveColor(project, cid));
    expect(project.palette.contains(cid)).toBe(false);
    expect(project.faceRefAt(0, 0)).toBe(DEFAULT_REF);
    expect(project.wallRefAt(1, 1)).toBe(DEFAULT_REF);
    expect(project.grooveRef).toBe(DEFAULT_REF);

    history.undo();
    expect(project.palette.contains(cid)).toBe(true);
    expect(project.palette.indexOf(cid)).toBe(position);
    expect(project.faceRefAt(0, 0)).toBe(cid);
    expect(project.faceRefAt(2, 3)).toBe(cid);
    expect(project.wallRefAt(1, 1)).toBe(cid);
    expect(project.grooveRef).toBe(cid);

    history.redo();
    expect(project.palette.contains(cid)).toBe(false);
    expect(project.faceRefAt(2, 3)).toBe(DEFAULT_REF);
  });

  it('RemoveColor refuses the last color and an unknown id at construction', () => {
    const one = Project.create({ cols: 2, rows: 2 });
    for (const c of one.palette.colors.slice(1)) one.removeColor(c.id);
    expect(() => new RemoveColor(one, one.palette.colors[0].id)).toThrow(ValidationError);
    expect(() => new RemoveColor(make().project, 99)).toThrow(ValidationError);
  });

  it('SetColorRgb merges consecutive edits of the same color', () => {
    const { project, history } = make(4, 4);
    const cid = project.addColor([0, 0, 0], 'X').id;
    const before = history.count;
    history.push(new SetColorRgb(project, cid, [10, 10, 10]));
    history.push(new SetColorRgb(project, cid, [20, 20, 20]));
    expect(history.count).toBe(before + 1);
    expect(project.palette.byId(cid).rgb).toEqual([20, 20, 20]);
    history.undo();
    expect(project.palette.byId(cid).rgb).toEqual([0, 0, 0]);
  });

  it('SetColorRgb of different colors does not merge; the same rgb is a no-op', () => {
    const { project, history } = make();
    history.push(new SetColorRgb(project, 1, [1, 1, 1]));
    history.push(new SetColorRgb(project, 2, [2, 2, 2]));
    expect(history.count).toBe(2);
    expect(history.push(new SetColorRgb(project, 2, [2, 2, 2]))).toBe(false);
  });

  it('MoveColor undo restores the order', () => {
    const { project, history } = make(4, 4);
    const target = project.palette.colors[2].id;
    history.push(new MoveColor(project, target, 0));
    expect(project.palette.indexOf(target)).toBe(0);
    history.undo();
    expect(project.palette.indexOf(target)).toBe(2);
  });

  it('MoveColor clamps the position, and moving to the same place is a no-op', () => {
    const { project, history } = make();
    const last = project.palette.colors.at(-1)!.id;
    expect(new MoveColor(project, last, 99).isNoop()).toBe(true);
    const first = project.palette.colors[0].id;
    const cmd = new MoveColor(project, first, 99);
    expect(cmd.position).toBe(project.palette.size - 1);
    history.push(cmd);
    expect(project.palette.colors.at(-1)!.id).toBe(first);
    expect(() => new MoveColor(project, first, 0.5)).toThrow(ValidationError);
  });

  it('RenameColor undo', () => {
    const { project, history } = make(4, 4);
    const cid = project.addColor([1, 1, 1], 'Old').id;
    history.push(new RenameColor(project, cid, 'New'));
    expect(project.palette.byId(cid).name).toBe('New');
    history.undo();
    expect(project.palette.byId(cid).name).toBe('Old');
    expect(history.push(new RenameColor(project, cid, 'Old'))).toBe(false);
  });

  it('SetGrooveRef undo', () => {
    const { project, history } = make(4, 4);
    const prior = project.grooveRef;
    const cid = project.addColor([9, 9, 9], 'Groove').id;
    history.push(new SetGrooveRef(project, cid));
    expect(project.grooveRef).toBe(cid);
    history.undo();
    expect(project.grooveRef).toBe(prior);
    expect(() => new SetGrooveRef(project, INHERIT_REF)).toThrow(ValidationError);
    expect(history.push(new SetGrooveRef(project, prior))).toBe(false);
  });

  it('a paint drag is one undo step via a macro', () => {
    const { project, history } = make(4, 4);
    const cid = project.addColor([5, 6, 7], 'Paint').id;
    history.beginMacro('stroke');
    for (const cell of [[0, 0], [1, 0], [2, 0]] as const) history.push(new PaintFaceRef(project, [cell], cid));
    history.endMacro();
    expect(history.count).toBe(1);
    expect(project.faceRefAt(2, 0)).toBe(cid);
    history.undo();
    expect(project.faceRefAt(0, 0)).toBe(DEFAULT_REF);
    expect(project.faceRefAt(2, 0)).toBe(DEFAULT_REF);
  });
});

describe('commands added by PLAN.md', () => {
  it('SetGrooveColorEnabled (D4)', () => {
    const { project, history } = make();
    expect(history.push(new SetGrooveColorEnabled(project, true))).toBe(false);
    const off = new SetGrooveColorEnabled(project, false);
    expect(off.label).toBe('Turn groove color off');
    history.push(off);
    expect(project.grooveColorEnabled).toBe(false);
    history.undo();
    expect(project.grooveColorEnabled).toBe(true);
  });

  it('SetGrooveColorDepth (D4): validated, merges consecutive changes, no-op at the same depth', () => {
    const { project, history } = make();
    expect(() => new SetGrooveColorDepth(project, -1)).toThrow(ValidationError);
    expect(() => new SetGrooveColorDepth(project, Number.POSITIVE_INFINITY)).toThrow(ValidationError);
    expect(history.push(new SetGrooveColorDepth(project, 0.5))).toBe(false);
    history.push(new SetGrooveColorDepth(project, 1));
    history.push(new SetGrooveColorDepth(project, 1.5));
    expect(history.count).toBe(1);
    expect(project.grooveColorDepthMm).toBe(1.5);
    history.undo();
    expect(project.grooveColorDepthMm).toBe(0.5);
  });

  it('RenameProject (D5) emits METADATA and undoes', () => {
    const { project, history } = make();
    const events: ChangeEvent[] = [];
    project.subscribe((e) => events.push(e));
    history.push(new RenameProject(project, 'Castle'));
    expect(project.name).toBe('Castle');
    history.undo();
    expect(project.name).toBe('Untitled');
    expect(events.map((e) => e.kind)).toEqual(['METADATA', 'METADATA']);
    expect(history.push(new RenameProject(project, 'Untitled'))).toBe(false);
  });

  it('SetColorImport pins and unpins (D14, D24), restoring the exact prior source', () => {
    const { project, history } = make();
    const pin = new SetColorImport(project, 3, 2);
    expect(pin.label).toBe('Pin color to extruder 3');
    history.push(pin);
    expect(project.palette.byId(3)).toMatchObject({ source: 'imported', importIndex: 2 });
    history.push(new SetColorImport(project, 3, 5));
    history.push(new SetColorImport(project, 3, undefined));
    expect(project.palette.byId(3).source).toBe('builtin');
    expect('importIndex' in project.palette.byId(3)).toBe(false);
    history.undo();
    expect(project.palette.byId(3).importIndex).toBe(5);
    history.undo();
    history.undo();
    expect(project.palette.byId(3).source).toBe('builtin');
    expect(history.push(new SetColorImport(project, 3, undefined))).toBe(false);
    expect(() => new SetColorImport(project, 3, -1)).toThrow(ValidationError);
    expect(() => new SetColorImport(project, 99, 1)).toThrow(ValidationError);
  });

  it('every command undoes to an identical state and redoes to the same one', () => {
    const { project, history } = make(3, 3);
    project.setFaceRef([0, 0], 4);
    const builders: (() => Command)[] = [
      () => new AdjustLevels(project, [[0, 0], [1, 2]], 3),
      () => new SetLevels(project, [[0, 0]], 1),
      () => new PaintFaceRef(project, [[1, 1]], 5),
      () => new PaintWallRef(project, [[1, 1]], 6),
      () => new AddColor(project, [1, 2, 3], 'A'),
      () => new RemoveColor(project, 4),
      () => new SetColorRgb(project, 5, [0, 0, 0]),
      () => new RenameColor(project, 5, 'R'),
      () => new MoveColor(project, 5, 0),
      () => new SetColorImport(project, 6, 1),
      () => new SetGrooveRef(project, 6),
      () => new SetGrooveColorEnabled(project, false),
      () => new SetGrooveColorDepth(project, 2),
      () => new ChangeParameter(project, 'hex_height_mm', 3),
      () => new RenameProject(project, 'P'),
    ];
    // The id counter is left out: ids are never reused, so undoing an AddColor keeps it moved on (§4.4).
    const state = () => ({ ...project.toState(), palette: project.palette.colors });
    for (const build of builders) {
      const before = state();
      history.push(build());
      const after = state();
      history.undo();
      expect(state()).toEqual(before);
      history.redo();
      expect(state()).toEqual(after);
    }
  });
});

describe('mixed sequence (test_undo_sequence.py)', () => {
  it('undo/redo returns to each prior state', () => {
    const { project, history } = make(4, 4);
    const paint = project.addColor([10, 20, 30], 'Paint').id;
    const factories: (() => Command)[] = [
      () => new AdjustLevels(project, [[0, 0], [1, 0]], 2),
      () => new SetLevels(project, [[0, 0]], 5),
      () => new PaintFaceRef(project, [[1, 0], [2, 2]], paint),
      () => new ChangeParameter(project, 'groove_width_mm', 0.9),
      () => new AdjustLevels(project, [[2, 2]], -3),
    ];
    const snap = () => ({ levels: project.levels.slice(), faceRef: project.faceRef.slice(), params: project.params });
    const before: ReturnType<typeof snap>[] = [];
    for (const f of factories) {
      before.push(snap());
      history.push(f());
    }
    // The last command lowers a level-0 hex: a no-op, so it is not recorded (D15; Python recorded it).
    expect(history.count).toBe(4);
    for (const s of before.slice(0, 4).reverse()) {
      history.undo();
      expect(snap()).toEqual(s);
    }
    expect(history.canUndo).toBe(false);
    while (history.canRedo) history.redo();
    expect(project.levelAt(0, 0)).toBe(5);
    expect(project.levelAt(1, 0)).toBe(2);
    expect(project.faceRgb(project.hexIdAt(1, 0))).toEqual([10, 20, 30]);
    expect(project.params.groove_width_mm).toBe(0.9);
    expect(project.levelAt(2, 2)).toBe(0);
  });
});
