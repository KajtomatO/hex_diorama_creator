// Port of tests/model/test_palette.py (palette-only parts; the project-level ones live in project.test.ts),
// plus every §4.4 operation and the hex color helpers.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REF,
  INHERIT_REF,
  MAX_COLOR_ID,
  Palette,
  type PaletteColor,
  STARTING_PALETTE,
  makeColor,
  parseHexColor,
  rgbToHex,
  ValidationError,
} from '../../../src/core/model';

const ids = (p: Palette): number[] => p.colors.map((c) => c.id);

describe('starting palette (§4.4)', () => {
  it('matches the §4.4 table exactly', () => {
    expect(STARTING_PALETTE.map((c) => [c.id, c.name, [...c.rgb], c.source])).toEqual([
      [1, 'Green', [63, 163, 77], 'builtin'],
      [2, 'Dark Grey', [70, 70, 70], 'builtin'],
      [3, 'Light Grey', [200, 200, 200], 'builtin'],
      [4, 'Light Green', [110, 160, 90], 'builtin'],
      [5, 'Earth Brown', [150, 120, 80], 'builtin'],
      [6, 'Dark Brown', [90, 70, 50], 'builtin'],
      [7, 'Water Blue', [70, 110, 160], 'builtin'],
      [8, 'Sand', [200, 180, 110], 'builtin'],
      [9, 'Objective Red', [180, 70, 60], 'builtin'],
      [10, 'Near White', [210, 210, 210], 'builtin'],
    ]);
    expect(STARTING_PALETTE.every((c) => !('importIndex' in c))).toBe(true);
  });

  it('green is first and the default; next id is 11', () => {
    const pal = Palette.starting();
    expect(pal.size).toBe(10);
    expect(pal.defaultColor().name).toBe('Green');
    expect(pal.defaultColor().rgb).toEqual([63, 163, 77]);
    expect(pal.nextId).toBe(11);
  });

  it('each call is an independent copy', () => {
    const a = Palette.starting();
    const b = Palette.starting();
    a.rename(1, 'Changed');
    expect(b.byId(1).name).toBe('Green');
    expect(STARTING_PALETTE[0].name).toBe('Green');
  });
});

describe('Palette', () => {
  it('add appends and returns a fresh id', () => {
    const pal = Palette.starting();
    const n = pal.size;
    const a = pal.add([1, 2, 3], 'A');
    const b = pal.add([4, 5, 6], 'B');
    expect(a.id).not.toBe(b.id);
    expect(pal.size).toBe(n + 2);
    expect(pal.byId(a.id).rgb).toEqual([1, 2, 3]);
    expect(pal.indexOf(b.id)).toBe(n + 1);
    expect(a.source).toBe('builtin');
  });

  it('ids stay stable across move and setRgb', () => {
    const pal = Palette.starting();
    const { id } = pal.add([10, 10, 10], 'X');
    pal.move(id, 0);
    pal.setRgb(id, [20, 20, 20]);
    expect(pal.byId(id).rgb).toEqual([20, 20, 20]);
    expect(pal.indexOf(id)).toBe(0);
    expect(pal.defaultColor().id).toBe(id);
  });

  it('refuses to remove the last color', () => {
    const pal = new Palette([STARTING_PALETTE[0]], 99);
    expect(() => pal.remove(pal.colors[0].id)).toThrow(ValidationError);
    expect(pal.size).toBe(1);
  });

  it('refuses to be built empty or with duplicate / sentinel ids', () => {
    expect(() => new Palette([])).toThrow(ValidationError);
    expect(() => new Palette([STARTING_PALETTE[0], STARTING_PALETTE[0]])).toThrow(/duplicate/);
    expect(() => new Palette([{ ...STARTING_PALETTE[0], id: 0 }])).toThrow(ValidationError);
    expect(() => new Palette([{ ...STARTING_PALETTE[0], id: -1 }])).toThrow(ValidationError);
    expect(() => new Palette([{ ...STARTING_PALETTE[0], id: 1.5 }])).toThrow(ValidationError);
    expect(() => new Palette([{ ...STARTING_PALETTE[0], id: MAX_COLOR_ID + 1 }])).toThrow(ValidationError);
  });

  it('continues the id counter after the highest id (§9.1)', () => {
    const pal = new Palette([{ ...STARTING_PALETTE[0], id: 7 }, { ...STARTING_PALETTE[1], id: 3 }]);
    expect(pal.nextId).toBe(8);
    expect(new Palette([{ ...STARTING_PALETTE[0], id: 7 }], 20).nextId).toBe(20);
  });

  it('remove returns the entry and its position; ids are never reused', () => {
    const pal = Palette.starting();
    const added = pal.add([1, 1, 1], 'X');
    const { color, position } = pal.remove(added.id);
    expect(color).toBe(added);
    expect(position).toBe(10);
    expect(pal.contains(added.id)).toBe(false);
    expect(pal.add([2, 2, 2], 'Y').id).toBe(added.id + 1);
  });

  it('insert restores an entry with its original id and keeps the counter ahead', () => {
    const pal = Palette.starting();
    const { color, position } = pal.remove(3);
    pal.insert(color, position);
    expect(ids(pal)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(pal.byId(3)).toEqual(color);
    // an entry from "the future" (redo of an add after the counter was reset by a reload) moves the counter on
    pal.insert(makeColor(40, [1, 2, 3], 'Far'), 99);
    expect(pal.indexOf(40)).toBe(10);
    expect(pal.nextId).toBe(41);
  });

  it('insert clamps the position and refuses an id already present', () => {
    const pal = Palette.starting();
    const { color } = pal.remove(5);
    pal.insert(color, -3);
    expect(pal.indexOf(5)).toBe(0);
    expect(() => pal.insert(color, 0)).toThrow(/already/);
  });

  it('move clamps the position to the list', () => {
    const pal = Palette.starting();
    pal.move(1, 100);
    expect(pal.indexOf(1)).toBe(9);
    pal.move(1, -5);
    expect(pal.indexOf(1)).toBe(0);
    pal.move(4, 1);
    expect(ids(pal)).toEqual([1, 4, 2, 3, 5, 6, 7, 8, 9, 10]);
    expect(() => pal.move(4, 1.5)).toThrow(ValidationError);
  });

  it('rename and setRgb edit in place and replace the frozen entry', () => {
    const pal = Palette.starting();
    const before = pal.byId(2);
    pal.rename(2, 'Slate');
    pal.setRgb(2, [1, 2, 3]);
    expect(pal.byId(2)).toEqual({ id: 2, rgb: [1, 2, 3], name: 'Slate', source: 'builtin' });
    expect(pal.indexOf(2)).toBe(1);
    expect(before.name).toBe('Dark Grey'); // a held entry never changes
    expect(Object.isFrozen(pal.byId(2))).toBe(true);
  });

  it('colors is a new frozen array after every change', () => {
    const pal = Palette.starting();
    const snap = pal.colors;
    expect(Object.isFrozen(snap)).toBe(true);
    pal.move(3, 0);
    expect(pal.colors).not.toBe(snap);
    expect(snap[0].id).toBe(1);
  });

  it('clamps rgb channels to 0..255 and truncates them; rejects non-finite channels', () => {
    const pal = Palette.starting();
    const c = pal.add([-20, 300, 12.9], 'Clamped');
    expect(c.rgb).toEqual([0, 255, 12]);
    expect(() => pal.add([NaN, 0, 0], 'Bad')).toThrow(ValidationError);
    expect(() => pal.add([0, 0], 'Bad')).toThrow(ValidationError);
  });

  it('records the import index on imported entries', () => {
    const pal = Palette.starting();
    const c = pal.add([1, 1, 1], 'Fil 1', 'imported', 3);
    expect(pal.byId(c.id).source).toBe('imported');
    expect(pal.byId(c.id).importIndex).toBe(3);
  });

  it('requires an import index exactly on imported entries', () => {
    const pal = Palette.starting();
    expect(() => pal.add([1, 1, 1], 'X', 'imported')).toThrow(ValidationError);
    expect(() => pal.add([1, 1, 1], 'X', 'imported', -1)).toThrow(ValidationError);
    expect(() => pal.add([1, 1, 1], 'X', 'builtin', 2)).toThrow(ValidationError);
    expect(() => pal.add([1, 1, 1], 'X', 'other' as 'builtin')).toThrow(ValidationError);
    expect(pal.size).toBe(10);
  });

  it('setImport pins and unpins (PLAN.md D14, D24)', () => {
    const pal = Palette.starting();
    pal.setImport(4, 2);
    expect(pal.byId(4)).toEqual({ id: 4, rgb: [110, 160, 90], name: 'Light Green', source: 'imported', importIndex: 2 });
    pal.setImport(4, 5);
    expect(pal.byId(4).importIndex).toBe(5);
    pal.setImport(4, undefined);
    expect(pal.byId(4)).toEqual({ id: 4, rgb: [110, 160, 90], name: 'Light Green', source: 'builtin' });
    expect('importIndex' in pal.byId(4)).toBe(false);
  });

  it('resolves references: DEFAULT to position 0, ids to their entry', () => {
    const pal = Palette.starting();
    expect(pal.rgbOf(DEFAULT_REF)).toEqual([63, 163, 77]);
    expect(pal.rgbOf(7)).toEqual([70, 110, 160]);
    expect(pal.resolveId(DEFAULT_REF)).toBe(1);
    pal.move(7, 0);
    expect(pal.rgbOf(DEFAULT_REF)).toEqual([70, 110, 160]);
    expect(pal.resolveId(DEFAULT_REF)).toBe(7);
    expect(() => pal.rgbOf(INHERIT_REF)).toThrow(ValidationError);
    expect(() => pal.rgbOf(999)).toThrow(ValidationError);
    expect(() => pal.resolveId(999)).toThrow(ValidationError);
  });

  it('queries: contains, find, byId, indexOf, hasRgb, findByRgb', () => {
    const pal = Palette.starting();
    expect(pal.contains(10)).toBe(true);
    expect(pal.contains(11)).toBe(false);
    expect(pal.find(11)).toBeUndefined();
    expect(() => pal.byId(11)).toThrow(ValidationError);
    expect(() => pal.indexOf(11)).toThrow(ValidationError);
    expect(pal.hasRgb([70, 70, 70])).toBe(true);
    expect(pal.hasRgb([71, 70, 70])).toBe(false);
    expect(pal.hasRgb([300, -1, 0])).toBe(false);
    pal.add([200, 200, 200], 'Dup of Light Grey');
    expect(pal.findByRgb([200, 200, 200])?.id).toBe(3); // first in position order
  });

  it('clone is independent and keeps the id counter', () => {
    const pal = Palette.starting();
    pal.remove(pal.add([1, 2, 3], 'Gone').id);
    const copy = pal.clone();
    expect(copy.colors).toEqual(pal.colors);
    expect(copy.nextId).toBe(12);
    copy.move(2, 0);
    copy.add([9, 9, 9], 'Z');
    expect(pal.indexOf(2)).toBe(1);
    expect(pal.size).toBe(10);
  });

  it('unknown ids throw for every edit', () => {
    const pal = Palette.starting();
    expect(() => pal.remove(99)).toThrow(ValidationError);
    expect(() => pal.setRgb(99, [0, 0, 0])).toThrow(ValidationError);
    expect(() => pal.rename(99, 'x')).toThrow(ValidationError);
    expect(() => pal.move(99, 0)).toThrow(ValidationError);
    expect(() => pal.setImport(99, 0)).toThrow(ValidationError);
  });
});

describe('hex colors', () => {
  it('rgbToHex writes upper-case #RRGGBB', () => {
    expect(rgbToHex([63, 163, 77])).toBe('#3FA34D');
    expect(rgbToHex([0, 0, 0])).toBe('#000000');
    expect(rgbToHex([255, 255, 255])).toBe('#FFFFFF');
    expect(rgbToHex([10, 11, 12])).toBe('#0A0B0C');
  });

  it('parseHexColor accepts the forms files and slicers write', () => {
    expect(parseHexColor('#3FA34D')).toEqual([63, 163, 77]);
    expect(parseHexColor('#3fa34d')).toEqual([63, 163, 77]);
    expect(parseHexColor('3FA34D')).toEqual([63, 163, 77]);
    expect(parseHexColor('  #3FA34D ')).toEqual([63, 163, 77]);
    expect(parseHexColor('#3FA34DFF')).toEqual([63, 163, 77]); // PrusaSlicer #RRGGBBAA, alpha dropped
    expect(parseHexColor('3FA34D80')).toEqual([63, 163, 77]);
  });

  it('parseHexColor returns null for anything else', () => {
    for (const bad of ['', '#', '#FFF', '#GGGGGG', '#12345', '#1234567', '#123456789', 'red', null, undefined, 0x3fa34d, ['#3FA34D']]) {
      expect(parseHexColor(bad)).toBeNull();
    }
  });

  it('round-trips every starting color', () => {
    for (const c of STARTING_PALETTE) expect(parseHexColor(rgbToHex(c.rgb))).toEqual(c.rgb);
  });

  it('starting entries are frozen', () => {
    const c: PaletteColor = STARTING_PALETTE[0];
    expect(Object.isFrozen(c)).toBe(true);
    expect(Object.isFrozen(c.rgb)).toBe(true);
    expect(Object.isFrozen(STARTING_PALETTE)).toBe(true);
  });
});
