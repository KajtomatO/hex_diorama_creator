/**
 * The UI's pure helpers: number-field parsing and stepping, labels and hints, and how a message's lines are laid
 * out. No DOM, so test/unit/ui runs them in Node.
 */
import type { StrokeTool } from '../core/editing';
import { PARAM_NAMES, type ParamName } from '../core/model';

// --- number fields (§8.3, §8.6) ---------------------------------------------------------------------------------

/** What a number field accepts. */
export interface NumberSpec {
  readonly min: number;
  readonly max: number;
  /** Decimals kept: 2 for millimetres (§8.6), 0 for whole numbers. */
  readonly decimals: number;
  /** Arrow keys, the wheel and the stepper buttons move by this much. */
  readonly step: number;
}

/** §8.6: the five parameters, 0.01–1000 mm with 2 decimals. */
export const MM_SPEC = { min: 0.01, max: 1000, decimals: 2 } as const;

/** §8.3: columns and rows of a new grid. */
export const GRID_SPEC: NumberSpec = { min: 1, max: 50, decimals: 0, step: 1 };

/** D32: the Set Level dialog. */
export const LEVEL_SPEC: NumberSpec = { min: 0, max: 9999, decimals: 0, step: 1 };

/** D4: the groove color's spill down the wall; 0 is allowed (no spill). */
export const SPILL_SPEC: NumberSpec = { min: 0, max: 1000, decimals: 2, step: 0.1 };

/** The sidebar's labels for the parameters, with their step (§8.6: 0.5 for the sizes, 0.1 for the groove). */
export const PARAM_FIELDS: readonly { readonly name: ParamName; readonly label: string; readonly title: string; readonly spec: NumberSpec }[] = [
  { name: 'hex_width_mm', label: 'Hex width', title: 'Flat-to-flat width of one hex.', spec: { ...MM_SPEC, step: 0.5 } },
  { name: 'hex_height_mm', label: 'Hex height (per level)', title: 'How much one level raises a hex.', spec: { ...MM_SPEC, step: 0.5 } },
  { name: 'plate_min_thickness_mm', label: 'Plate min thickness', title: 'Solid thickness under a level-0 hex.', spec: { ...MM_SPEC, step: 0.5 } },
  { name: 'groove_width_mm', label: 'Groove width', title: 'Width of the channel between two hexes of equal level. Must be less than the hex width.', spec: { ...MM_SPEC, step: 0.1 } },
  { name: 'groove_depth_mm', label: 'Groove depth', title: "How far the channel cuts below a hex's top. Must be less than the plate thickness.", spec: { ...MM_SPEC, step: 0.1 } },
];

/** A parameter's sidebar label. */
export function paramLabel(name: ParamName): string {
  return PARAM_FIELDS.find((f) => f.name === name)?.label ?? name;
}

/** Rounds to `decimals` places, away from binary noise (0.1 + 0.2 → 0.3). */
export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON * Math.sign(value)) * factor) / factor;
}

/** How a field shows a value: at most `decimals` places, trailing zeros dropped (8, 5.5, 0.45). */
export function formatNumber(value: number, decimals: number): string {
  return String(roundTo(value, decimals));
}

/** A value with its range as words, for messages: "between 0.01 and 1000". */
function rangeText(spec: Pick<NumberSpec, 'min' | 'max'>): string {
  return `between ${spec.min} and ${spec.max}`;
}

/**
 * What a typed entry means: a number rounded to the spec's decimals and inside its range, or the message to show
 * in red. A comma counts as the decimal point, as many keyboards type it.
 */
export function parseNumberEntry(text: string, spec: Pick<NumberSpec, 'min' | 'max' | 'decimals'>): { value: number } | { error: string } {
  const trimmed = text.trim().replace(',', '.');
  if (trimmed === '') return { error: `Enter a number ${rangeText(spec)}.` };
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(trimmed)) return { error: `"${text.trim()}" is not a number.` };
  const raw = Number(trimmed);
  if (!Number.isFinite(raw)) return { error: `"${text.trim()}" is not a number.` };
  if (spec.decimals === 0 && !Number.isInteger(raw)) return { error: `Enter a whole number ${rangeText(spec)}.` };
  const value = roundTo(raw, spec.decimals);
  if (value < spec.min || value > spec.max) return { error: `Must be ${rangeText(spec)}.` };
  return { value };
}

/**
 * One step up (`direction` 1) or down (-1) from `value`, rounded to the spec's decimals and clamped to its range,
 * as Qt's spin boxes stepped (0.45 + 0.1 = 0.55; 0.3 − 0.5 stops at the minimum).
 */
export function stepNumber(value: number, spec: NumberSpec, direction: 1 | -1, multiplier = 1): number {
  const step = spec.step * multiplier;
  const next = roundTo(value + direction * step, spec.decimals);
  return Math.min(spec.max, Math.max(spec.min, next));
}

/**
 * What a step (arrow key, wheel, stepper button) on a number box yields: the step from what is typed when it
 * parses (in range or not), else, for a field bound to a `committed` value, null, which means: drop the typing and
 * show the value again without stepping, as Qt's QDoubleSpinBox does (an emptied box plus ArrowUp shows 8.00 and
 * stays 8). A box with no committed value (a dialog's) steps from its range's minimum.
 */
export function stepEntry(text: string, spec: NumberSpec, direction: 1 | -1, multiplier = 1, committed?: number): number | null {
  const parsed = parseNumberEntry(text, { ...spec, min: -Infinity, max: Infinity });
  if ('value' in parsed) return stepNumber(parsed.value, spec, direction, multiplier);
  if (committed !== undefined) return null;
  return stepNumber(spec.min, spec, direction, multiplier);
}

/** Replaces the model's parameter names in a validation message with the sidebar's labels. */
export function humanizeMessage(message: string): string {
  let out = message;
  for (const name of PARAM_NAMES) out = out.split(name).join(paramLabel(name));
  return out;
}

// --- tools (§6.2, §8.4) -----------------------------------------------------------------------------------------

export interface ToolInfo {
  readonly tool: StrokeTool;
  readonly label: string;
  /** The tooltip: what the mouse does with this tool (§8.4). */
  readonly title: string;
  /** D33's key. */
  readonly key: string;
}

export const TOOLS: readonly ToolInfo[] = [
  { tool: 'raise', label: 'Raise / Lower', key: '1', title: 'Raise / Lower (1): click or drag raises each hex one level; right-click or Alt+click lowers it (never below 0). One drag is one undo step.' },
  { tool: 'paint', label: 'Paint', key: '2', title: 'Paint (2): click or drag paints hexes with the selected color; right-click or Alt+click resets them to the default. With "Paint walls" it paints the walls instead.' },
  { tool: 'select', label: 'Select', key: '3', title: 'Select (3): click adds a hex, drag a box to add many; right-click or right-drag removes. Esc clears the selection.' },
];

/** The status strip's mouse hint for the active tool. */
export function toolHint(tool: StrokeTool, paintWalls: boolean): string {
  const camera = 'Shift+drag: orbit · Ctrl+drag: pan · Wheel: zoom';
  switch (tool) {
    case 'raise':
      return `Click: raise · Right-click: lower · ${camera}`;
    case 'paint':
      return paintWalls ? `Click: paint walls · Right-click: clear walls · ${camera}` : `Click: paint · Right-click: clear · ${camera}`;
    case 'select':
      return `Click/drag: add · Right-click/drag: remove · ${camera}`;
  }
}

/** The navigation panel's mouse legend (§7.3, D3). */
export const MOUSE_LEGEND: readonly (readonly [string, string])[] = [
  ['Left / right', 'tool (apply / undo)'],
  ['Alt + left', 'tool, right button'],
  ['Shift + drag', 'orbit'],
  ['Ctrl + drag, middle', 'pan'],
  ['Ctrl + Shift + drag', 'spin'],
  ['Wheel', 'zoom to cursor'],
];

/** The keyboard shortcuts (D33), for the About box. */
export function shortcutList(mod: string): readonly (readonly [string, string])[] {
  return [
    [`${mod}+O`, 'Open'],
    [`${mod}+S`, 'Save'],
    [`${mod}+Shift+S`, 'Save As'],
    [`${mod}+Z`, 'Undo'],
    [`${mod}+Y, ${mod}+Shift+Z`, 'Redo'],
    ['1 / 2 / 3', 'Raise / Lower, Paint, Select'],
    ['W', 'Paint walls on/off'],
    ['Esc', 'Clear the selection'],
  ];
}

/** "Ctrl" or "⌘", from a platform string such as `navigator.platform`. */
export function modKeyFor(platform: string): string {
  return /mac|iphone|ipad/i.test(platform) ? '⌘' : 'Ctrl';
}

// --- messages ---------------------------------------------------------------------------------------------------

/** A message laid out: paragraphs, lists (the lines after one ending in ':') and diagnostics (code style). */
export type MessageBlock = { readonly kind: 'p'; readonly text: string } | { readonly kind: 'list'; readonly items: readonly string[] } | { readonly kind: 'code'; readonly text: string };

/** Lays out a message's lines: a line ending in ':' introduces a list of the lines that follow it. */
export function messageBlocks(lines: readonly string[]): MessageBlock[] {
  const blocks: MessageBlock[] = [];
  let list: string[] | null = null;
  for (const line of lines) {
    if (line.startsWith('Mesh check:')) {
      list = null;
      blocks.push({ kind: 'code', text: line });
    } else if (list !== null) {
      list.push(line);
    } else {
      blocks.push({ kind: 'p', text: line });
    }
    if (line.endsWith(':') && !line.startsWith('Mesh check:')) {
      list = [];
      blocks.push({ kind: 'list', items: list });
    }
  }
  return blocks.filter((b) => b.kind !== 'list' || b.items.length > 0);
}

/** How long an info toast stays: 6 s, plus a second per line past the second, at most 15 s. */
export function toastMs(lines: readonly string[]): number {
  return Math.min(15_000, 6_000 + Math.max(0, lines.length - 2) * 1_000);
}

// --- export (D25, D27, D28) ------------------------------------------------------------------------------------

/** How the Export panel describes the session's template: why it is unused (or null), and the line's tooltip. */
export interface TemplateStatus {
  readonly unused: string | null;
  readonly title: string;
}

/**
 * The 3MF export reuses the template only while the palette holds an imported color (D25) and the file is in
 * PrusaSlicer layout (D27); otherwise it runs standalone, and the panel must say so rather than promise reuse.
 */
export function templateStatus(imported: boolean, prusaLayout: boolean): TemplateStatus {
  if (!prusaLayout) {
    return { unused: 'unused: not a PrusaSlicer project', title: 'Not used: the file is not a PrusaSlicer project, so the 3MF export runs standalone (D27).' };
  }
  if (!imported) return { unused: 'unused: no imported colors', title: 'Not used: the palette holds no imported colors (D25).' };
  return { unused: null, title: "The colored 3MF export reuses this file's printer and extruder setup." };
}

// --- files ------------------------------------------------------------------------------------------------------

/** "3 h ago"-style age of a Recent projects entry, from ISO times; plain date past a week. */
export function ageText(savedAt: string, now: Date): string {
  const then = new Date(savedAt);
  const ms = now.getTime() - then.getTime();
  if (!Number.isFinite(ms)) return '';
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} d ago`;
  return then.toISOString().slice(0, 10);
}
