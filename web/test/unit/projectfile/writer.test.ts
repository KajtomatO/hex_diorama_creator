// The writer: §9 layout, and Python json.dump(indent=2, ensure_ascii=True) spelling of floats and strings.
import { describe, expect, it } from 'vitest';
import { loadProject, pyFloatRepr, pyString, saveProject } from '../../../src/core/io/projectFile';
import { Project } from '../../../src/core/model';

describe('pyFloatRepr matches Python repr(float)', () => {
  // Expected strings produced by CPython's repr().
  const cases: [number, string][] = [
    [8, '8.0'],
    [5.5, '5.5'],
    [0.1, '0.1'],
    [1e-5, '1e-05'],
    [0.0001, '0.0001'],
    [0.00012345, '0.00012345'],
    [1e16, '1e+16'],
    [1e15, '1000000000000000.0'],
    [123456789.125, '123456789.125'],
    [1.5e300, '1.5e+300'],
    [2.9999999999999996, '2.9999999999999996'],
    [-0.5, '-0.5'],
    [0, '0.0'],
    [-0, '-0.0'],
    [1e22, '1e+22'],
    [5e-324, '5e-324'],
    [0.3, '0.3'],
    [1 / 3, '0.3333333333333333'],
    [-1.25e-7, '-1.25e-07'],
    [9007199254740993, '9007199254740992.0'],
    [1234567890123456.7, '1234567890123456.8'],
    [12345678901234567, '1.2345678901234568e+16'],
    [NaN, 'NaN'],
    [Infinity, 'Infinity'],
    [-Infinity, '-Infinity'],
  ];
  for (const [x, want] of cases) it(`${want}`, () => expect(pyFloatRepr(x)).toBe(want));
});

it('pyString escapes like ensure_ascii=True', () => {
  const s = 'a"b\\c/\b\f\n\r\t\u0001\u001f\u007f\u0080é€😀\ud800';
  // Written with doubled backslashes: a raw template would be cooked by the transform.
  expect(pyString(s)).toBe('"a\\"b\\\\c/\\b\\f\\n\\r\\t\\u0001\\u001f\\u007f\\u0080\\u00e9\\u20ac\\ud83d\\ude00\\ud800"');
  expect(JSON.parse(pyString(s))).toBe(s);
});

describe('saveProject layout (§9)', () => {
  it('writes keys in the §9 order, 2-space indent, every element on its own line, no trailing newline', () => {
    const p = Project.create({ cols: 1, rows: 2, name: 'N' });
    p.addColor([1, 2, 3], 'Imp', 'imported', 4);
    const text = saveProject(p);
    expect(Object.keys(JSON.parse(text))).toEqual([
      'format_version',
      'name',
      'grid',
      'parameters',
      'palette',
      'groove_ref',
      'groove_color_enabled',
      'groove_color_depth_mm',
      'levels',
      'face_ref',
      'wall_ref',
    ]);
    expect(text.startsWith('{\n  "format_version": 2,\n  "name": "N",\n  "grid": {\n    "cols": 1,\n    "rows": 2\n  },\n')).toBe(true);
    expect(text).toContain('  "parameters": {\n    "hex_width_mm": 8.0,\n    "hex_height_mm": 5.5,\n');
    expect(text).toContain('"groove_color_depth_mm": 0.5,\n  "levels": [\n    [\n      0,\n      0\n    ]\n  ],');
    expect(text.endsWith('\n  "wall_ref": [\n    [\n      -1,\n      -1\n    ]\n  ]\n}')).toBe(true);
  });

  it('writes colors upper case, and import_index only on imported colors, last', () => {
    const p = Project.create({ cols: 1, rows: 1 });
    p.addColor([0xab, 0xcd, 0xef], 'Imp', 'imported', 4);
    const palette = JSON.parse(saveProject(p)).palette as Record<string, unknown>[];
    expect(palette[0]).toEqual({ id: 1, rgb: '#3FA34D', name: 'Green', source: 'builtin' });
    expect(Object.keys(palette[0])).toEqual(['id', 'rgb', 'name', 'source']);
    expect(palette[10]).toEqual({ id: 11, rgb: '#ABCDEF', name: 'Imp', source: 'imported', import_index: 4 });
    expect(Object.keys(palette[10])).toEqual(['id', 'rgb', 'name', 'source', 'import_index']);
  });

  it('writes per-hex arrays [col][row]', () => {
    const p = Project.create({ cols: 3, rows: 2 });
    p.setLevel([2, 1], 9);
    p.setFaceRef([0, 1], 4);
    p.setWallRef([1, 0], 0);
    const d = JSON.parse(saveProject(p));
    expect(d.levels).toEqual([[0, 0], [0, 0], [0, 9]]);
    expect(d.face_ref).toEqual([[0, 4], [0, 0], [0, 0]]);
    expect(d.wall_ref).toEqual([[-1, -1], [0, -1], [-1, -1]]);
  });

  it('writes the largest safe level as plain digits', () => {
    const p = Project.create({ cols: 1, rows: 1 });
    p.setLevel([0, 0], Number.MAX_SAFE_INTEGER);
    expect(saveProject(p)).toContain('\n      9007199254740991\n');
    expect(loadProject(saveProject(p)).project.levelAt(0, 0)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('compact output (autosave, PLAN.md D30) has no whitespace and loads to the same state', () => {
    const p = Project.create({ cols: 2, rows: 2, name: 'a bé' });
    p.setLevel([1, 1], 3);
    const compact = saveProject(p, { compact: true });
    expect(compact).not.toMatch(/\n|": /);
    expect(JSON.parse(compact)).toEqual(JSON.parse(saveProject(p)));
    expect(loadProject(compact).project.toState()).toEqual(p.toState());
  });
});
