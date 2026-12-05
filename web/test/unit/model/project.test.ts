// Port of tests/model/test_project.py and tests/model/test_grid.py (the grid is part of Project here), plus
// fromState / toState and the readers.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PARAMETERS,
  DEFAULT_REF,
  INHERIT_REF,
  MAX_GRID_DIM,
  Palette,
  Project,
  type ProjectState,
  STARTING_PALETTE,
  ValidationError,
  hexId,
  makeParameters,
} from '../../../src/core/model';

const make = (cols: number, rows: number): Project => Project.create({ cols, rows });

describe('grid (test_grid.py)', () => {
  it('a valid grid constructs', () => {
    const p = make(5, 7);
    expect(p.cols).toBe(5);
    expect(p.rows).toBe(7);
  });

  it('accepts the min and max bounds', () => {
    expect(make(1, 1).cols).toBe(1);
    expect(make(MAX_GRID_DIM, MAX_GRID_DIM).rows).toBe(50);
  });

  for (const [cols, rows] of [[0, 5], [5, 0], [-1, 5], [5, -3]]) {
    it(`rejects ${cols}x${rows}`, () => expect(() => make(cols, rows)).toThrow(ValidationError));
  }
  for (const [cols, rows] of [[51, 5], [5, 51], [1000, 1000]]) {
    it(`rejects ${cols}x${rows} above the max`, () => expect(() => make(cols, rows)).toThrow(ValidationError));
  }

  it('rejects non-integers', () => {
    expect(() => make(5.5, 5)).toThrow(ValidationError);
    expect(() => make(true as unknown as number, 5)).toThrow(ValidationError);
    expect(() => make('5' as unknown as number, 5)).toThrow(ValidationError);
    expect(() => make(NaN, 5)).toThrow(ValidationError);
  });

  it('error messages name the field', () => {
    expect(() => make(0, 5)).toThrow('cols');
    expect(() => make(5, 99)).toThrow('rows');
  });

  it('the grid is immutable: read-only and no resize API', () => {
    const p = make(3, 3);
    expect(() => {
      (p as unknown as { cols: number }).cols = 4;
    }).toThrow(TypeError);
    expect(p.cols).toBe(3);
    expect('resize' in p).toBe(false);
    expect('setGridSize' in p).toBe(false);
  });
});

describe('new project (test_project.py, §4.3)', () => {
  it('levels: one per hex in hex-id order, all 0, Float64Array', () => {
    const p = make(5, 7);
    expect(p.levels).toBeInstanceOf(Float64Array);
    expect(p.levels.length).toBe(35);
    expect(p.levels.every((v) => v === 0)).toBe(true);
  });

  it('references default to DEFAULT faces and INHERIT walls', () => {
    const p = make(5, 7);
    expect(p.faceRef).toBeInstanceOf(Int32Array);
    expect(p.wallRef).toBeInstanceOf(Int32Array);
    expect(p.faceRef.length).toBe(35);
    expect(p.faceRef.every((v) => v === DEFAULT_REF)).toBe(true);
    expect(p.wallRef.every((v) => v === INHERIT_REF)).toBe(true);
    expect(p.faceRgb(0)).toEqual(p.palette.defaultColor().rgb);
  });

  it('getters', () => {
    const p = make(4, 3);
    expect(p.levelAt(0, 0)).toBe(0);
    expect(p.faceRefAt(2, 1)).toBe(DEFAULT_REF);
    expect(p.wallRefAt(2, 1)).toBe(INHERIT_REF);
    expect(p.hexCount).toBe(12);
    expect(p.hexIdAt(2, 1)).toBe(7);
    expect(() => p.hexIdAt(4, 0)).toThrow(ValidationError);
    expect(() => p.levelAt(-1, 0)).toThrow(ValidationError);
  });

  it('defaults and metadata; no dirty flag (PLAN.md D13)', () => {
    const p = make(2, 2);
    expect(p.name).toBe('Untitled');
    expect(p.params).toEqual(DEFAULT_PARAMETERS);
    expect('dirty' in p).toBe(false);
    expect('markDirty' in p).toBe(false);
    expect('filePath' in p).toBe(false);
  });

  it('custom parameters and name', () => {
    const p = Project.create({ cols: 2, rows: 2, params: makeParameters({ hex_width_mm: 10 }), name: 'My Diorama' });
    expect(p.name).toBe('My Diorama');
    expect(p.params.hex_width_mm).toBe(10);
  });

  it('refuses invalid parameters', () => {
    expect(() => Project.create({ cols: 2, rows: 2, params: { ...DEFAULT_PARAMETERS, groove_depth_mm: 5 } })).toThrow(ValidationError);
  });

  it('the groove points at the second color (Dark Grey), enabled, 0.5 mm spill', () => {
    const p = make(2, 2);
    const second = p.palette.colors[1];
    expect(p.grooveRef).toBe(second.id);
    expect(p.grooveRgb(0)).toEqual([70, 70, 70]);
    expect(p.grooveColorEnabled).toBe(true);
    expect(p.grooveColorDepthMm).toBe(0.5);
  });

  it('a one-color palette gives the groove DEFAULT', () => {
    const p = Project.create({ cols: 2, rows: 2, palette: new Palette([STARTING_PALETTE[4]]) });
    expect(p.grooveRef).toBe(DEFAULT_REF);
    expect(p.grooveRgb(0)).toEqual([150, 120, 80]);
  });

  it('a given palette is copied, not shared', () => {
    const pal = Palette.starting();
    const p = Project.create({ cols: 2, rows: 2, palette: pal });
    pal.rename(1, 'Outside');
    expect(p.palette.byId(1).name).toBe('Green');
  });

  it('the palette is handed out read-only (enforced by the type; the typecheck fails if a mutator shows)', () => {
    const p = make(2, 2);
    // @ts-expect-error ReadonlyPalette has no mutators
    const add: unknown = p.palette.add;
    expect(add).toBeTypeOf('function');
  });
});

describe('color resolution (§4.4)', () => {
  it('a wall that is not set inherits the face color', () => {
    const p = make(3, 3);
    const face = p.addColor([10, 20, 30], 'Face');
    p.setFaceRef([1, 1], face.id);
    expect(p.wallRefAt(1, 1)).toBe(INHERIT_REF);
    expect(p.wallRgb(p.hexIdAt(1, 1))).toEqual([10, 20, 30]);
  });

  it('set and clear a wall reference', () => {
    const p = make(3, 3);
    const face = p.addColor([10, 20, 30], 'Face');
    const wall = p.addColor([200, 100, 50], 'Wall');
    const id = p.hexIdAt(1, 1);
    p.setFaceRef([1, 1], face.id);
    p.setWallRef([1, 1], wall.id);
    expect(p.wallRgb(id)).toEqual([200, 100, 50]);
    expect(p.faceRgb(id)).toEqual([10, 20, 30]);
    p.setWallRef([1, 1], INHERIT_REF);
    expect(p.wallRefAt(1, 1)).toBe(INHERIT_REF);
    expect(p.wallRgb(id)).toEqual([10, 20, 30]);
  });

  it('a DEFAULT wall follows position 0, not the face', () => {
    const p = make(2, 2);
    p.setFaceRef([0, 0], 7);
    p.setWallRef([0, 0], DEFAULT_REF);
    expect(p.wallRgb(0)).toEqual([63, 163, 77]);
  });

  it('the groove takes the face color while the groove color is off', () => {
    const p = make(2, 2);
    p.setFaceRef([0, 1], 9);
    p.setGrooveColorEnabled(false);
    expect(p.grooveRgb(1)).toEqual([180, 70, 60]);
    expect(p.grooveRgb(0)).toEqual([63, 163, 77]);
    p.setGrooveColorEnabled(true);
    expect(p.grooveRgb(1)).toEqual([70, 70, 70]);
  });

  it('DEFAULT tracks position 0 after a move', () => {
    const p = make(2, 2);
    const [first, second] = p.palette.colors;
    expect(p.faceRgb(0)).toEqual(first.rgb);
    p.moveColor(second.id, 0);
    expect(p.faceRgb(0)).toEqual(second.rgb);
  });

  it('readers reject hex ids out of range', () => {
    const p = make(2, 2);
    for (const f of [p.level.bind(p), p.faceRgb.bind(p), p.wallRgb.bind(p), p.grooveRgb.bind(p)]) {
      expect(() => f(4)).toThrow(ValidationError);
      expect(() => f(-1)).toThrow(ValidationError);
      expect(() => f(0.5)).toThrow(ValidationError);
    }
  });
});

describe('usedColorIds / referencedIds', () => {
  it('a new project uses the default and the groove color, and references only the groove', () => {
    const p = make(3, 3);
    expect([...p.usedColorIds()].sort()).toEqual([1, 2]);
    expect([...p.referencedIds()]).toEqual([2]);
  });

  it('resolves DEFAULT and INHERIT; drops the groove only from the used set when disabled', () => {
    const p = make(3, 3);
    p.setFaceRef([0, 0], 4);
    p.setWallRef([1, 1], 5);
    p.setWallRef([2, 2], DEFAULT_REF);
    p.setGrooveRef(6);
    p.setGrooveColorEnabled(false);
    expect([...p.usedColorIds()].sort((a, b) => a - b)).toEqual([1, 4, 5]);
    expect([...p.referencedIds()].sort((a, b) => a - b)).toEqual([4, 5, 6]);
    p.moveColor(8, 0); // DEFAULT now resolves to 8
    expect([...p.usedColorIds()].sort((a, b) => a - b)).toEqual([4, 5, 8]);
    p.setGrooveColorEnabled(true);
    expect(p.usedColorIds().has(6)).toBe(true);
  });

  it('an INHERIT wall uses its face color, not position 0', () => {
    const p = Project.create({ cols: 1, rows: 1 });
    p.setFaceRef([0, 0], 3);
    p.setGrooveRef(3);
    expect([...p.usedColorIds()]).toEqual([3]);
  });
});

describe('maxLevel / maxHeightMm', () => {
  it('maxHeight = maxLevel * h + T', () => {
    const p = make(3, 3);
    expect(p.maxLevel()).toBe(0);
    expect(p.maxHeightMm()).toBe(2.0);
    p.setLevel([[1, 2], [0, 0]], 4);
    p.setLevel([2, 2], 2);
    expect(p.maxLevel()).toBe(4);
    expect(p.maxHeightMm()).toBe(4 * 5.5 + 2.0);
    p.setParameter('plate_min_thickness_mm', 3);
    expect(p.maxHeightMm()).toBe(25);
  });

  it('has no level cap (PLAN.md D32)', () => {
    const p = make(1, 1);
    p.setLevel([0, 0], 1_000_000);
    expect(p.maxLevel()).toBe(1_000_000);
  });
});

describe('fromState / toState', () => {
  const state = (over: Partial<ProjectState> = {}): ProjectState => {
    const base = make(2, 3).toState();
    return { ...base, ...over };
  };

  it('round-trips a whole state, copied both ways, and emits nothing', () => {
    const p = make(3, 2);
    p.setName('Round');
    p.setLevel([[0, 0], [2, 1]], 5);
    p.setFaceRef([1, 1], 4);
    p.setWallRef([1, 0], DEFAULT_REF);
    const added = p.addColor([1, 2, 3], 'Imp', 'imported', 2);
    p.setGrooveRef(added.id);
    p.setGrooveColorEnabled(false);
    p.setGrooveColorDepth(1.25);
    p.setParameter('hex_width_mm', 9);
    p.removeColor(5);
    const s = p.toState();
    const q = Project.fromState(s);
    expect(q.toState()).toEqual(s);
    expect(q.palette.nextId).toBe(p.palette.nextId);
    expect(q.palette.colors).toEqual(p.palette.colors);
    // independent copies
    (s.levels as Float64Array)[0] = 99;
    expect(q.levels[0]).toBe(5);
    expect(p.levels[0]).toBe(5);
  });

  it('accepts plain arrays', () => {
    const q = Project.fromState(state({ levels: [0, 1, 2, 3, 4, 5], faceRef: [0, 1, 2, 0, 0, 0], wallRef: [-1, 0, 3, -1, -1, -1] }));
    expect([...q.levels]).toEqual([0, 1, 2, 3, 4, 5]);
    expect(q.wallRgb(2)).toEqual([200, 200, 200]);
    expect(q.level(hexId(1, 2, 3))).toBe(5);
  });

  it('keeps a DEFAULT groove (unlike create)', () => {
    expect(Project.fromState(state({ grooveRef: DEFAULT_REF })).grooveRef).toBe(DEFAULT_REF);
  });

  it('refuses state breaking an invariant', () => {
    const bad: Partial<ProjectState>[] = [
      { cols: 0 },
      { cols: 2.5 },
      { name: 5 as unknown as string },
      { params: { ...DEFAULT_PARAMETERS, hex_width_mm: NaN } },
      { levels: [0, 0, 0, 0, 0] },
      { levels: [0, 0, 0, 0, 0, -1] },
      { levels: [0, 0, 0, 0, 0, 1.5] },
      { levels: [0, 0, 0, 0, 0, 2 ** 53] },
      { levels: [0, 0, 0, 0, 0, '1' as unknown as number] },
      { faceRef: [0, 0, 0, 0, 0, INHERIT_REF] },
      { faceRef: [0, 0, 0, 0, 0, 99] },
      { faceRef: [0, 0, 0, 0, 0, 1.5] },
      { wallRef: [-1, -1, -1, -1, -1, -2] },
      { wallRef: [-1, -1, -1, -1, -1, 11] },
      { grooveRef: 99 },
      { grooveRef: INHERIT_REF },
      { grooveColorEnabled: 'true' as unknown as boolean },
      { grooveColorDepthMm: -0.1 },
      { grooveColorDepthMm: Infinity },
    ];
    for (const over of bad) expect(() => Project.fromState(state(over)), JSON.stringify(over)).toThrow(ValidationError);
  });

  it('accepts very tall safe-integer levels', () => {
    const q = Project.fromState(state({ levels: [0, 0, 0, 0, 0, Number.MAX_SAFE_INTEGER] }));
    expect(q.maxLevel()).toBe(Number.MAX_SAFE_INTEGER);
  });
});
