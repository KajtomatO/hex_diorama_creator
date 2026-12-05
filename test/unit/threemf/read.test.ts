// Reading colors from a 3MF (DESIGN.md §11.3, PLAN.md D9, D21–D23, D27). Ports the reading half of
// tests/io/test_threemf_import.py (the merge half lives with editing/importMerge) and cross-checks the two
// PrusaSlicer files in files-for-tests/ against the Python reader (test/fixtures/threemf/threemf.json).
import { describe, expect, it } from 'vitest';
import { ThreeMfReadError, isPrusaLayout, readThreeMfColors, readThreeMfSlots } from '../../../src/core/io/threemfRead';
import { writeThreeMf } from '../../../src/core/io/threemfWrite';
import { Project } from '../../../src/core/model';
import { fixture, makeZip, testFile } from '../../fixtures/threemf/helpers';

const MODEL = '<model/>';

function read(files: Record<string, string | Uint8Array>, name?: string) {
  return readThreeMfColors(makeZip(files), name);
}

function slots(files: Record<string, string | Uint8Array>) {
  return read(files).map((c) => [c.rgb, c.slot]);
}

function readError(bytes: Uint8Array, name = 'x.3mf'): ThreeMfReadError {
  try {
    readThreeMfColors(bytes, name);
  } catch (error) {
    expect(error).toBeInstanceOf(ThreeMfReadError);
    return error as ThreeMfReadError;
  }
  throw new Error('expected a ThreeMfReadError');
}

describe('the PrusaSlicer files in files-for-tests/ (golden: Python read_3mf_colors)', () => {
  for (const file of ['hex_zestaw_kolorow.3mf', 'mini_test.3mf']) {
    it(`${file}: same colors, names and slots as the Python reader`, () => {
      // Both files list contiguous extruder ids with valid colors, so D23 (holes kept) changes nothing here.
      const colors = readThreeMfColors(testFile(file), file);
      expect(colors.map((c) => ({ rgb: [...c.rgb], name: c.name, slot: c.slot }))).toEqual(fixture.reads[file]);
    });
  }

  it('hex_zestaw_kolorow.3mf: 5 physical + 16 virtual extruders from the full-spectrum list', () => {
    const r = readThreeMfSlots(testFile('hex_zestaw_kolorow.3mf'));
    expect(r.source).toBe('full-spectrum');
    expect(r.slotCount).toBe(21);
    expect(r.colors[0]).toEqual({ rgb: [0x27, 0x27, 0x27], name: 'Extruder 1', slot: 0 });
    expect(r.colors[20]).toEqual({ rgb: [141, 142, 68], name: 'Virtual 21', slot: 20 });
  });

  it('both are PrusaSlicer projects (D27)', () => {
    expect(isPrusaLayout(testFile('hex_zestaw_kolorow.3mf'))).toBe(true);
    expect(isPrusaLayout(testFile('mini_test.3mf'))).toBe(true);
  });
});

describe('sources (ported from test_threemf_import.py)', () => {
  it('reads PrusaSlicer filament_colour, extruder order preserved', () => {
    const colors = read({ 'Metadata/Slic3r_PE.config': '; generated\nfilament_colour = #FF8000;#3030FF;#10A010\n', '3D/3dmodel.model': MODEL });
    expect(colors.map((c) => c.rgb)).toEqual([
      [0xff, 0x80, 0x00],
      [0x30, 0x30, 0xff],
      [0x10, 0xa0, 0x10],
    ]);
    expect(colors.map((c) => c.slot)).toEqual([0, 1, 2]);
    expect(colors.map((c) => c.name)).toEqual(['Filament 1', 'Filament 2', 'Filament 3']);
  });

  it('reads Bambu/Orca JSON filament_colour', () => {
    const payload = JSON.stringify({ filament_colour: ['#FFFFFF', '#000000', '#FF0000'] });
    const colors = read({ 'Metadata/project_settings.config': payload, '3D/3dmodel.model': MODEL });
    expect(colors.map((c) => c.rgb)).toEqual([
      [255, 255, 255],
      [0, 0, 0],
      [255, 0, 0],
    ]);
    expect(colors.map((c) => c.slot)).toEqual([0, 1, 2]);
  });

  it('reads the colors of its own export (standalone config)', () => {
    const p = Project.create({ cols: 2, rows: 2 });
    const white = p.addColor([255, 255, 255], 'W');
    p.setFaceRef([[0, 0]], white.id);
    const colors = readThreeMfColors(writeThreeMf(p).bytes);
    const rgbs = colors.map((c) => c.rgb.join(','));
    expect(rgbs).toContain('255,255,255');
    expect(rgbs).toContain(p.palette.defaultColor().rgb.join(','));
  });

  it('full spectrum wins over the config, and sorts physical + virtual by id', () => {
    const full = JSON.stringify({
      virtual_extruders: [{ id: 3, color: '#0000ff' }],
      physical_extruders: [
        { id: 2, color: '#00FF00' },
        { id: 1, color: '#FF0000' },
      ],
    });
    const colors = read({ 'Metadata/Prusa_Slicer_full_spectrum.json': full, 'Metadata/Slic3r_PE.config': 'extruder_colour = #111111;#222222;#333333;#444444\n' });
    expect(colors).toEqual([
      { rgb: [255, 0, 0], name: 'Extruder 1', slot: 0 },
      { rgb: [0, 255, 0], name: 'Extruder 2', slot: 1 },
      { rgb: [0, 0, 255], name: 'Virtual 3', slot: 2 },
    ]);
  });

  it('a full-spectrum list without usable colors falls through to the config', () => {
    const full = JSON.stringify({ physical_extruders: [{ id: 1, color: 'nope' }], virtual_extruders: [] });
    expect(slots({ 'Metadata/Prusa_Slicer_full_spectrum.json': full, 'Metadata/Slic3r_PE.config': 'extruder_colour = #111111\n' })).toEqual([[[17, 17, 17], 0]]);
  });

  it('config: the candidate with the most distinct colors wins (extruder_colour over a uniform filament_colour)', () => {
    const cfg = '; extruder_colour = #272727;#FFFF00;#002BD7\n; filament_colour = #FF8000;#FF8000;#FF8000\n';
    expect(slots({ 'Metadata/Slic3r_PE.config': cfg, '3D/3dmodel.model': MODEL }).map((s) => s[0])).toEqual([
      [0x27, 0x27, 0x27],
      [255, 255, 0],
      [0, 0x2b, 0xd7],
    ]);
    const cfg2 = '; extruder_colour = #111111;#111111\n; filament_colour = #FF0000;#00FF00\n';
    expect(slots({ 'Metadata/Slic3r_PE.config': cfg2 }).map((s) => s[0])).toEqual([
      [255, 0, 0],
      [0, 255, 0],
    ]);
  });

  it('config: on a tie the earlier candidate wins (entries in archive order; JSON, extruder_colour, filament_colour)', () => {
    const tie = '; extruder_colour = #111111;#222222\n; filament_colour = #333333;#444444\n';
    expect(slots({ 'Metadata/Slic3r_PE.config': tie })[0][0]).toEqual([0x11, 0x11, 0x11]);
    const files = {
      'Metadata/a.config': 'filament_colour = #AA0000;#00AA00\n',
      'Metadata/b.config': 'extruder_colour = #0000AA;#AAAA00\n',
    };
    expect(slots(files)[0][0]).toEqual([0xaa, 0, 0]);
    const json = JSON.stringify({ filament_colour: ['#123456', '#654321'], note: 'extruder_colour = #000001;#000002' });
    expect(slots({ 'Metadata/project_settings.config': json })[0][0]).toEqual([0x12, 0x34, 0x56]);
  });

  it('config keys must start a line: default_filament_colour is not filament_colour', () => {
    const cfg = 'default_filament_colour = #ABCDEF;#FEDCBA;#010203\nfilament_colour = #FF0000\n';
    expect(slots({ 'Metadata/Slic3r_PE.config': cfg })).toEqual([[[255, 0, 0], 0]]);
  });

  it('only Metadata/*config* entries are config sources', () => {
    expect(read({ 'other/settings.config': 'filament_colour = #FF0000\n', '3D/3dmodel.model': MODEL })).toEqual([]);
    expect(slots({ 'Metadata/MY_CONFIG.ini': 'filament_colour = #FF0000\n' })).toEqual([[[255, 0, 0], 0]]);
  });

  it('falls back to core 3MF base materials (any namespace prefix)', () => {
    const model =
      '<?xml version="1.0"?><model xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="x">' +
      '<resources><basematerials id="1"><base name="a" displaycolor="#FF0000FF"/><m:base displaycolor="#00ff00"/></basematerials></resources></model>';
    const r = readThreeMfSlots(makeZip({ '3D/3dmodel.model': model }));
    expect(r.source).toBe('base-materials');
    expect(r.colors).toEqual([
      { rgb: [255, 0, 0], name: 'Filament 1', slot: 0 },
      { rgb: [0, 255, 0], name: 'Filament 2', slot: 1 },
    ]);
  });

  it('a 3MF with no colors anywhere reads as an empty list (D21: the caller reports "No colors found")', () => {
    expect(read({ '3D/3dmodel.model': MODEL, 'Metadata/Slic3r_PE.config': '; nothing here\n' })).toEqual([]);
    expect(readThreeMfSlots(makeZip({ '3D/3dmodel.model': MODEL })).source).toBe('none');
  });
});

describe('slots, parsing and duplicates', () => {
  it('D23: empty and unparseable values keep their slot (holes), in the config', () => {
    // §11.3 [IMPL]: Python numbered these 0, 1, 2.
    const colors = read({ 'Metadata/Slic3r_PE.config': 'extruder_colour = #FF0000;;#00FF00;#0000FF\n' });
    expect(colors.map((c) => c.slot)).toEqual([0, 2, 3]);
    expect(colors.map((c) => c.name)).toEqual(['Filament 1', 'Filament 3', 'Filament 4']);
    const bad = read({ 'Metadata/Slic3r_PE.config': 'extruder_colour = #FF0000;garbage;#00FF00\n' });
    expect(bad.map((c) => c.slot)).toEqual([0, 2]);
  });

  it('D23: holes in the JSON config and in base materials', () => {
    const json = JSON.stringify({ filament_colour: ['#FF0000', '', 7, '#00FF00'] });
    expect(slots({ 'Metadata/project_settings.config': json }).map((s) => s[1])).toEqual([0, 3]);
    const model = '<model><resources><basematerials><base displaycolor="#FF0000"/><base name="no color"/><base displaycolor="#zz"/><base displaycolor="#0000FF"/></basematerials></resources></model>';
    expect(slots({ '3D/3dmodel.model': model })).toEqual([
      [[255, 0, 0], 0],
      [[0, 0, 255], 3],
    ]);
  });

  it('D23: a full-spectrum entry without a usable color keeps its slot', () => {
    const full = JSON.stringify({
      physical_extruders: [
        { id: 1, color: '#FF0000' },
        { id: 2 },
        { id: 3, color: 'bad' },
      ],
      virtual_extruders: [{ id: 4, color: '#00FF00' }],
    });
    expect(read({ 'Metadata/Prusa_Slicer_full_spectrum.json': full })).toEqual([
      { rgb: [255, 0, 0], name: 'Extruder 1', slot: 0 },
      { rgb: [0, 255, 0], name: 'Virtual 4', slot: 3 },
    ]);
    expect(readThreeMfSlots(makeZip({ 'Metadata/Prusa_Slicer_full_spectrum.json': full })).slotCount).toBe(4);
  });

  it('#RRGGBBAA is accepted with the alpha dropped; case and spaces do not matter', () => {
    expect(slots({ 'Metadata/Slic3r_PE.config': 'extruder_colour =  #ff800080 ; #3030Ff \n' })).toEqual([
      [[255, 128, 0], 0],
      [[48, 48, 255], 1],
    ]);
  });

  it('duplicates keep the first occurrence and its slot', () => {
    const colors = read({ 'Metadata/Slic3r_PE.config': 'extruder_colour = #FF0000;#00FF00;#ff0000;#0000FF;#00ff00\n' });
    expect(colors.map((c) => [c.rgb, c.slot])).toEqual([
      [[255, 0, 0], 0],
      [[0, 255, 0], 1],
      [[0, 0, 255], 3],
    ]);
    expect(readThreeMfSlots(makeZip({ 'Metadata/Slic3r_PE.config': 'extruder_colour = #FF0000;#FF0000\n' })).slotCount).toBe(2);
  });

  it('CRLF line ends and a UTF-8 BOM are tolerated', () => {
    expect(slots({ 'Metadata/Slic3r_PE.config': '﻿; a\r\n; extruder_colour = #010203;#040506\r\n' })).toEqual([
      [[1, 2, 3], 0],
      [[4, 5, 6], 1],
    ]);
  });
});

describe('failures are reported (D22)', () => {
  it('an empty file', () => {
    expect(readError(new Uint8Array(0)).message).toBe('x.3mf is empty.');
  });

  it('a file that is not a ZIP', () => {
    const e = readError(new TextEncoder().encode('solid cube\nendsolid\n'));
    expect(e.message).toBe('x.3mf is not a 3MF file: it is not a ZIP archive.');
  });

  it('a truncated ZIP', () => {
    const bytes = testFile('mini_test.3mf');
    const e = readError(bytes.slice(0, Math.floor(bytes.length / 2)));
    expect(e.message).toBe('x.3mf is damaged and cannot be unpacked.');
    expect(e.detail).toBeTruthy();
  });

  it('a ZIP entry whose data is corrupt', () => {
    const bytes = makeZip({ 'Metadata/Slic3r_PE.config': 'extruder_colour = #FF0000;'.repeat(200) });
    const broken = bytes.slice();
    for (let i = 60; i < 120; i++) broken[i] ^= 0x5a; // inside the deflated data of the only entry
    expect(readError(broken).message).toMatch(/^x\.3mf is (damaged and cannot be unpacked|too large or damaged)/);
  });

  it('a corrupt full-spectrum JSON', () => {
    const e = readError(makeZip({ 'Metadata/Prusa_Slicer_full_spectrum.json': '{"physical_extruders": [', 'Metadata/Slic3r_PE.config': 'extruder_colour = #FF0000\n' }));
    expect(e.message).toBe('x.3mf is damaged: Metadata/Prusa_Slicer_full_spectrum.json inside it is not valid JSON.');
  });

  it('a corrupt JSON config', () => {
    const e = readError(makeZip({ 'Metadata/project_settings.config': '{"filament_colour": ["#FF0000",' }));
    expect(e.message).toBe('x.3mf is damaged: Metadata/project_settings.config inside it is not valid JSON.');
  });

  it('an ini config that merely mentions the quoted key is not JSON', () => {
    expect(slots({ 'Metadata/Slic3r_PE.config': '; see "filament_colour" below\nfilament_colour = #FF0000\n' })).toEqual([[[255, 0, 0], 0]]);
  });

  it('a 3D model that is not XML, when it is needed', () => {
    const e = readError(makeZip({ '3D/3dmodel.model': '<model><resources></model>' }));
    expect(e.message).toBe('x.3mf is damaged: its 3D model (3D/3dmodel.model) is not valid XML.');
    expect(e.detail).toMatch(/closes <resources>/);
    // Not needed when the config already has colors: the model is not even inflated.
    expect(read({ '3D/3dmodel.model': '<model', 'Metadata/Slic3r_PE.config': 'extruder_colour = #FF0000\n' })).toHaveLength(1);
  });

  it('a ZIP without any 3D model and without colors is not a 3MF', () => {
    const e = readError(makeZip({ 'readme.txt': 'hello' }));
    expect(e.message).toBe('x.3mf is not a 3MF file: it holds no 3D model (3D/3dmodel.model).');
  });

  it('without a file name the message says "The file"', () => {
    expect(() => readThreeMfColors(new Uint8Array([1, 2, 3]))).toThrow('The file is not a 3MF file: it is not a ZIP archive.');
  });
});

describe('isPrusaLayout (D27)', () => {
  it('true only for archives holding Metadata/Slic3r_PE.config', () => {
    expect(isPrusaLayout(makeZip({ '3D/3dmodel.model': MODEL, 'Metadata/Slic3r_PE.config': '' }))).toBe(true);
    expect(isPrusaLayout(makeZip({ '3D/3dmodel.model': MODEL, 'Metadata/project_settings.config': '{}' }))).toBe(false);
    expect(isPrusaLayout(makeZip({ '3D/3dmodel.model': MODEL }))).toBe(false);
    expect(isPrusaLayout(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]))).toBe(false);
    expect(isPrusaLayout(new Uint8Array(0))).toBe(false);
  });
});
