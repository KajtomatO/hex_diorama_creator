// Status-bar, title and summary texts (DESIGN.md §8.5–§8.8, PLAN.md D21, D26, D28, D37), with the Python shell's
// own strings as the reference where the Python app had them (fixtures/app.json, gen_app_fixture.py).
import type { ManifoldToplevel } from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  dirtyText,
  hexCountText,
  hoverText,
  importSummary,
  loadWarnings,
  maxHeightText,
  noColorsFound,
  paletteLabel,
  roundHalfEven,
  scaleNote,
  sizeText,
  stlFailure,
  stlSummary,
  threeMfSummaryText,
  windowTitle,
} from '../../../src/app/format';
import type { ThreeMfSummary } from '../../../src/core/io/threemfWrite';
import { Project, makeColor, makeParameters } from '../../../src/core/model';
import { exportStl } from '../../../src/workers/exportJob';
import { loadManifold } from '../../fixtures/geometry/helpers';
import { appFixture } from './helpers';

describe('status bar (§8.7)', () => {
  it('hover readout', () => {
    expect(hoverText(null)).toBe('Hover: —');
    expect(hoverText({ hexId: 11, col: 1, row: 3, level: 4 })).toBe('Hover: (1, 3) · level 4');
  });

  it('max height, hex count and the saved state', () => {
    expect(maxHeightText(2)).toBe('Max height: 2.0 mm');
    expect(maxHeightText(13.04)).toBe('Max height: 13.0 mm');
    expect(hexCountText(64)).toBe('64 hexes');
    expect(dirtyText(true)).toBe('Modified *');
    expect(dirtyText(false)).toBe('Saved');
  });

  it('window title matches the Python shell', () => {
    for (const t of appFixture.titles) expect(windowTitle(t.name, t.dirty, t.file)).toBe(t.title);
  });
});

describe('panels (§8.5, §8.6)', () => {
  it('BattleTech scale note under hex width, %g width and a whole percentage', () => {
    expect(scaleNote(8)).toBe('8 mm = 25% BattleTech scale');
    expect(scaleNote(10.5)).toBe('10.5 mm = 33% BattleTech scale');
    expect(scaleNote(32)).toBe('32 mm = 100% BattleTech scale');
    // 0.8 / 32 · 100 = 2.5 exactly: Python's '%.0f' rounds the tie to even.
    expect(scaleNote(0.8)).toBe('0.8 mm = 2% BattleTech scale');
  });

  it('palette rows: ★ on position 0, [3MF] on imported colors', () => {
    const green = makeColor(1, [60, 140, 60], 'Grass');
    const rock = makeColor(5, [90, 90, 90], 'Extruder 2', 'imported', 1);
    expect(paletteLabel(green, 0)).toBe('★ Grass');
    expect(paletteLabel(green, 2)).toBe('Grass');
    expect(paletteLabel(rock, 3)).toBe('Extruder 2  [3MF]');
    expect(paletteLabel(rock, 0)).toBe('★ Extruder 2  [3MF]');
    expect(paletteLabel(makeColor(2, [255, 0, 16], ''), 1)).toBe('#FF0010');
  });

  it('rounds halves to even like Python', () => {
    expect([0.5, 1.5, 2.5, -0.5, -1.5, 2.4, 2.6].map(roundHalfEven)).toEqual([0, 2, 2, -0, -2, 2, 3]);
  });
});

describe('STL summary (§8.8, D37)', () => {
  let wasm: ManifoldToplevel;
  beforeAll(async () => {
    wasm = await loadManifold();
  });

  it('matches the Python summary for the same projects, exported by the real worker code', () => {
    for (const c of appFixture.stl) {
      const project = Project.create({ cols: c.cols, rows: c.rows, params: makeParameters(c.params) });
      for (const [col, row, v] of c.levels) project.setLevel([col, row], v);
      const result = exportStl(wasm, project);
      if (!result.ok) throw new Error(result.error);
      expect(result.triangles).toBe(c.triangles);
      const message = stlSummary('case.stl', result);
      expect(message.kind).toBe('info');
      expect(message.title).toBe('Export complete');
      expect(message.lines.join('\n')).toBe(c.text);
    }
  });

  it('a failure names the error, says no STL was written, and gives the mesh check', () => {
    const m = stlFailure({ ok: false, error: 'The union is not watertight.', diagnostics: 'watertight=false, winding_consistent=true, open_edges=3, bodies=1, euler_number=1' });
    expect(m.kind).toBe('error');
    expect(m.title).toBe('Export failed');
    expect(m.lines).toEqual(['The union is not watertight.', 'No STL was written.', 'Mesh check: watertight=false, winding_consistent=true, open_edges=3, bodies=1, euler_number=1']);
    expect(stlFailure({ ok: false, error: 'x', diagnostics: '' }).lines).toEqual(['x', 'No STL was written.']);
  });

  it('size text has one decimal', () => {
    expect(sizeText([23.094011306762695, 28, 13])).toBe('23.1 × 28.0 × 13.0 mm');
  });
});

describe('3MF summary (D26, D28)', () => {
  const base: ThreeMfSummary = {
    mode: 'standalone',
    triangles: 1234,
    sizeMm: [69.3, 68, 7.5],
    colors: 2,
    mapping: [
      { name: 'Green', rgb: [60, 140, 60], extruder: 1 },
      { name: 'Dark Grey', rgb: [70, 70, 70], extruder: 2 },
    ],
    warnings: [],
  };

  it('standalone: counts, size, the mode note, the per-hex-solids note and the extruder of every color', () => {
    const m = threeMfSummaryText('Castle.3mf', base, 64);
    expect(m.kind).toBe('info');
    expect(m.lines).toEqual([
      'Wrote Castle.3mf',
      '1234 triangles · 2 colors · 69.3 × 68.0 × 7.5 mm',
      'Standalone file: each color prints on its own extruder.',
      'Note: the colored mesh is made of separate per-hex solids; your slicer will union/repair them on import.',
      'Extruders:',
      'Green (#3C8C3C) → extruder 1',
      'Dark Grey (#464646) → extruder 2',
    ]);
    // One hex is one solid: no note.
    expect(threeMfSummaryText('One.3mf', base, 1).lines).not.toContain(
      'Note: the colored mesh is made of separate per-hex solids; your slicer will union/repair them on import.',
    );
  });

  it('template mode names the template the writer actually used (D28), and warnings make it a warning', () => {
    const m = threeMfSummaryText('Castle.3mf', { ...base, mode: 'template', templateName: 'mini_test.3mf', warnings: ['Extruder 2 prints several colors: Dark Grey, Rock.'] }, 64);
    expect(m.kind).toBe('warning');
    expect(m.lines[2]).toBe('Reused mini_test.3mf as the printer/extruder template.');
    expect(m.lines.at(-1)).toBe('Extruder 2 prints several colors: Dark Grey, Rock.');
    expect(m.lines.some((l) => l.startsWith('Note:'))).toBe(false);
  });
});

describe('import and load messages', () => {
  it('import summary as Python worded it, plus the pins and the template note', () => {
    const m = importSummary('hex.3mf', { found: 21, added: 19, removed: 8, repinned: 2, unpinned: 1, changed: true }, true);
    expect(m.title).toBe('Colors imported');
    expect(m.lines[0]).toBe('Imported 21 color(s) from hex.3mf (19 new, 8 unused removed).');
    expect(m.lines).toContain('2 palette color(s) now follow the file\'s extruder slots.');
    expect(m.lines).toContain('1 color(s) imported earlier are not in this file and became ordinary colors.');
    expect(m.lines.at(-1)).toBe('A colored 3MF export will reuse hex.3mf as its printer/extruder template this session.');
  });

  it('an import that changed nothing says so (D15), and a non-Prusa file cannot be the template (D27)', () => {
    const m = importSummary('a.3mf', { found: 3, added: 0, removed: 0, repinned: 0, unpinned: 0, changed: false }, false);
    expect(m.lines[0]).toBe('The palette already holds the 3 color(s) of a.3mf; nothing changed.');
    expect(m.lines.at(-1)).toBe('a.3mf is not a PrusaSlicer project, so a colored 3MF export cannot reuse its printer profile.');
  });

  it('no colors (D21) and repaired loads (§8.8)', () => {
    expect(noColorsFound('empty.3mf').lines).toEqual(['No colors found in empty.3mf.']);
    const m = loadWarnings('old.hexdio', ['clamped 2 negative level(s) to 0']);
    expect(m.kind).toBe('warning');
    expect(m.title).toBe('Project loaded with repairs');
    expect(m.lines).toEqual(['old.hexdio was repaired while loading:', 'clamped 2 negative level(s) to 0']);
  });
});
