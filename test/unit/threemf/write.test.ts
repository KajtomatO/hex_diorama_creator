// Colored 3MF export (DESIGN.md §11.1, §11.2, PLAN.md D2, D7, D18, D25–D28). Ports
// tests/io/test_threemf_export.py and cross-checks standalone and template exports of small projects with the
// Python app's export_3mf (test/fixtures/threemf/threemf.json, from gen_threemf_fixture.py).
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { isPrusaLayout, readThreeMfColors, readThreeMfSlots } from '../../../src/core/io/threemfRead';
import {
  type ColoredExport,
  assignExtruders,
  buildColoredExport,
  formatG,
  isReplacedTemplateEntry,
  quoteAttr,
  withoutReferencesTo,
  writeThreeMf,
} from '../../../src/core/io/threemfWrite';
import { DISPLAY_TRIANGLE_SLOT, DISPLAY_TRIS_PER_HEX, DISPLAY_VERTS_PER_HEX, SLOT_WALL } from '../../../src/core/geometry';
import { Project, type RGB } from '../../../src/core/model';
import { buildCase, entryText, fixture, makeZip, parseModel, parseModelConfig, testFile, unzipAll } from '../../fixtures/threemf/helpers';

const MTIME = new Date(2024, 0, 2, 3, 4, 6);

function paintedProject() {
  const p = Project.create({ cols: 3, rows: 3 });
  const red = p.addColor([200, 30, 30], 'Red');
  p.setFaceRef([[1, 1]], red.id);
  return { p, red };
}

function expectContiguous(volumes: { first: number; last: number }[], triangles: number): void {
  expect(volumes.length).toBeGreaterThan(0);
  expect(volumes[0].first).toBe(0);
  expect(volumes[volumes.length - 1].last).toBe(triangles - 1);
  for (let i = 1; i < volumes.length; i++) expect(volumes[i].first).toBe(volumes[i - 1].last + 1);
  for (const v of volumes) expect(v.last).toBeGreaterThanOrEqual(v.first);
}

describe('package layout (ported from test_threemf_export.py)', () => {
  it('writes the PrusaSlicer package entries', () => {
    const { p } = paintedProject();
    const names = [...unzipAll(writeThreeMf(p).bytes).keys()];
    expect(names).toEqual(['[Content_Types].xml', '_rels/.rels', '3D/3dmodel.model', 'Metadata/Slic3r_PE_model.config', 'Metadata/Slic3r_PE.config']);
  });

  it('the config lists extruder colours in export order', () => {
    const { p } = paintedProject();
    const cfg = entryText(writeThreeMf(p).bytes, 'Metadata/Slic3r_PE.config');
    const data = buildColoredExport(p);
    const expected = data.materials.map((m) => `#${m.rgb.map((v) => v.toString(16).toUpperCase().padStart(2, '0')).join('')}`).join(';');
    expect(cfg).toContain(`extruder_colour = ${expected}`);
    expect(cfg).toContain(`filament_colour = ${expected}`);
    expect(cfg).toBe(`; extruder_colour = ${expected}\n; filament_colour = ${expected}\n`);
  });

  it('one volume per used color with extruders 1..N; volumes tile the triangles contiguously', () => {
    const { p } = paintedProject();
    const out = writeThreeMf(p);
    const cfg = parseModelConfig(entryText(out.bytes, 'Metadata/Slic3r_PE_model.config'));
    const data = buildColoredExport(p);
    expect(cfg.volumes.map((v) => v.extruder)).toEqual(data.materials.map((_, i) => i + 1));
    expect(cfg.volumes.every((v) => v.type === 'ModelPart')).toBe(true);
    expectContiguous(cfg.volumes, data.triangles.length / 3);
    expect(cfg.objectName).toBe(p.name);
  });

  it('triangle and vertex counts match the colored export; min Z is 0', () => {
    const { p } = paintedProject();
    const model = parseModel(entryText(writeThreeMf(p).bytes, '3D/3dmodel.model'));
    const data = buildColoredExport(p);
    expect(model.triangles.length).toBe(data.triangles.length / 3);
    expect(model.vertices.length).toBe(data.positions.length / 3);
    expect(Math.min(...model.vertices.map((v) => Number(v[2])))).toBe(0);
  });

  it('an imported color is exported first: extruder 1 is white', () => {
    const p = Project.create({ cols: 2, rows: 2 });
    const white = p.addColor([255, 255, 255], 'White', 'imported', 0);
    p.setFaceRef([[0, 0]], white.id);
    expect(entryText(writeThreeMf(p).bytes, 'Metadata/Slic3r_PE.config')).toContain('extruder_colour = #FFFFFF');
  });

  it('template reuse keeps the files, drops the thumbnail, replaces the geometry, pins the imported extruder', () => {
    const template = makeZip({
      '[Content_Types].xml': '<Types/>',
      '_rels/.rels': '<Relationships/>',
      '3D/3dmodel.model': '<model/>',
      'Metadata/Slic3r_PE.config': '; printer_settings_id = MyPrinter\n',
      'Metadata/Prusa_Slicer_full_spectrum.json': '{"virtual_extruders": []}',
      'Metadata/thumbnail.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    });
    const p = Project.create({ cols: 2, rows: 2 });
    const white = p.addColor([255, 255, 255], 'White', 'imported', 2);
    p.setFaceRef([[0, 0]], white.id);
    const out = writeThreeMf(p, { template: { bytes: template, fileName: 'src.3mf' } });
    const entries = unzipAll(out.bytes);
    expect(new TextDecoder().decode(entries.get('Metadata/Slic3r_PE.config'))).toContain('MyPrinter');
    expect(entries.has('Metadata/Prusa_Slicer_full_spectrum.json')).toBe(true);
    expect(entries.has('Metadata/thumbnail.png')).toBe(false);
    expect(new TextDecoder().decode(entries.get('3D/3dmodel.model'))).toContain('<vertices>');
    expect(new TextDecoder().decode(entries.get('Metadata/Slic3r_PE_model.config'))).toContain('key="extruder" value="3"');
    expect(out.summary.mode).toBe('template');
    expect(out.summary.templateName).toBe('src.3mf');
  });
});

describe('golden: standalone export matches Python export_3mf', () => {
  for (const c of fixture.exports) {
    it(`${c.spec.name}: same vertices, materials, triangles (minus zero-area ones, D18) and configs`, () => {
      const { project, ids } = buildCase(c.spec);
      expect(ids).toEqual(c.ids);
      const out = writeThreeMf(project, { mtime: MTIME });
      expect([...unzipAll(out.bytes).keys()]).toEqual(c.entries);
      const xml = entryText(out.bytes, '3D/3dmodel.model');
      expect(xml.startsWith(c.modelHead)).toBe(true);
      const model = parseModel(xml);

      // Vertex coordinates: the same '%.6g' strings. The geometry agrees with Python to ~1e-15, so a value sitting
      // on a rounding boundary could print differently; none does in these cases.
      expect(model.vertices).toEqual(c.vertices);

      // Python keeps the zero-area triangles; PLAN.md D18 drops them. Its order is otherwise the same stable sort.
      const kept = c.triangles.filter((_, i) => !c.zeroArea[i]);
      expect(model.triangles.length).toBe(kept.length);
      expect(model.triangles).toEqual(kept);

      const data = buildColoredExport(project);
      expect(data.materials.map((m) => [...m.rgb])).toEqual(c.materials);
      expect(data.materials.map((m) => m.name)).toEqual(c.names);
      expect(data.materials.map((m) => m.importIndex ?? null)).toEqual(c.importSlots);
      expect(data.dropped).toBe(c.zeroArea.filter(Boolean).length);

      // Model config: same volumes (names, extruders, order); ranges shift by the dropped triangles.
      const py = parseModelConfig(c.modelConfig);
      const ts = parseModelConfig(entryText(out.bytes, 'Metadata/Slic3r_PE_model.config'));
      expect(ts.objectName).toBe(py.objectName);
      expect(ts.volumes.map((v) => [v.name, v.extruder, v.type])).toEqual(py.volumes.map((v) => [v.name, v.extruder, v.type]));
      const keptBefore = (i: number): number => c.zeroArea.slice(0, i).filter((z) => !z).length;
      expect(ts.volumes.map((v) => [v.first, v.last])).toEqual(py.volumes.map((v) => [keptBefore(v.first), keptBefore(v.last + 1) - 1]));
      if (c.zeroArea.every((z) => !z)) expect(entryText(out.bytes, 'Metadata/Slic3r_PE_model.config')).toBe(c.modelConfig);

      expect(entryText(out.bytes, 'Metadata/Slic3r_PE.config')).toBe(c.peConfig);
      out.summary.sizeMm.forEach((v, i) => expect(v).toBeCloseTo(c.sizeMm[i], 9));
      expect(out.summary.colors).toBe(c.materials.length);
      expect(out.summary.triangles).toBe(kept.length);
    });
  }
});

describe('golden: template export from mini_test.3mf matches Python', () => {
  const c = fixture.template;
  const mini = testFile('mini_test.3mf');

  it('same entries, model and volume → extruder map', () => {
    const { project } = buildCase(c.spec);
    const out = writeThreeMf(project, { template: { bytes: mini, fileName: 'mini_test.3mf' }, mtime: MTIME });
    expect(out.summary.mode).toBe('template');
    expect([...unzipAll(out.bytes).keys()]).toEqual(c.entries);
    const model = parseModel(entryText(out.bytes, '3D/3dmodel.model'));
    expect(model.vertices).toEqual(c.vertices);
    expect(model.triangles).toEqual(c.triangles.filter((_, i) => !c.zeroArea[i]));
    // No zero-area triangles at the default spill, and no non-imported color shares an imported RGB, so the map
    // is byte-identical to Python's (imported → import_index + 1, others → nearest imported).
    expect(entryText(out.bytes, 'Metadata/Slic3r_PE_model.config')).toBe(c.modelConfig);
  });

  it('copies every other entry byte-identical and drops the thumbnail (D27)', () => {
    const { project } = buildCase(c.spec);
    const out = writeThreeMf(project, { template: { bytes: mini, fileName: 'mini_test.3mf' } });
    const src = unzipAll(mini);
    const dst = unzipAll(out.bytes);
    for (const [name, bytes] of src) {
      if (isReplacedTemplateEntry(name) || name === '_rels/.rels') continue;
      expect(dst.get(name), name).toEqual(bytes);
    }
    // The package relationship to the dropped thumbnail goes with it; the rest of .rels is the template's own.
    const rels = new TextDecoder().decode(src.get('_rels/.rels'));
    expect(rels).toContain('Target="/Metadata/thumbnail.png"');
    expect(new TextDecoder().decode(dst.get('_rels/.rels'))).toBe(rels.replace(/\n <Relationship Target="\/Metadata\/thumbnail\.png"[^>]*\/>/, ''));
    expect(src.has('Metadata/thumbnail.png')).toBe(true);
    expect(dst.has('Metadata/thumbnail.png')).toBe(false);
    expect(dst.get('3D/3dmodel.model')).not.toEqual(src.get('3D/3dmodel.model'));
    expect(dst.get('Metadata/Slic3r_PE_model.config')).not.toEqual(src.get('Metadata/Slic3r_PE_model.config'));
    // Template order kept: the replaced parts sit where the originals were.
    expect([...dst.keys()]).toEqual([...src.keys()].filter((n) => !n.startsWith('Metadata/thumbnail')));
  });

  it('the summary maps colors to extruders and warns about shared extruders (D26)', () => {
    const { project } = buildCase(c.spec);
    const out = writeThreeMf(project, { template: { bytes: mini, fileName: 'mini_test.3mf' } });
    expect(out.summary.mapping).toEqual([
      { name: 'Extruder 2', rgb: [255, 255, 0], extruder: 2 },
      { name: 'Virtual 8', rgb: [121, 144, 192], extruder: 8 },
      { name: 'Green', rgb: [63, 163, 77], extruder: 8 },
      { name: 'Dark Grey', rgb: [70, 70, 70], extruder: 8 },
      { name: 'Yellowish', rgb: [250, 250, 20], extruder: 2 },
    ]);
    expect(out.summary.warnings).toEqual(['Extruder 2 prints several colors: Extruder 2, Yellowish.', 'Extruder 8 prints several colors: Virtual 8, Green, Dark Grey.']);
  });
});

describe('modes and warnings (D7, D25, D27, D28)', () => {
  const mini = testFile('mini_test.3mf');

  function importedProject(): Project {
    const p = Project.create({ cols: 2, rows: 2, name: 'imp' });
    const y = p.addColor([255, 255, 0], 'Extruder 2', 'imported', 1);
    p.setFaceRef([[0, 0]], y.id);
    return p;
  }

  it('standalone when no template is given; warns when the palette holds imported colors (D7)', () => {
    const out = writeThreeMf(importedProject());
    expect(out.summary.mode).toBe('standalone');
    expect(out.summary.templateName).toBeUndefined();
    expect(out.summary.warnings).toHaveLength(1);
    expect(out.summary.warnings[0]).toMatch(/no template is loaded/);
    // Imported first, numbered consecutively: import_index 1 exports as extruder 1.
    expect(out.summary.mapping[0]).toEqual({ name: 'Extruder 2', rgb: [255, 255, 0], extruder: 1 });
  });

  it('standalone without warnings when nothing is imported', () => {
    const { p } = paintedProject();
    expect(writeThreeMf(p).summary.warnings).toEqual([]);
  });

  it('D25: a template is ignored while the palette holds no imported color', () => {
    const { p } = paintedProject();
    const out = writeThreeMf(p, { template: { bytes: mini, fileName: 'mini_test.3mf' } });
    expect(out.summary.mode).toBe('standalone');
    expect(out.summary.warnings).toEqual([]);
    expect(unzipAll(out.bytes).has('Metadata/Prusa_Slicer_full_spectrum.json')).toBe(false);
  });

  it('D27: a template that is not in PrusaSlicer layout falls back to standalone, with a warning', () => {
    const bambu = makeZip({ '3D/3dmodel.model': '<model/>', 'Metadata/project_settings.config': '{"filament_colour": ["#FFFF00"]}' });
    const out = writeThreeMf(importedProject(), { template: { bytes: bambu, fileName: 'bambu.3mf' } });
    expect(out.summary.mode).toBe('standalone');
    expect(out.summary.templateName).toBeUndefined();
    expect(out.summary.warnings).toHaveLength(1);
    expect(out.summary.warnings[0]).toMatch(/^bambu\.3mf is not a PrusaSlicer project/);
    expect([...unzipAll(out.bytes).keys()]).not.toContain('Metadata/project_settings.config');
  });

  it('D28: a template that cannot be unpacked falls back to standalone and says so', () => {
    const broken = mini.slice(0, mini.length - 30); // central directory cut: not even listable
    const out = writeThreeMf(importedProject(), { template: { bytes: broken, fileName: 'broken.3mf' } });
    expect(out.summary.mode).toBe('standalone');
    expect(out.summary.warnings).toHaveLength(1);
    expect(out.summary.warnings[0]).toMatch(/^broken\.3mf could not be read as a template \(/);
  });

  it('D28: a template whose entries fail to unpack falls back to standalone and says so', () => {
    const mtime = new Date(2020, 0, 1);
    const t = zipSync({ 'Metadata/Slic3r_PE.config': [strToU8('; printer\n'), { mtime }], '3D/3dmodel.model': [strToU8('<model/>'), { mtime }] }, { level: 0 });
    const broken = t.slice();
    // Stored data altered, so it unpacks but fails its CRC. Found by the stored text, as a header byte may be a "p" too.
    broken[Buffer.from(t).indexOf('; printer') + 2] = 'P'.charCodeAt(0);
    const out = writeThreeMf(importedProject(), { template: { bytes: broken, fileName: 'crc.3mf' } });
    expect(out.summary.mode).toBe('standalone');
    expect(out.summary.warnings).toEqual([expect.stringMatching(/^crc\.3mf could not be read as a template \(.*CRC/)]);
  });

  it('template mode warns when an imported color is pinned past the template’s extruders', () => {
    const p = Project.create({ cols: 2, rows: 2 });
    const c = p.addColor([1, 2, 3], 'From another file', 'imported', 40);
    p.setFaceRef([[0, 0]], c.id);
    const out = writeThreeMf(p, { template: { bytes: mini, fileName: 'mini_test.3mf' } });
    expect(out.summary.mode).toBe('template');
    expect(readThreeMfSlots(mini).slotCount).toBe(13);
    // The builtin colors used by the project follow it to its extruder, so they are named too.
    expect(out.summary.warnings).toContain('From another file, Green, Dark Grey are assigned extruder 41, but mini_test.3mf defines only 13.');
  });

  it('the template bytes are not modified', () => {
    const copy = mini.slice();
    writeThreeMf(importedProject(), { template: { bytes: mini, fileName: 'mini_test.3mf' } });
    expect(mini).toEqual(copy);
  });

  it('the references to a dropped thumbnail go with it, from every .rels part and the content-type overrides', () => {
    const dropped = new Set(['Metadata/thumbnail.png', 'Metadata/thumbnail_small.png']);
    const text = (name: string, xml: string): string => new TextDecoder().decode(withoutReferencesTo(name, strToU8(xml), dropped));
    const rels =
      '<?xml version="1.0"?>\n<Relationships>\n' +
      ' <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="model"/>\n' +
      " <Relationship Id='rel-2' Type='thumbnail' Target='/Metadata/thumbnail.png'/>\n" +
      ' <Relationship Id="rel-3" Target="https://example.com/Metadata/thumbnail.png" TargetMode="External" Type="x"/>\n' +
      ' <Relationship Id="rel-4" Target="Metadata/thumbnail%5Fsmall.png" Type="x"></Relationship>\n' +
      '</Relationships>';
    expect(text('_rels/.rels', rels)).toBe(
      '<?xml version="1.0"?>\n<Relationships>\n' +
        ' <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="model"/>\n' +
        ' <Relationship Id="rel-3" Target="https://example.com/Metadata/thumbnail.png" TargetMode="External" Type="x"/>\n' +
        '</Relationships>',
    );
    // A part's own .rels resolves relative targets from the part's folder.
    expect(text('3D/_rels/3dmodel.model.rels', '<Relationships><Relationship Target="../Metadata/thumbnail.png" Id="a" Type="t"/><Relationship Target="texture.png" Id="b" Type="t"/></Relationships>')).toBe(
      '<Relationships><Relationship Target="texture.png" Id="b" Type="t"/></Relationships>',
    );
    expect(text('[Content_Types].xml', '<Types><Default Extension="png" ContentType="image/png"/><Override PartName="/Metadata/thumbnail.png" ContentType="image/png"/></Types>')).toBe(
      '<Types><Default Extension="png" ContentType="image/png"/></Types>',
    );
    // Nothing to remove, or not a part that refers to others: the very same bytes.
    const untouched = strToU8('<Relationships><Relationship Target="/3D/3dmodel.model" Id="a" Type="t"/></Relationships>');
    expect(withoutReferencesTo('_rels/.rels', untouched, dropped)).toBe(untouched);
    const config = strToU8('; thumbnail = Metadata/thumbnail.png');
    expect(withoutReferencesTo('Metadata/Slic3r_PE.config', config, dropped)).toBe(config);
  });

  it('only Metadata/thumbnail*.png, the model and the model config are replaced entries', () => {
    expect(isReplacedTemplateEntry('3D/3dmodel.model')).toBe(true);
    expect(isReplacedTemplateEntry('Metadata/Slic3r_PE_model.config')).toBe(true);
    expect(isReplacedTemplateEntry('Metadata/thumbnail.png')).toBe(true);
    expect(isReplacedTemplateEntry('Metadata/thumbnail_small.png')).toBe(true);
    expect(isReplacedTemplateEntry('Metadata/Slic3r_PE.config')).toBe(false);
    expect(isReplacedTemplateEntry('Metadata/thumbnail.txt')).toBe(false);
    expect(isReplacedTemplateEntry('3D/other.model')).toBe(false);
  });

  it('a template without a model config still gets one', () => {
    const t = makeZip({ '[Content_Types].xml': '<Types/>', 'Metadata/Slic3r_PE.config': '; x\n', '3D/3dmodel.model': '<model/>' });
    const out = writeThreeMf(importedProject(), { template: { bytes: t, fileName: 't.3mf' } });
    expect([...unzipAll(out.bytes).keys()]).toEqual(['[Content_Types].xml', 'Metadata/Slic3r_PE.config', '3D/3dmodel.model', 'Metadata/Slic3r_PE_model.config']);
  });
});

describe('extruder assignment (§11.2)', () => {
  const mat = (rgb: RGB, importIndex?: number) => ({ id: 0, rgb, name: '', ...(importIndex === undefined ? {} : { importIndex }) });

  it('standalone numbers every material 1..N', () => {
    expect(assignExtruders([mat([0, 0, 0], 0), mat([1, 1, 1], 3), mat([9, 9, 9])], false)).toEqual([1, 2, 3]);
  });

  it('template: imported → import_index + 1, others → nearest imported by squared RGB distance', () => {
    const m = [mat([128, 128, 128], 0), mat([0, 255, 0], 1), mat([255, 0, 0], 2), mat([74, 124, 63]), mat([70, 70, 70])];
    // The §11.2 example: default Green and the Dark Grey groove both land on grey (extruder 1).
    expect(assignExtruders(m, true)).toEqual([1, 2, 3, 1, 1]);
  });

  it('template: an exact RGB match beats a nearer-by-ties rule (§13.2 "duplicate of a kept color")', () => {
    const m = [mat([10, 10, 10], 4), mat([0, 255, 0], 6), mat([0, 255, 0])];
    expect(assignExtruders(m, true)).toEqual([5, 7, 7]);
  });

  it('template: ties go to the first imported color in material order; no imported color → extruder 1', () => {
    expect(assignExtruders([mat([0, 0, 0], 2), mat([20, 0, 0], 0), mat([10, 0, 0])], true)).toEqual([3, 1, 3]);
    expect(assignExtruders([mat([1, 2, 3]), mat([4, 5, 6])], true)).toEqual([1, 1]);
  });
});

describe('colored export geometry (§11.1, D18)', () => {
  it('materials: imported by import_index including unused, then used non-imported in palette order', () => {
    const p = Project.create({ cols: 2, rows: 2 });
    const a = p.addColor([1, 1, 1], 'imp 5', 'imported', 5);
    p.addColor([2, 2, 2], 'imp 0 unused', 'imported', 0);
    const b = p.addColor([3, 3, 3], 'built');
    p.addColor([4, 4, 4], 'built unused');
    p.setFaceRef([[0, 0]], b.id);
    p.setWallRef([[1, 1]], a.id);
    const names = buildColoredExport(p).materials.map((m) => m.name);
    // Green (position 0) is used by the default faces; Dark Grey is the groove color.
    expect(names).toEqual(['imp 0 unused', 'imp 5', 'Green', 'Dark Grey', 'built']);
  });

  it('the groove color counts only when enabled', () => {
    const p = Project.create({ cols: 1, rows: 1 });
    expect(buildColoredExport(p).materials.map((m) => m.name)).toEqual(['Green', 'Dark Grey']);
    p.setGrooveColorEnabled(false);
    const data = buildColoredExport(p);
    expect(data.materials.map((m) => m.name)).toEqual(['Green']);
    expect(data.volumes).toEqual([{ material: 0, first: 0, last: data.triangles.length / 3 - 1 }]);
  });

  it('a wall color inherits the face; a set wall color is its own volume', () => {
    const p = Project.create({ cols: 1, rows: 1 });
    p.setGrooveColorEnabled(false);
    const red = p.addColor([200, 0, 0], 'Red');
    p.setWallRef([[0, 0]], red.id);
    const data = buildColoredExport(p);
    expect(data.materials.map((m) => m.name)).toEqual(['Green', 'Red']);
    const tris = data.triangles.length / 3;
    const wall = DISPLAY_TRIANGLE_SLOT.filter((s) => s === SLOT_WALL).length; // lower wall + base
    expect(data.volumes).toEqual([
      { material: 0, first: 0, last: tris - wall - 1 },
      { material: 1, first: tris - wall, last: tris - 1 },
    ]);
  });

  it('D18: zero-area triangles are dropped (12 per hex at spill 0), none at the default spill', () => {
    const p = Project.create({ cols: 3, rows: 2 });
    expect(buildColoredExport(p).dropped).toBe(0);
    expect(buildColoredExport(p).triangles.length / 3).toBe(6 * DISPLAY_TRIS_PER_HEX);
    p.setGrooveColorDepth(0);
    const data = buildColoredExport(p);
    expect(data.dropped).toBe(6 * 12);
    expect(data.triangles.length / 3).toBe(6 * (DISPLAY_TRIS_PER_HEX - 12));
    expectNoZeroArea(data);
  });

  it('D18: the lower wall is dropped where the spill reaches the base', () => {
    const p = Project.create({ cols: 2, rows: 1 });
    p.setGrooveColorDepth(5); // deeper than plate - groove on level-0 hexes
    p.setLevel([[1, 0]], 3);
    const data = buildColoredExport(p);
    expect(data.dropped).toBe(12); // only hex 0's lower wall collapses
    expectNoZeroArea(data);
  });

  it('every hex keeps its 31 vertices (unwelded display layout); min Z is exactly 0', () => {
    const p = Project.create({ cols: 4, rows: 3 });
    p.setLevel([[2, 2]], 7);
    const data = buildColoredExport(p);
    expect(data.positions.length).toBe(12 * DISPLAY_VERTS_PER_HEX * 3);
    let minZ = Infinity;
    for (let i = 2; i < data.positions.length; i += 3) minZ = Math.min(minZ, data.positions[i]);
    expect(minZ).toBe(0);
  });

  it('triangles are stably sorted by material: within a volume they keep display order', () => {
    const p = Project.create({ cols: 3, rows: 3 });
    const red = p.addColor([200, 0, 0], 'Red');
    p.setFaceRef([[0, 1], [2, 2]], red.id);
    const data = buildColoredExport(p);
    for (let t = 1; t < data.triangleMaterial.length; t++) {
      expect(data.triangleMaterial[t]).toBeGreaterThanOrEqual(data.triangleMaterial[t - 1]);
      if (data.triangleMaterial[t] === data.triangleMaterial[t - 1]) expect(data.triangles[3 * t]).toBeGreaterThan(data.triangles[3 * (t - 1)] - 31);
    }
    expectContiguous([...data.volumes], data.triangles.length / 3);
  });
});

function expectNoZeroArea(data: ColoredExport): void {
  const p = data.positions;
  for (let t = 0; t < data.triangles.length / 3; t++) {
    const [a, b, c] = [3 * data.triangles[3 * t], 3 * data.triangles[3 * t + 1], 3 * data.triangles[3 * t + 2]];
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    expect(cross.some((x) => x !== 0)).toBe(true);
  }
}

describe('round trip: export → read back with the reader', () => {
  it('standalone: the extruder colours read back in material order, slot = extruder − 1 (ported)', () => {
    const p = Project.create({ cols: 2, rows: 2 });
    const white = p.addColor([255, 255, 255], 'White', 'imported', 0);
    p.setFaceRef([[0, 0]], white.id);
    const out = writeThreeMf(p);
    const colors = readThreeMfColors(out.bytes);
    expect(colors[0]).toEqual({ rgb: [255, 255, 255], name: 'Filament 1', slot: 0 });
    for (const m of out.summary.mapping) {
      const c = colors.find((x) => x.rgb.join() === m.rgb.join());
      expect(c?.slot).toBe(m.extruder - 1);
    }
  });

  it('template: the full-spectrum list of the template reads back, and every volume uses an extruder it defines', () => {
    const mini = testFile('mini_test.3mf');
    const { project } = buildCase(fixture.template.spec);
    const out = writeThreeMf(project, { template: { bytes: mini, fileName: 'mini_test.3mf' } });
    expect(isPrusaLayout(out.bytes)).toBe(true);
    const before = readThreeMfColors(mini);
    const after = readThreeMfColors(out.bytes);
    expect(after).toEqual(before);
    const cfg = parseModelConfig(entryText(out.bytes, 'Metadata/Slic3r_PE_model.config'));
    for (const v of cfg.volumes) {
      const slot = after.find((c) => c.slot === v.extruder - 1);
      expect(slot).toBeDefined();
    }
    // Imported colors land on the slot whose color they are.
    for (const v of cfg.volumes.filter((v) => v.name === 'Extruder 2' || v.name === 'Virtual 8')) {
      const color = project.palette.colors.find((c) => c.name === v.name);
      expect(after.find((c) => c.slot === v.extruder - 1)?.rgb).toEqual(color?.rgb);
    }
  });

  it('every standalone fixture case re-reads to its materials list', () => {
    for (const c of fixture.exports) {
      const { project } = buildCase(c.spec);
      const out = writeThreeMf(project);
      const colors = readThreeMfColors(out.bytes);
      const distinct = [...new Map(c.materials.map((m, i) => [m.join(), i])).entries()].sort((a, b) => a[1] - b[1]);
      expect(colors.map((x) => x.rgb.join())).toEqual(distinct.map(([k]) => k));
    }
  });
});

describe('generated XML', () => {
  it('the model parses, declares the slic3rpe namespace and Version3mf = 1', () => {
    const { p } = paintedProject();
    const xml = entryText(writeThreeMf(p).bytes, '3D/3dmodel.model');
    const { root, triangles, vertices } = parseModel(xml);
    expect(root.name).toBe('model');
    expect(root.attrs.unit).toBe('millimeter');
    expect(root.attrs['xmlns:slic3rpe']).toBe('http://schemas.slic3r.org/3mf/2017/06');
    expect(root.attrs.xmlns).toBe('http://schemas.microsoft.com/3dmanufacturing/core/2015/02');
    const meta = root.children.find((c) => c.name === 'metadata');
    expect(meta?.attrs.name).toBe('slic3rpe:Version3mf');
    expect(meta?.text).toBe('1');
    const build = root.children.find((c) => c.name === 'build');
    expect(build?.children[0].attrs.objectid).toBe('1');
    for (const t of triangles) for (const v of t) expect(v).toBeLessThan(vertices.length);
  });

  it('names with markup, quotes and line breaks are escaped and survive a parse', () => {
    const p = Project.create({ cols: 1, rows: 1, name: 'A & <B> "q" \'s\'\nline' });
    p.renameColor(p.palette.defaultColor().id, 'Grün <&> "x"');
    const cfg = entryText(writeThreeMf(p).bytes, 'Metadata/Slic3r_PE_model.config');
    const parsed = parseModelConfig(cfg);
    expect(parsed.objectName).toBe('A & <B> "q" \'s\'\nline');
    expect(parsed.volumes[0].name).toBe('Grün <&> "x"');
  });

  it("quoteAttr matches Python's quoteattr", () => {
    expect(quoteAttr('plain')).toBe('"plain"');
    expect(quoteAttr('a"b')).toBe(`'a"b'`);
    expect(quoteAttr(`a"b'c`)).toBe(`"a&quot;b'c"`);
    expect(quoteAttr('x<y>&\n\r\t')).toBe('"x&lt;y&gt;&amp;&#10;&#13;&#9;"');
    expect(quoteAttr('bell\u0007')).toBe('"bell"'); // not representable in XML 1.0: removed
  });

  it('large 50×50 export: parses, ranges contiguous and cover all triangles', () => {
    const p = Project.create({ cols: 50, rows: 50 });
    const colors = [p.addColor([200, 0, 0], 'R'), p.addColor([0, 0, 200], 'B', 'imported', 2)];
    for (let c = 0; c < 50; c++) for (let r = 0; r < 50; r++) {
      p.setLevel([[c, r]], (c * 7 + r * 3) % 9);
      if ((c + r) % 3 === 0) p.setFaceRef([[c, r]], colors[(c + r) % 2].id);
    }
    const t0 = performance.now();
    const out = writeThreeMf(p, { template: { bytes: testFile('mini_test.3mf'), fileName: 'mini_test.3mf' } });
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(5000);
    const model = parseModel(entryText(out.bytes, '3D/3dmodel.model'));
    expect(model.triangles.length).toBe(out.summary.triangles);
    expect(model.triangles.length).toBe(2500 * DISPLAY_TRIS_PER_HEX);
    const cfg = parseModelConfig(entryText(out.bytes, 'Metadata/Slic3r_PE_model.config'));
    expectContiguous(cfg.volumes, out.summary.triangles);
  });
});

describe("formatG: Python's '%.6g'", () => {
  it('matches Python for every fixture value (ties half-to-even, exponent switch, carries, extremes)', () => {
    for (const [v, s] of fixture.formatG) expect(formatG(v), String(v)).toBe(s);
  });

  it('special values', () => {
    expect(formatG(-0)).toBe('-0');
    expect(formatG(0)).toBe('0');
    expect(formatG(Number.NaN)).toBe('nan');
    expect(formatG(Infinity)).toBe('inf');
    expect(formatG(-Infinity)).toBe('-inf');
    expect(formatG(12.03125)).toBe('12.0312'); // exact tie, 2 is even
    expect(formatG(12.09375)).toBe('12.0938'); // exact tie, 7 is odd → up
  });
});
