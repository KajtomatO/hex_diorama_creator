// Port of tests/io/test_persistence.py: round trip, file shape, defensive load, v1 migration.
import { describe, expect, it } from 'vitest';
import {
  FORMAT_VERSION,
  HEXDIO_EXTENSION,
  ProjectFileError,
  loadProject,
  saveProject,
} from '../../../src/core/io/projectFile';
import { DEFAULT_REF, INHERIT_REF, Project, makeParameters } from '../../../src/core/model';

function richProject(): Project {
  const p = Project.create({
    cols: 5,
    rows: 4,
    params: makeParameters({ hex_width_mm: 9.0, groove_width_mm: 0.7, groove_depth_mm: 0.3 }),
    name: 'My Diorama',
  });
  p.setLevel([[0, 0], [2, 2], [4, 3]], 3);
  p.adjustLevel([[1, 1]], 2);
  const blue = p.addColor([48, 80, 200], 'Blue').id;
  const brown = p.addColor([128, 64, 32], 'Brown').id;
  const imported = p.addColor([255, 255, 255], 'Filament 1', 'imported', 0).id;
  p.setFaceRef([[0, 0], [2, 2]], blue);
  p.setWallRef([2, 2], brown);
  p.setFaceRef([3, 1], imported);
  p.setGrooveRef(brown);
  p.setGrooveColorEnabled(false);
  p.setGrooveColorDepth(0.8);
  return p;
}

/** Saves `p`, lets `edit` change the parsed JSON, and loads the result (the Python tests' hand-edit pattern). */
function editAndLoad(p: Project, edit: (data: Record<string, any>) => void) {
  const data = JSON.parse(saveProject(p)) as Record<string, any>;
  edit(data);
  return loadProject(JSON.stringify(data));
}

describe('round trip', () => {
  it('reproduces the project', () => {
    const src = richProject();
    const result = loadProject(saveProject(src));
    const got = result.project;
    expect(result.warnings).toEqual([]);

    expect(got.name).toBe(src.name);
    expect([got.cols, got.rows]).toEqual([src.cols, src.rows]);
    expect(got.params).toEqual(src.params);
    expect([...got.levels]).toEqual([...src.levels]);
    expect([...got.faceRef]).toEqual([...src.faceRef]);
    expect([...got.wallRef]).toEqual([...src.wallRef]);
    expect(got.grooveRef).toBe(src.grooveRef);
    expect(got.grooveColorEnabled).toBe(src.grooveColorEnabled);
    expect(got.grooveColorDepthMm).toBe(src.grooveColorDepthMm);
    // palette faithfully restored (ids, rgb, source, import index), and the id counter
    const entries = (p: Project) => p.palette.colors.map((c) => [c.id, [...c.rgb], c.source, c.importIndex]);
    expect(entries(got)).toEqual(entries(src));
    expect(got.palette.nextId).toBe(src.palette.nextId);
    // resolved colors match
    expect(got.faceRgb(got.hexIdAt(0, 0))).toEqual(src.faceRgb(src.hexIdAt(0, 0)));
    expect(got.wallRgb(got.hexIdAt(2, 2))).toEqual(src.wallRgb(src.hexIdAt(2, 2)));
  });

  it('saved JSON is readable with the expected shape', () => {
    const data = JSON.parse(saveProject(richProject()));
    expect(data.format_version).toBe(FORMAT_VERSION);
    expect(FORMAT_VERSION).toBe(2);
    expect(data.grid).toEqual({ cols: 5, rows: 4 });
    expect(data.levels).toHaveLength(5); // cols x rows
    expect(data.levels[0]).toHaveLength(4);
    expect(data.face_ref).toHaveLength(5);
    expect(data.face_ref[0]).toHaveLength(4);
    expect(Array.isArray(data.palette)).toBe(true);
    expect(data.palette[0].rgb.startsWith('#')).toBe(true);
    const imported = data.palette.filter((c: { source?: string }) => c.source === 'imported');
    expect(imported.length).toBeGreaterThan(0);
    expect(imported[0].import_index).toBe(0);
  });

  it('saving changes nothing on the project (no dirty flag or path to set, PLAN.md D13)', () => {
    // Python: save() marked the project clean and set file_path. The web project has neither: "modified" is the
    // undo stack's position and the file name lives in the session. Saving must not touch the project.
    const p = richProject();
    const before = p.toState();
    let events = 0;
    p.subscribe(() => events++);
    saveProject(p);
    expect(events).toBe(0);
    expect(p.toState()).toEqual(before);
    expect(HEXDIO_EXTENSION).toBe('.hexdio');
  });
});

describe('defensive load', () => {
  it('loads a hand-edited level', () => {
    const got = editAndLoad(Project.create({ cols: 3, rows: 3 }), (d) => (d.levels[1][2] = 7)).project;
    expect(got.levelAt(1, 2)).toBe(7);
  });

  it('clamps a negative level with a warning', () => {
    const result = editAndLoad(Project.create({ cols: 3, rows: 3 }), (d) => (d.levels[0][0] = -5));
    expect(result.project.levelAt(0, 0)).toBe(0);
    expect(result.warnings.some((w) => w.includes('negative level'))).toBe(true);
  });

  it('repairs an unknown reference to DEFAULT with a warning', () => {
    const result = editAndLoad(Project.create({ cols: 2, rows: 2 }), (d) => (d.face_ref[0][0] = 9999));
    expect(result.project.faceRefAt(0, 0)).toBe(DEFAULT_REF);
    expect(result.warnings.some((w) => w.includes('reference'))).toBe(true);
  });

  it('injects the starting palette for an empty one, with a warning', () => {
    const result = editAndLoad(Project.create({ cols: 2, rows: 2 }), (d) => (d.palette = []));
    expect(result.project.palette.size).toBeGreaterThanOrEqual(1);
    expect(result.warnings.some((w) => w.includes('palette'))).toBe(true);
  });

  it('refuses a levels shape that does not match the grid', () => {
    const text = JSON.stringify({ ...JSON.parse(saveProject(Project.create({ cols: 3, rows: 3 }))), levels: [[0, 0], [0, 0]] });
    expect(() => loadProject(text)).toThrow(ProjectFileError);
    expect(() => loadProject(text)).toThrow(/shape/);
  });

  it('refuses an unsupported version', () => {
    const text = JSON.stringify({ ...JSON.parse(saveProject(Project.create({ cols: 2, rows: 2 }))), format_version: 999 });
    expect(() => loadProject(text)).toThrow(ProjectFileError);
    expect(() => loadProject(text)).toThrow(/format_version/);
  });

  it('refuses malformed JSON', () => {
    expect(() => loadProject('{ this is not json')).toThrow(ProjectFileError);
    expect(() => loadProject('{ this is not json')).toThrow(/not valid JSON/);
  });
});

// --- v1 migration ------------------------------------------------------------------------------------------------

function v1File(): string {
  return JSON.stringify({
    format_version: 1,
    name: 'Old',
    grid: { cols: 3, rows: 2 },
    parameters: {
      hex_width_mm: 8.0,
      hex_height_mm: 5.5,
      plate_min_thickness_mm: 2.0,
      groove_width_mm: 0.5,
      groove_depth_mm: 0.4,
    },
    groove_color: '#202020',
    groove_color_enabled: true,
    groove_color_depth_mm: 0.5,
    levels: [[0, 1], [0, 0], [2, 0]],
    // cols x rows; (0,0)=blue, (2,0)=blue, rest default grey
    colors: [
      ['#3050C8', '#C8C8C8'],
      ['#C8C8C8', '#C8C8C8'],
      ['#3050C8', '#C8C8C8'],
    ],
    wall_colors: [
      [null, null],
      [null, '#804020'],
      [null, null],
    ],
  });
}

describe('v1 migration', () => {
  it('migrates to a palette preserving colors', () => {
    const result = loadProject(v1File());
    const got = result.project;
    const at = (c: number, r: number) => got.hexIdAt(c, r);

    expect(result.warnings.some((w) => w.includes('migrated v1'))).toBe(true);
    // every hex resolves to the same RGB it had in v1
    expect(got.faceRgb(at(0, 0))).toEqual([0x30, 0x50, 0xc8]); // painted blue
    expect(got.faceRgb(at(2, 0))).toEqual([0x30, 0x50, 0xc8]);
    expect(got.faceRgb(at(1, 1))).toEqual([200, 200, 200]); // untouched -> default grey
    expect(got.faceRefAt(1, 1)).toBe(DEFAULT_REF); // untouched maps to DEFAULT
    // wall: set cell explicit, others inherit
    expect(got.wallRgb(at(1, 1))).toEqual([0x80, 0x40, 0x20]);
    expect(got.wallRefAt(0, 0)).toBe(INHERIT_REF);
    // groove color preserved
    expect(got.grooveRgb(at(0, 0))).toEqual([0x20, 0x20, 0x20]);
    expect(got.levelAt(2, 0)).toBe(2);
  });

  it('re-saves as v2', () => {
    const data = JSON.parse(saveProject(loadProject(v1File()).project));
    expect(data.format_version).toBe(2);
    expect('palette' in data && 'face_ref' in data).toBe(true);
    expect('colors' in data).toBe(false); // old keys dropped
  });
});
