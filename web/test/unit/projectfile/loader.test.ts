// The reader's rules: §9.1 fatal cases and repairs, and every PLAN.md D16 / D17 decision that replaces the
// "Not validated by the current loader" behaviour of the Python app (each test names the Python behaviour).
import { describe, expect, it } from 'vitest';
import { ProjectFileError, loadProject, saveProject } from '../../../src/core/io/projectFile';
import { DEFAULT_REF, INHERIT_REF, MAX_COLOR_ID, Project, STARTING_PALETTE } from '../../../src/core/model';

type Doc = Record<string, any>;

/** A valid v2 document: 2×2, starting palette plus an imported color 11, a few refs set. */
function baseDoc(): Doc {
  const p = Project.create({ cols: 2, rows: 2, name: 'Base' });
  const imp = p.addColor([9, 8, 7], 'Imp', 'imported', 2);
  p.setFaceRef([1, 1], imp.id);
  p.setWallRef([0, 1], 3);
  p.setLevel([1, 0], 2);
  return JSON.parse(saveProject(p));
}

function loadDoc(doc: Doc) {
  return loadProject(JSON.stringify(doc));
}

function edited(edit: (d: Doc) => void): Doc {
  const d = baseDoc();
  edit(d);
  return d;
}

function expectFatal(text: string, pattern: RegExp): void {
  let err: unknown;
  try {
    loadProject(text);
  } catch (e) {
    err = e;
  }
  expect(err).toBeInstanceOf(ProjectFileError);
  expect((err as Error).message).toMatch(pattern);
  expect((err as Error).message).not.toMatch(/internal error/);
}

const fatalDoc = (edit: (d: Doc) => void, pattern: RegExp) => expectFatal(JSON.stringify(edited(edit)), pattern);

describe('fatal: the file is refused (§9.1)', () => {
  it('is not text', () => expectFatal(42 as unknown as string, /not text/));
  it('is not JSON', () => {
    expectFatal('', /not valid JSON/);
    expectFatal('{"format_version": 2,', /not valid JSON/);
    expectFatal('{"a": NaNa}', /not valid JSON/);
  });
  it('top level is not an object', () => {
    for (const t of ['[]', '[1]', '2', 'null', '"x"', 'true']) expectFatal(t, /top-level JSON must be an object/);
  });
  it('format_version is not 1 or 2', () => {
    for (const v of [undefined, null, 0, 3, 999, '2', 2.5, true]) {
      fatalDoc((d) => (v === undefined ? delete d.format_version : (d.format_version = v)), /unsupported format_version/);
    }
  });
  it('grid is missing or invalid', () => {
    fatalDoc((d) => delete d.grid, /invalid grid/);
    for (const g of [null, [], 5, {}, { cols: 2 }, { cols: 0, rows: 2 }, { cols: 51, rows: 2 }, { cols: 2, rows: -1 }]) {
      fatalDoc((d) => (d.grid = g), /invalid grid/);
    }
  });
  it('D17: non-integer or non-number cols/rows are refused (Python: 2.9 -> 2, "2" -> 2)', () => {
    for (const g of [{ cols: 2.9, rows: 2 }, { cols: '2', rows: 2 }, { cols: 2, rows: true }, { cols: 2, rows: null }]) {
      fatalDoc((d) => (d.grid = g), /invalid grid: (cols|rows) must be an integer/);
    }
  });
  it('parameters missing, not an object, unknown name, string / null value, or breaking §4.2', () => {
    fatalDoc((d) => delete d.parameters, /invalid parameters/);
    fatalDoc((d) => (d.parameters = null), /invalid parameters/);
    fatalDoc((d) => (d.parameters = [8, 5.5]), /invalid parameters/);
    fatalDoc((d) => (d.parameters.colour = 1), /invalid parameters: unknown parameter\(s\): colour/);
    fatalDoc((d) => (d.parameters.hex_width_mm = '8'), /invalid parameters: hex_width_mm must be a finite number/);
    fatalDoc((d) => (d.parameters.hex_width_mm = null), /invalid parameters: hex_width_mm must be a finite number/);
    fatalDoc((d) => (d.parameters.hex_width_mm = true), /invalid parameters: hex_width_mm must be a finite number/);
    fatalDoc((d) => (d.parameters.hex_height_mm = 0), /invalid parameters: hex_height_mm must be > 0/);
    fatalDoc((d) => (d.parameters.groove_width_mm = 9), /invalid parameters: groove_width_mm must be < hex_width_mm/);
    fatalDoc((d) => (d.parameters.groove_depth_mm = 2), /invalid parameters: groove_depth_mm must be < plate/);
  });
  it('D17: NaN / Infinity parameters (literals Python reads and writes) are refused as non-finite, not as "not JSON"', () => {
    const text = saveProject(Project.create({ cols: 1, rows: 1 }));
    expectFatal(text.replace('"hex_width_mm": 8.0', '"hex_width_mm": NaN'), /invalid parameters: hex_width_mm must be a finite number > 0, got NaN/);
    expectFatal(text.replace('"hex_height_mm": 5.5', '"hex_height_mm": Infinity'), /hex_height_mm must be a finite number > 0, got Infinity/);
    expectFatal(text.replace('"groove_depth_mm": 0.4', '"groove_depth_mm": -Infinity'), /groove_depth_mm must be a finite number > 0, got -Infinity/);
    // The literals are only recognised outside strings: a name spelling them stays text.
    const named = text.replace('"name": "Untitled"', '"name": "NaN Infinity -Infinity"');
    expect(loadProject(named).project.name).toBe('NaN Infinity -Infinity');
    expectFatal(named.replace('"hex_width_mm": 8.0', '"hex_width_mm": NaN'), /got NaN/);
  });
  it('levels missing or of the wrong shape', () => {
    fatalDoc((d) => delete d.levels, /levels missing/);
    fatalDoc((d) => (d.levels = [[0, 0]]), /levels shape \(1, 2\) does not match grid \(2, 2\)/);
    fatalDoc((d) => (d.levels = [[0, 0], [0, 0], [0, 0]]), /levels shape \(3, 2\)/);
    fatalDoc((d) => (d.levels = [0, 0, 0, 0]), /levels shape \(4,\)/);
    fatalDoc((d) => (d.levels = []), /levels shape \(0,\)/);
    fatalDoc((d) => (d.levels = 0), /levels shape \(\)/);
    fatalDoc((d) => (d.levels = [[[0], [0]], [[0], [0]]]), /levels shape \(2, 2, 1\)/);
    fatalDoc((d) => (d.levels = null), /levels shape \(\)/);
  });
  it('D17: ragged or malformed levels are refused (Python crashed with an unhandled error)', () => {
    fatalDoc((d) => (d.levels = [[0, 0], [0]]), /levels shape does not match grid \(2, 2\): the array is ragged/);
    fatalDoc((d) => (d.levels = [[0, 0], 5]), /ragged/);
    fatalDoc((d) => (d.levels[1][0] = []), /ragged/);
    fatalDoc((d) => (d.levels = { 0: [0, 0], 1: [0, 0] }), /levels shape \(\)/);
    for (const v of ['1', null, true, {}]) fatalDoc((d) => (d.levels[1][0] = v), /level at \(1, 0\) must be a whole number/);
  });
  it('D17: non-integer levels are refused (Python truncated 1.7 to 1)', () => {
    fatalDoc((d) => (d.levels[0][1] = 1.7), /level at \(0, 1\) must be a whole number, got 1.7/);
  });
  it('D17 / D32: levels that are not safe integers are refused (Python wrapped 1e30 to a negative level)', () => {
    fatalDoc((d) => (d.levels[0][0] = 1e30), /must be a whole number, got 1e\+30/);
    fatalDoc((d) => (d.levels[0][0] = 2 ** 53), /must be a whole number/);
    expectFatal(JSON.stringify(baseDoc()).replace('"levels":[[0,0]', '"levels":[[NaN,0]'), /level at \(0, 0\) must be a whole number, got NaN/);
    expectFatal(JSON.stringify(baseDoc()).replace('"levels":[[0,0]', '"levels":[[1e400,0]'), /got Infinity/);
    // The largest safe integer is fine (no level cap).
    expect(loadDoc(edited((d) => (d.levels[0][0] = Number.MAX_SAFE_INTEGER))).project.levelAt(0, 0)).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe('repairs (§9.1)', () => {
  it('a valid file loads without warnings, a BOM is ignored', () => {
    expect(loadDoc(baseDoc()).warnings).toEqual([]);
    expect(loadProject('﻿' + JSON.stringify(baseDoc())).warnings).toEqual([]);
  });
  it('negative levels clamp to 0 with one warning; -0 is 0', () => {
    const r = loadDoc(edited((d) => ((d.levels[0][0] = -3), (d.levels[1][1] = -1), (d.levels[0][1] = -0))));
    expect([...r.project.levels]).toEqual([0, 0, 2, 0]);
    expect(Object.is(r.project.levels[1], -0)).toBe(false);
    expect(r.warnings).toEqual(['clamped 2 negative level(s) to 0']);
  });
  it('malformed palette entries are skipped, one warning with a count', () => {
    const r = loadDoc(
      edited((d) =>
        d.palette.push(
          'x',
          null,
          [1],
          { rgb: '#000000' },
          { id: 50, rgb: '#00000' },
          { id: 51, rgb: '#0000001' },
          { id: 52, rgb: '#00000080' }, // an alpha byte is not a file color
          { id: 53, rgb: null },
          { id: 54, rgb: '#000000', source: 'alien' },
          { id: 55, rgb: '#000000', source: null },
          { id: '56', rgb: '#000000' }, // D17: no numeric strings (Python: int("56"))
          { id: 57.5, rgb: '#000000' }, // D17: no truncation (Python: 57)
          { id: MAX_COLOR_ID + 1, rgb: '#000000' }, // does not fit the Int32 reference arrays
        ),
      ),
    );
    expect(r.warnings).toEqual(['ignored 13 malformed palette entries']);
    expect(r.project.palette.size).toBe(11);
  });
  it('palette rgb accepts lower case, no "#", surrounding blanks; name/source default to "" / builtin', () => {
    const r = loadDoc(edited((d) => d.palette.push({ id: 60, rgb: ' abcdef ' }, { id: 61, rgb: '#a1B2c3', name: 'n' })));
    expect(r.warnings).toEqual([]);
    expect(r.project.palette.byId(60)).toEqual({ id: 60, rgb: [0xab, 0xcd, 0xef], name: '', source: 'builtin' });
    expect(r.project.palette.byId(61).rgb).toEqual([0xa1, 0xb2, 0xc3]);
  });
  it('a missing, non-array, empty or fully skipped palette becomes the starting palette', () => {
    for (const [pal, warnings] of [
      [undefined, ['missing/empty palette; using the starting palette']],
      [{}, ['missing/empty palette; using the starting palette']],
      [[], ['missing/empty palette; using the starting palette']],
      [[{ id: 0, rgb: '#000000' }], ['ignored 1 palette entry with an id below 1', 'missing/empty palette; using the starting palette']],
    ] as const) {
      const r = loadDoc(edited((d) => (pal === undefined ? delete d.palette : (d.palette = pal))));
      expect(r.warnings).toEqual(expect.arrayContaining([...warnings]));
      expect(r.project.palette.colors).toEqual(STARTING_PALETTE);
      expect(r.project.palette.nextId).toBe(11);
      // refs to colors that no longer exist (imported 11) are repaired
      expect(r.project.faceRefAt(1, 1)).toBe(DEFAULT_REF);
    }
  });
  it('the id counter continues after the highest id', () => {
    const r = loadDoc(edited((d) => (d.palette = [{ id: 40, rgb: '#000000' }, { id: 5, rgb: '#FFFFFF' }])));
    expect(r.project.palette.nextId).toBe(41);
  });
  it('face/wall refs of the wrong rectangular shape fall back to all defaults, with a warning', () => {
    const r = loadDoc(edited((d) => ((d.face_ref = [[1, 1, 1]]), (d.wall_ref = [[0], [0]]))));
    expect([...r.project.faceRef]).toEqual([0, 0, 0, 0]);
    expect([...r.project.wallRef]).toEqual([-1, -1, -1, -1]);
    expect(r.warnings).toEqual([
      'face_ref shape (1, 3) != grid (2, 2); using defaults',
      'wall_ref shape (2, 1) != grid (2, 2); using defaults',
    ]);
  });
  it('missing or null face/wall refs are all defaults, silently', () => {
    const r = loadDoc(edited((d) => (delete d.face_ref, (d.wall_ref = null))));
    expect(r.warnings).toEqual([]);
    expect([...r.project.faceRef]).toEqual([0, 0, 0, 0]);
    expect([...r.project.wallRef]).toEqual([-1, -1, -1, -1]);
  });
  it('a reference to an unknown id, or INHERIT on a face, becomes the slot default', () => {
    const r = loadDoc(edited((d) => ((d.face_ref[0][0] = 999), (d.face_ref[0][1] = -1), (d.wall_ref[1][0] = 999), (d.wall_ref[1][1] = -2))));
    expect(r.project.faceRefAt(0, 0)).toBe(DEFAULT_REF);
    expect(r.project.faceRefAt(0, 1)).toBe(DEFAULT_REF);
    expect(r.project.wallRefAt(1, 0)).toBe(INHERIT_REF);
    expect(r.project.wallRefAt(1, 1)).toBe(INHERIT_REF);
    expect(r.warnings).toEqual(['repaired 2 invalid face reference(s)', 'repaired 2 invalid wall reference(s)']);
  });
  it('an invalid integer groove_ref becomes DEFAULT silently; missing or null too', () => {
    for (const g of [999, -1, 0, null, undefined]) {
      const r = loadDoc(edited((d) => (g === undefined ? delete d.groove_ref : (d.groove_ref = g))));
      expect(r.project.grooveRef).toBe(DEFAULT_REF);
      expect(r.warnings).toEqual([]);
    }
    expect(loadDoc(edited((d) => (d.groove_ref = 11))).project.grooveRef).toBe(11);
  });
  it('a negative groove_color_depth_mm becomes 0 with a warning; missing optional groove fields take defaults', () => {
    const r = loadDoc(edited((d) => (d.groove_color_depth_mm = -1)));
    expect(r.project.grooveColorDepthMm).toBe(0);
    expect(r.warnings).toEqual(['clamped negative groove_color_depth_mm (-1.0) to 0']);
    const m = loadDoc(edited((d) => (delete d.groove_color_depth_mm, delete d.groove_color_enabled, delete d.name)));
    expect([m.project.grooveColorDepthMm, m.project.grooveColorEnabled, m.project.name, m.warnings]).toEqual([0.5, true, 'Untitled', []]);
  });
  it('"parameters": {} loads with the §4.2 defaults; a single missing one takes its default', () => {
    expect(loadDoc(edited((d) => (d.parameters = {}))).project.params).toEqual({
      hex_width_mm: 8,
      hex_height_mm: 5.5,
      plate_min_thickness_mm: 2,
      groove_width_mm: 0.5,
      groove_depth_mm: 0.4,
    });
    expect(loadDoc(edited((d) => (d.parameters = { hex_height_mm: 3 }))).project.params.hex_height_mm).toBe(3);
  });
});

describe('PLAN.md D17 rules replacing the unvalidated Python behaviour', () => {
  it('palette entries with id 0 or -1 are skipped with a warning (Python kept them)', () => {
    const r = loadDoc(edited((d) => d.palette.unshift({ id: 0, rgb: '#111111' }, { id: -1, rgb: '#222222' })));
    expect(r.warnings).toEqual(['ignored 2 palette entries with an id below 1']);
    expect(r.project.palette.defaultColor().id).toBe(1);
  });
  it('a duplicate id keeps the first entry, skips the rest, warns (Python kept both)', () => {
    const r = loadDoc(edited((d) => d.palette.push({ id: 3, rgb: '#123456', name: 'dup' }, { id: 3, rgb: '#654321' })));
    expect(r.warnings).toEqual(['ignored 2 palette entries with a duplicate id']);
    expect(r.project.palette.byId(3).name).toBe('Light Grey');
    expect(r.project.palette.size).toBe(11);
    expect(r.project.wallRgb(r.project.hexIdAt(0, 1))).toEqual([200, 200, 200]);
  });
  it('an imported entry without a usable import_index loads as builtin with a warning', () => {
    for (const idx of [undefined, null, -1, 1.5, '2', true]) {
      const r = loadDoc(edited((d) => (idx === undefined ? delete d.palette[10].import_index : (d.palette[10].import_index = idx))));
      expect(r.project.palette.byId(11)).toEqual({ id: 11, rgb: [9, 8, 7], name: 'Imp', source: 'builtin' });
      expect(r.warnings).toEqual(['loaded 1 imported palette color(s) without a valid import_index as builtin']);
      expect(r.project.faceRefAt(1, 1)).toBe(11); // references still resolve
    }
  });
  it('an import_index of -0 (found by the fuzz test) is slot 0, and re-saves as 0', () => {
    const r = loadProject(JSON.stringify(baseDoc()).replace('"import_index":2', '"import_index":-0'));
    expect(r.warnings).toEqual([]);
    expect(Object.is(r.project.palette.byId(11).importIndex, 0)).toBe(true);
    expect(saveProject(r.project)).toContain('"import_index": 0\n');
  });
  it('an import_index on a builtin entry is dropped silently (no build wrote one, none used it)', () => {
    const r = loadDoc(edited((d) => (d.palette[0].import_index = 3)));
    expect(r.warnings).toEqual([]);
    expect(r.project.palette.byId(1)).toEqual({ id: 1, rgb: [63, 163, 77], name: 'Green', source: 'builtin' });
  });
  it('a palette name that is not text becomes "" with a warning (Python: str(), so null -> "None")', () => {
    const r = loadDoc(edited((d) => ((d.palette[1].name = null), (d.palette[2].name = 5))));
    expect(r.project.palette.byId(2).name).toBe('');
    expect(r.project.palette.byId(3).name).toBe('');
    expect(r.warnings).toEqual(['cleared 2 palette color name(s) that were not text']);
  });
  it('non-integer or malformed references fall back to the slot default with a warning (Python truncated 1.9 to 1 or crashed)', () => {
    const r = loadDoc(edited((d) => ((d.face_ref[0][0] = 1.9), (d.face_ref[0][1] = '3'), (d.face_ref[1][0] = null), (d.wall_ref[0][0] = true), (d.wall_ref[1][1] = { id: 2 }))));
    expect([...r.project.faceRef]).toEqual([0, 0, 0, 11]);
    expect([...r.project.wallRef]).toEqual([-1, 3, -1, -1]);
    expect(r.warnings).toEqual(['repaired 3 invalid face reference(s)', 'repaired 2 invalid wall reference(s)']);
  });
  it('ragged or non-array reference grids fall back to all defaults with a warning (Python crashed)', () => {
    const r = loadDoc(edited((d) => ((d.face_ref = [[0, 4], [0]]), (d.wall_ref = 'none'))));
    expect([...r.project.faceRef]).toEqual([0, 0, 0, 0]);
    expect([...r.project.wallRef]).toEqual([-1, -1, -1, -1]);
    expect(r.warnings).toEqual(['face_ref is ragged or mixes lists and values; using defaults', 'wall_ref shape () != grid (2, 2); using defaults']);
  });
  it('a non-integer or malformed groove_ref becomes DEFAULT with a warning (Python truncated)', () => {
    for (const g of [11.5, '11', true, [11], { id: 11 }]) {
      const r = loadDoc(edited((d) => (d.groove_ref = g)));
      expect(r.project.grooveRef).toBe(DEFAULT_REF);
      expect(r.warnings).toHaveLength(1);
      expect(r.warnings[0]).toMatch(/^repaired invalid groove_ref .* to the default color$/);
    }
  });
  it('a non-boolean groove_color_enabled becomes true with a warning (Python: "false" enabled it)', () => {
    for (const v of ['false', 0, 1, null, 'true', []]) {
      const r = loadDoc(edited((d) => (d.groove_color_enabled = v)));
      expect(r.project.grooveColorEnabled).toBe(true);
      expect(r.warnings).toEqual([`groove_color_enabled ${JSON.stringify(v)} is not true/false; using true`]);
    }
    expect(loadDoc(edited((d) => (d.groove_color_enabled = false))).project.grooveColorEnabled).toBe(false);
  });
  it('a non-string name becomes "Untitled" with a warning (Python: null became "None")', () => {
    for (const v of [null, 42, ['a'], { n: 1 }, true]) {
      const r = loadDoc(edited((d) => (d.name = v)));
      expect(r.project.name).toBe('Untitled');
      expect(r.warnings).toEqual([`project name ${JSON.stringify(v)} is not text; using "Untitled"`]);
    }
  });
  it('a non-numeric or non-finite groove_color_depth_mm becomes 0.5 with a warning (Python: silently)', () => {
    for (const v of ['0.8', null, true, [1]]) {
      const r = loadDoc(edited((d) => (d.groove_color_depth_mm = v)));
      expect(r.project.grooveColorDepthMm).toBe(0.5);
      expect(r.warnings).toEqual([`groove_color_depth_mm ${JSON.stringify(v)} is not a number; using 0.5`]);
    }
    const text = JSON.stringify(baseDoc());
    for (const lit of ['NaN', 'Infinity', '-Infinity']) {
      const r = loadProject(text.replace('"groove_color_depth_mm":0.5', `"groove_color_depth_mm":${lit}`));
      expect(r.project.grooveColorDepthMm).toBe(0.5);
      expect(r.warnings).toEqual([`groove_color_depth_mm ${lit} is not a number; using 0.5`]);
    }
  });
});

describe('v1 migration (§9.2) and PLAN.md D16', () => {
  const v1 = (extra: Doc): Doc => ({
    format_version: 1,
    grid: { cols: 2, rows: 1 },
    parameters: {},
    levels: [[0], [3]],
    ...extra,
  });

  it('visits hexes in hex-id order, face before wall, naming new entries "Color N" by position', () => {
    const r = loadDoc(v1({ colors: [['#0000FF'], ['#FF0000']], wall_colors: [['#00FF00'], ['#0000FF']], groove_color: '#FF0000' }));
    const p = r.project;
    expect(p.palette.colors.map((c) => [c.id, c.name, [...c.rgb]])).toEqual([
      [1, 'Default', [200, 200, 200]],
      [2, 'Color 2', [0, 0, 255]],
      [3, 'Color 3', [0, 255, 0]],
      [4, 'Color 4', [255, 0, 0]],
    ]);
    expect([...p.faceRef]).toEqual([2, 4]);
    expect([...p.wallRef]).toEqual([3, 2]);
    expect(p.grooveRef).toBe(4);
    expect(p.palette.nextId).toBe(5);
    expect(r.warnings).toEqual(['migrated v1 project to palette format (4 colors)']);
  });

  it('the default fill maps to DEFAULT for faces, walls and the groove', () => {
    const r = loadDoc(v1({ colors: [['#C8C8C8'], ['#c8c8c8']], wall_colors: [['C8C8C8'], [null]], groove_color: '#C8C8C8' }));
    expect([...r.project.faceRef]).toEqual([0, 0]);
    expect([...r.project.wallRef]).toEqual([0, -1]);
    expect(r.project.grooveRef).toBe(DEFAULT_REF);
    expect(r.project.palette.size).toBe(1);
  });

  it('D16: a missing (or null) groove_color gets (70,70,70), not the default fill', () => {
    for (const extra of [{}, { groove_color: null }]) {
      const r = loadDoc(v1(extra));
      expect(r.project.grooveRgb(0)).toEqual([70, 70, 70]);
      expect(r.project.palette.byId(r.project.grooveRef).name).toBe('Color 2');
      expect(r.warnings).toEqual(['migrated v1 project to palette format (2 colors)']);
    }
  });

  it('D16: unparseable colors are counted in a warning; faces -> default, walls -> inherit, groove -> (70,70,70)', () => {
    const r = loadDoc(v1({ colors: [['zz'], [7]], wall_colors: [['#1234'], [false]], groove_color: 'nope' }));
    expect([...r.project.faceRef]).toEqual([0, 0]);
    expect([...r.project.wallRef]).toEqual([-1, -1]);
    expect(r.project.grooveRgb(0)).toEqual([70, 70, 70]);
    expect(r.warnings).toEqual(['repaired 5 invalid hex color(s) during migration', 'migrated v1 project to palette format (2 colors)']);
  });

  it('missing or short color arrays mean default / inherit and are not counted', () => {
    const r = loadDoc(v1({ colors: [['#010101']], wall_colors: 'x', groove_color: '#464646' }));
    expect([...r.project.faceRef]).toEqual([2, 0]);
    expect([...r.project.wallRef]).toEqual([-1, -1]);
    expect(r.warnings).toEqual(['migrated v1 project to palette format (3 colors)']);
  });

  it('applies the same level, groove-setting, name and parameter rules as v2, and ignores v2 color keys', () => {
    const r = loadDoc(v1({ levels: [[-2], [1]], groove_color_enabled: 'no', groove_color_depth_mm: -1, name: 7, palette: [{ id: 5, rgb: '#000000' }], face_ref: [[5], [5]] }));
    expect([...r.project.levels]).toEqual([0, 1]);
    expect(r.project.grooveColorEnabled).toBe(true);
    expect(r.project.grooveColorDepthMm).toBe(0);
    expect(r.project.name).toBe('Untitled');
    expect(r.project.palette.contains(5)).toBe(false);
    expect([...r.project.faceRef]).toEqual([0, 0]);
    expect(r.warnings).toEqual([
      'project name 7 is not text; using "Untitled"',
      'clamped 1 negative level(s) to 0',
      'groove_color_enabled "no" is not true/false; using true',
      'clamped negative groove_color_depth_mm (-1.0) to 0',
      'migrated v1 project to palette format (2 colors)',
    ]);
    fatalV1();
  });

  function fatalV1(): void {
    expectFatal(JSON.stringify(v1({ levels: [[0]] })), /levels shape \(1, 1\) does not match grid \(2, 1\)/);
    expectFatal(JSON.stringify(v1({ parameters: { hex_width_mm: -1 } })), /invalid parameters/);
  }

  it('saving always writes version 2', () => {
    expect(JSON.parse(saveProject(loadDoc(v1({})).project)).format_version).toBe(2);
  });
});

it('the loaded project is clean of events and independent of the parsed text', () => {
  const r = loadDoc(baseDoc());
  let events = 0;
  r.project.subscribe(() => events++);
  expect(events).toBe(0);
  expect(Object.isFrozen(r.warnings)).toBe(true);
});
