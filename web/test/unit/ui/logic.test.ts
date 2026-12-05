import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMETERS, PARAM_NAMES, ValidationError, validateParameters, withChange } from '../../../src/core/model';
import {
  GRID_SPEC,
  LEVEL_SPEC,
  MM_SPEC,
  MOUSE_LEGEND,
  PARAM_FIELDS,
  SPILL_SPEC,
  TOOLS,
  ageText,
  formatNumber,
  humanizeMessage,
  messageBlocks,
  modKeyFor,
  paramLabel,
  parseNumberEntry,
  roundTo,
  shortcutList,
  stepEntry,
  templateStatus,
  stepNumber,
  toastMs,
  toolHint,
} from '../../../src/ui/logic';

const mm = { ...MM_SPEC, step: 0.5 };

describe('parseNumberEntry (§8.3, §8.6: 0.01–1000 mm, 2 decimals)', () => {
  it('accepts numbers in range and rounds them to 2 decimals, as the Qt spin boxes did', () => {
    expect(parseNumberEntry('8', mm)).toEqual({ value: 8 });
    expect(parseNumberEntry(' 5.5 ', mm)).toEqual({ value: 5.5 });
    expect(parseNumberEntry('0.456', mm)).toEqual({ value: 0.46 });
    expect(parseNumberEntry('.5', mm)).toEqual({ value: 0.5 });
    expect(parseNumberEntry('1e2', mm)).toEqual({ value: 100 });
    expect(parseNumberEntry('1000', mm)).toEqual({ value: 1000 });
    expect(parseNumberEntry('0.01', mm)).toEqual({ value: 0.01 });
  });

  it('takes a comma as the decimal point', () => {
    expect(parseNumberEntry('0,4', mm)).toEqual({ value: 0.4 });
  });

  it('refuses text, blanks, infinities and out-of-range values with a message', () => {
    for (const bad of ['', '  ', 'abc', '8mm', '1..2', 'Infinity', 'NaN', '0x10']) expect(parseNumberEntry(bad, mm)).toHaveProperty('error');
    expect(parseNumberEntry('0', mm)).toEqual({ error: 'Must be between 0.01 and 1000.' });
    expect(parseNumberEntry('-1', mm)).toEqual({ error: 'Must be between 0.01 and 1000.' });
    expect(parseNumberEntry('1000.01', mm)).toEqual({ error: 'Must be between 0.01 and 1000.' });
    // Rounded to 2 decimals first, so 0.004 is 0.00, below the minimum.
    expect(parseNumberEntry('0.004', mm)).toEqual({ error: 'Must be between 0.01 and 1000.' });
    expect(parseNumberEntry('abc', mm)).toEqual({ error: '"abc" is not a number.' });
  });

  it('grid size: whole numbers 1–50 (§8.3)', () => {
    expect(parseNumberEntry('8', GRID_SPEC)).toEqual({ value: 8 });
    expect(parseNumberEntry('50', GRID_SPEC)).toEqual({ value: 50 });
    expect(parseNumberEntry('51', GRID_SPEC)).toEqual({ error: 'Must be between 1 and 50.' });
    expect(parseNumberEntry('0', GRID_SPEC)).toHaveProperty('error');
    expect(parseNumberEntry('2.5', GRID_SPEC)).toEqual({ error: 'Enter a whole number between 1 and 50.' });
  });

  it('Set Level: whole numbers 0–9999 (D32)', () => {
    expect(parseNumberEntry('0', LEVEL_SPEC)).toEqual({ value: 0 });
    expect(parseNumberEntry('9999', LEVEL_SPEC)).toEqual({ value: 9999 });
    expect(parseNumberEntry('10000', LEVEL_SPEC)).toHaveProperty('error');
    expect(parseNumberEntry('-1', LEVEL_SPEC)).toHaveProperty('error');
    expect(parseNumberEntry('1.5', LEVEL_SPEC)).toHaveProperty('error');
  });

  it('spill depth may be 0 (D4)', () => {
    expect(parseNumberEntry('0', SPILL_SPEC)).toEqual({ value: 0 });
    expect(parseNumberEntry('-0.1', SPILL_SPEC)).toHaveProperty('error');
  });
});

describe('stepNumber (§8.6: steps 0.5 for sizes, 0.1 for the groove; stepping commits at once)', () => {
  it('steps by the field step, rounds away binary noise, and clamps to the range', () => {
    const groove = PARAM_FIELDS.find((f) => f.name === 'groove_width_mm')!.spec;
    expect(stepNumber(0.5, groove, 1)).toBe(0.6);
    expect(stepNumber(0.2, groove, 1)).toBe(0.3);
    expect(stepNumber(0.45, groove, 1)).toBe(0.55);
    expect(stepNumber(0.05, groove, -1)).toBe(0.01);
    expect(stepNumber(8, mm, 1)).toBe(8.5);
    expect(stepNumber(999.8, mm, 1)).toBe(1000);
    expect(stepNumber(5, mm, 1, 10)).toBe(10);
    expect(stepNumber(9999, LEVEL_SPEC, 1)).toBe(9999);
    expect(stepNumber(0, LEVEL_SPEC, -1)).toBe(0);
  });
});

describe('stepEntry (a step on what is typed, §8.6, as Qt\'s spin boxes)', () => {
  it('steps from the typing when it parses, even out of range', () => {
    expect(stepEntry('9', mm, 1, 1, 8)).toBe(9.5);
    expect(stepEntry('9,5', mm, -1, 10, 8)).toBe(4.5);
    expect(stepEntry('5000', mm, -1, 1, 8)).toBe(1000);
  });

  it('a field bound to a value drops typing that does not parse instead of stepping from the minimum (8 stays 8)', () => {
    expect(stepEntry('', mm, 1, 1, 8)).toBeNull();
    expect(stepEntry('abc', mm, -1, 1, 8)).toBeNull();
  });

  it('a box with no committed value (a dialog\'s) steps from the minimum', () => {
    expect(stepEntry('', LEVEL_SPEC, 1)).toBe(1);
    expect(stepEntry('', mm, -1)).toBe(mm.min);
  });
});

describe('the parameter fields', () => {
  it('cover the five parameters in file order with §8.6 steps', () => {
    expect(PARAM_FIELDS.map((f) => f.name)).toEqual([...PARAM_NAMES]);
    expect(PARAM_FIELDS.map((f) => f.spec.step)).toEqual([0.5, 0.5, 0.5, 0.1, 0.1]);
    for (const f of PARAM_FIELDS) expect([f.spec.min, f.spec.max, f.spec.decimals]).toEqual([0.01, 1000, 2]);
  });

  it('show the model defaults as the Python fields did', () => {
    expect(PARAM_FIELDS.map((f) => formatNumber(DEFAULT_PARAMETERS[f.name], f.spec.decimals))).toEqual(['8', '5.5', '2', '0.5', '0.4']);
  });

  it('humanizeMessage puts the labels into the model messages', () => {
    let message = '';
    try {
      withChange(DEFAULT_PARAMETERS, 'groove_width_mm', 9);
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      message = (error as Error).message;
    }
    expect(message).toContain('groove_width_mm');
    expect(humanizeMessage(message)).toBe(message.replace('groove_width_mm', 'Groove width').replace('hex_width_mm', 'Hex width'));
    expect(humanizeMessage(validateParameters({ ...DEFAULT_PARAMETERS, groove_depth_mm: 3 })!)).toContain('Groove depth');
    expect(paramLabel('plate_min_thickness_mm')).toBe('Plate min thickness');
  });
});

describe('formatNumber / roundTo', () => {
  it('drops trailing zeros and keeps at most the given decimals', () => {
    expect(formatNumber(8, 2)).toBe('8');
    expect(formatNumber(0.4, 2)).toBe('0.4');
    expect(formatNumber(0.1 + 0.2, 2)).toBe('0.3');
    expect(formatNumber(1.005, 2)).toBe('1.01');
    expect(roundTo(2.675, 2)).toBe(2.68);
    expect(formatNumber(7, 0)).toBe('7');
  });
});

describe('tools (§6.2, §8.4, D10, D33)', () => {
  it('lists Raise / Lower, Paint, Select with their keys and mouse tooltips', () => {
    expect(TOOLS.map((t) => [t.tool, t.label, t.key])).toEqual([
      ['raise', 'Raise / Lower', '1'],
      ['paint', 'Paint', '2'],
      ['select', 'Select', '3'],
    ]);
    for (const t of TOOLS) expect(t.title).toMatch(/click/i);
  });

  it('the status hint follows the tool and the paint target', () => {
    expect(toolHint('raise', false)).toMatch(/^Click: raise · Right-click: lower/);
    expect(toolHint('paint', false)).toMatch(/^Click: paint · Right-click: clear/);
    expect(toolHint('paint', true)).toMatch(/^Click: paint walls/);
    expect(toolHint('select', false)).toMatch(/^Click\/drag: add/);
    for (const t of TOOLS) expect(toolHint(t.tool, false)).toContain('Shift+drag: orbit');
  });

  it('the mouse legend names D3 scheme: Alt+left secondary, Shift orbit, Ctrl pan, Ctrl+Shift spin, wheel zoom', () => {
    const text = MOUSE_LEGEND.map(([a, b]) => `${a}: ${b}`).join('\n');
    for (const part of ['Alt + left', 'Shift + drag: orbit', 'Ctrl + drag, middle: pan', 'Ctrl + Shift + drag: spin', 'Wheel: zoom to cursor']) expect(text).toContain(part);
  });

  it('the shortcut list has D33 and no New shortcut', () => {
    const keys = shortcutList('Ctrl').map(([k]) => k);
    expect(keys).toEqual(['Ctrl+O', 'Ctrl+S', 'Ctrl+Shift+S', 'Ctrl+Z', 'Ctrl+Y, Ctrl+Shift+Z', '1 / 2 / 3', 'W', 'Esc']);
    expect(keys.join()).not.toContain('+N');
    expect(modKeyFor('MacIntel')).toBe('⌘');
    expect(modKeyFor('Linux x86_64')).toBe('Ctrl');
  });
});

describe('messageBlocks', () => {
  it('turns the lines after a line ending in ":" into a list (load warnings, §8.8)', () => {
    expect(messageBlocks(['castle.hexdio was repaired while loading:', 'clamped 2 negative level(s) to 0', 'repaired 1 invalid face reference(s)'])).toEqual([
      { kind: 'p', text: 'castle.hexdio was repaired while loading:' },
      { kind: 'list', items: ['clamped 2 negative level(s) to 0', 'repaired 1 invalid face reference(s)'] },
    ]);
  });

  it('shows the mesh check of a failed export as diagnostics (D37)', () => {
    expect(messageBlocks(['The union failed.', 'No STL was written.', 'Mesh check: watertight=false, open_edges=3'])).toEqual([
      { kind: 'p', text: 'The union failed.' },
      { kind: 'p', text: 'No STL was written.' },
      { kind: 'code', text: 'Mesh check: watertight=false, open_edges=3' },
    ]);
  });

  it('keeps plain summaries as paragraphs and drops an empty list', () => {
    expect(messageBlocks(['Wrote a.stl', '12 triangles'])).toEqual([
      { kind: 'p', text: 'Wrote a.stl' },
      { kind: 'p', text: '12 triangles' },
    ]);
    expect(messageBlocks(['Extruders:'])).toEqual([{ kind: 'p', text: 'Extruders:' }]);
  });

  it('toasts stay longer for longer messages, up to 15 s', () => {
    expect(toastMs(['a'])).toBe(6000);
    expect(toastMs(['a', 'b', 'c', 'd'])).toBe(8000);
    expect(toastMs(new Array(40).fill('x'))).toBe(15000);
  });
});

describe('ageText (Recent projects, D31)', () => {
  const now = new Date('2026-12-05T12:00:00Z');
  it('says how long ago an entry was saved', () => {
    expect(ageText('2026-12-05T11:59:40Z', now)).toBe('just now');
    expect(ageText('2026-12-05T11:15:00Z', now)).toBe('45 min ago');
    expect(ageText('2026-12-05T07:00:00Z', now)).toBe('5 h ago');
    expect(ageText('2026-12-02T12:00:00Z', now)).toBe('3 d ago');
    expect(ageText('2026-10-01T12:00:00Z', now)).toBe('2026-10-01');
    expect(ageText('not a date', now)).toBe('');
  });
});

describe('templateStatus (Export panel, D25, D27, D28)', () => {
  it('promises reuse only when the export will reuse the file', () => {
    expect(templateStatus(true, true).unused).toBeNull();
    expect(templateStatus(true, true).title).toMatch(/reuses this file's printer/);
    expect(templateStatus(false, true).unused).toBe('unused: no imported colors');
    // A core 3MF with base materials gives colors, but the export runs standalone (D27).
    expect(templateStatus(true, false)).toEqual({ unused: 'unused: not a PrusaSlicer project', title: expect.stringMatching(/runs standalone/) });
    expect(templateStatus(false, false).unused).toBe('unused: not a PrusaSlicer project');
  });
});
