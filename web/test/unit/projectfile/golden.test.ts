// Cross-check against the Python app: test/fixtures/projectfile/*.hexdio were written (v2) or hand-written (v1,
// damaged v2) by gen_projectfile_fixtures.py, and expected.json holds the state the Python loader produced from
// each (py_load_state.dump). Where PLAN.md D16/D17 deliberately change the result, the test says so and asserts
// the PLAN.md behaviour instead.
import { describe, expect, it } from 'vitest';
import { loadProject, saveProject } from '../../../src/core/io/projectFile';
import { type DumpedState, dumpState, fixtureText, withoutWarnings } from './helpers';

const expected = JSON.parse(fixtureText('expected.json')) as Record<string, DumpedState>;

function load(name: string) {
  const result = loadProject(fixtureText(`${name}.hexdio`));
  return { state: dumpState(result.project), warnings: [...result.warnings], project: result.project };
}

describe('files written by the Python app', () => {
  for (const name of ['v2_default', 'v2_rich', 'v2_imported', 'v2_unicode']) {
    it(`${name}: loads into the same state, without warnings`, () => {
      const { state, warnings } = load(name);
      expect(warnings).toEqual([]);
      expect(state).toEqual(withoutWarnings(expected[name]));
    });

    it(`${name}: re-saves byte for byte as Python wrote it`, () => {
      const text = fixtureText(`${name}.hexdio`);
      expect(saveProject(loadProject(text).project)).toBe(text);
    });
  }

  it('v2_unicode keeps non-ASCII, control characters and exponent-form floats', () => {
    const { project } = load('v2_unicode');
    expect(project.name).toBe('Zamek Żółć — 山 🏔 "q" \\ tab\t nl\n del\u007f nul\u0000');
    expect(project.params.groove_width_mm).toBe(1e-5);
    expect(project.grooveColorDepthMm).toBe(1e16);
    expect(project.levelAt(2, 0)).toBe(10 ** 15);
  });

  it('v2_imported keeps every import index from the PrusaSlicer test file and the id gaps', () => {
    const { project } = load('v2_imported');
    const imported = project.palette.colors.filter((c) => c.source === 'imported');
    expect(imported.map((c) => c.importIndex).sort((a, b) => a! - b!)).toEqual([...Array(13).keys()]);
    expect(project.palette.contains(3)).toBe(false);
    expect(project.palette.defaultColor().name).toBe('Extruder 4');
  });
});

describe('damaged v2 files', () => {
  it('v2_repairs: §9.1 repairs give the same state as Python; one warning per kind', () => {
    const { state, warnings } = load('v2_repairs');
    expect(state).toEqual(withoutWarnings(expected.v2_repairs));
    // Python warned once per malformed palette entry; here each kind of repair is reported once, with a count.
    expect(warnings).toEqual([
      'clamped 2 negative level(s) to 0',
      'ignored 4 malformed palette entries',
      'repaired 3 invalid face reference(s)',
      'repaired 1 invalid wall reference(s)',
      'clamped negative groove_color_depth_mm (-2.5) to 0',
    ]);
  });

  it('v2_missing_fields: optional fields take their §9.1 values', () => {
    const { state, warnings } = load('v2_missing_fields');
    expect(state).toEqual(withoutWarnings(expected.v2_missing_fields));
    expect(warnings).toEqual([
      'missing/empty palette; using the starting palette',
      'face_ref shape (3, 2) != grid (2, 3); using defaults',
    ]);
    expect(state.name).toBe('Untitled');
    expect(state.groove_ref).toBe(0); // DEFAULT, not the new-project default (§9.1)
    expect(state.groove_color_enabled).toBe(true);
    expect(state.groove_color_depth_mm).toBe(0.5);
  });
});

describe('v1 files (§9.2)', () => {
  it('v1_basic: migrates exactly as Python does', () => {
    const { state, warnings } = load('v1_basic');
    expect(state).toEqual(withoutWarnings(expected.v1_basic));
    expect(warnings).toEqual(expected.v1_basic.warnings);
  });

  it('v1_no_groove: PLAN.md D16 gives the groove (70,70,70) where Python gave DEFAULT', () => {
    const { state, warnings } = load('v1_no_groove');
    const py = expected.v1_no_groove;
    // Python: groove_ref DEFAULT, i.e. the (200,200,200) fill of untouched faces.
    expect(py.groove_ref).toBe(0);
    expect(py.groove_rgb[0]).toEqual([200, 200, 200]);
    // D16: (70,70,70), appended after the hex colors as the next "Color N".
    const groove = state.palette[state.palette.length - 1];
    expect(groove).toEqual({ id: py.next_id, rgb: [70, 70, 70], name: `Color ${py.palette.length + 1}`, source: 'builtin' });
    expect(state.groove_ref).toBe(groove.id);
    expect(state.groove_rgb.every((c) => c.join() === '70,70,70')).toBe(true);
    // Everything else as Python.
    expect({ ...state, palette: state.palette.slice(0, -1), next_id: py.next_id, groove_ref: 0, groove_rgb: py.groove_rgb }).toEqual(
      withoutWarnings(py),
    );
    expect(warnings).toEqual([`migrated v1 project to palette format (${py.palette.length + 1} colors)`]);
  });

  it('v1_bad_colors: same state as Python; PLAN.md D16 reports the unparseable colors', () => {
    const { state, warnings } = load('v1_bad_colors');
    expect(state).toEqual(withoutWarnings(expected.v1_bad_colors));
    // Python: no repair warning (its counter was never incremented, §9.2 step 4).
    expect(expected.v1_bad_colors.warnings).toEqual(['migrated v1 project to palette format (6 colors)']);
    // 5 faces ("#GGGGGG", "nothex", null, 12, "#10203"), 2 walls ("#12", true), the groove ("bogus").
    expect(warnings).toEqual([
      'repaired 8 invalid hex color(s) during migration',
      'migrated v1 project to palette format (6 colors)',
    ]);
  });
});
