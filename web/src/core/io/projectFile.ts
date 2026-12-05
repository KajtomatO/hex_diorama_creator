/**
 * The `.hexdio` project file (DESIGN.md §9): a lossless JSON writer and a defensive reader that repairs what it
 * can (with warnings), refuses what it cannot (ProjectFileError), and migrates version 1 files (§9.2).
 *
 * The reader follows §9.1 plus PLAN.md D16 and D17, which replace the "Not validated by the current loader" rows:
 * - palette entries with an id below 1 or a duplicate id are skipped (warning);
 * - an imported entry without a usable `import_index` loads as builtin (warning);
 * - `levels` must be a cols×rows array of safe integers, `cols` / `rows` integer numbers (refused otherwise);
 * - malformed, non-integer and ragged references fall back to the slot default (warning);
 * - parameters must be finite numbers; `NaN` / `Infinity` literals (which Python writes) are parsed so they are
 *   refused with a clear message rather than as "not JSON";
 * - a non-boolean `groove_color_enabled` becomes true, a non-string `name` "Untitled", a non-numeric
 *   `groove_color_depth_mm` 0.5, each with a warning;
 * - v1 files report their unparseable colors, and a v1 file without `groove_color` gets (70, 70, 70).
 *
 * The writer reproduces Python's `json.dump(indent=2)` byte for byte (key order, `8.0` floats, `\uXXXX` escapes),
 * so a file round-trips between the two apps without a diff.
 */
import {
  type ColorSource,
  DEFAULT_GROOVE_COLOR_DEPTH_MM,
  DEFAULT_PROJECT_NAME,
  DEFAULT_REF,
  INHERIT_REF,
  MAX_COLOR_ID,
  PARAM_NAMES,
  Palette,
  type PaletteColor,
  type ParamName,
  Project,
  type ProjectState,
  type RGB,
  STARTING_PALETTE,
  ValidationError,
  isParamName,
  makeColor,
  makeParameters,
  rgbToHex,
  validateGrid,
} from '../model';

/** Canonical project file extension. */
export const HEXDIO_EXTENSION = '.hexdio';

/** The version this build writes. It reads 1 (migrated, §9.2) and 2. */
export const FORMAT_VERSION = 2;

/** The v1 default fill: untouched v1 hexes had it, so it becomes palette position 0 and `DEFAULT_REF` (§9.2). */
export const V1_DEFAULT_COLOR: RGB = Object.freeze([200, 200, 200]) as unknown as RGB;

/** The v1 groove fallback, for an unparseable or (PLAN.md D16) missing `groove_color`. */
export const V1_DEFAULT_GROOVE_COLOR: RGB = Object.freeze([70, 70, 70]) as unknown as RGB;

/** A file that cannot be read as a project at all (§9.1 "Fatal"). The message says why, for the user. */
export class ProjectFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectFileError';
  }
}

/** A loaded project plus one human-readable line per kind of repair made while loading. */
export interface LoadResult {
  readonly project: Project;
  readonly warnings: readonly string[];
}

export interface SaveOptions {
  /** No whitespace at all: for autosave snapshots (PLAN.md D30), not for files people read. */
  readonly compact?: boolean;
}

// --- writer -----------------------------------------------------------------------------------------------------

/**
 * The project as `.hexdio` text (§9): format version 2, keys in the §9 order, colors as upper-case `#RRGGBB`,
 * `import_index` only on imported colors, per-hex arrays as `[col][row]`. Accepts a {@link Project} or any
 * {@link ProjectState} (a Project satisfies the interface).
 */
export function saveProject(project: ProjectState, options: SaveOptions = {}): string {
  const { cols, rows } = project;
  const doc: JsonObject = {
    format_version: FORMAT_VERSION,
    name: project.name,
    grid: { cols, rows },
    parameters: Object.fromEntries(PARAM_NAMES.map((n) => [n, new PyFloat(project.params[n])])),
    palette: project.palette.colors.map(colorToJson),
    groove_ref: project.grooveRef,
    groove_color_enabled: project.grooveColorEnabled,
    groove_color_depth_mm: new PyFloat(project.grooveColorDepthMm),
    levels: grid2d(project.levels, cols, rows),
    face_ref: grid2d(project.faceRef, cols, rows),
    wall_ref: grid2d(project.wallRef, cols, rows),
  };
  return options.compact ? writeCompact(doc) : writeIndented(doc, '');
}

function colorToJson(c: PaletteColor): JsonObject {
  const out: JsonObject = { id: c.id, rgb: rgbToHex(c.rgb), name: c.name, source: c.source };
  if (c.importIndex !== undefined) out.import_index = c.importIndex;
  return out;
}

/** Hex-id order (`col × rows + row`) back to the file's `[col][row]` nesting. */
function grid2d(flat: ArrayLike<number>, cols: number, rows: number): number[][] {
  return Array.from({ length: cols }, (_, c) => Array.from({ length: rows }, (_, r) => flat[c * rows + r]));
}

/** A number Python holds as a float, so it is written `8.0`, not `8`. Plain numbers are written as integers. */
class PyFloat {
  constructor(readonly value: number) {}
}

type JsonValue = number | string | boolean | PyFloat | JsonValue[] | JsonObject;
interface JsonObject {
  [key: string]: JsonValue;
}

/** Python's `json.dumps(indent=2)` layout: every element on its own line, `": "` after keys, empty `[]` / `{}`. */
function writeIndented(v: JsonValue, indent: string): string {
  if (Array.isArray(v)) {
    if (v.length === 0) return '[]';
    const inner = indent + '  ';
    return '[\n' + v.map((x) => inner + writeIndented(x, inner)).join(',\n') + '\n' + indent + ']';
  }
  if (isJsonObject(v)) {
    const keys = Object.keys(v);
    if (keys.length === 0) return '{}';
    const inner = indent + '  ';
    return '{\n' + keys.map((k) => inner + pyString(k) + ': ' + writeIndented(v[k], inner)).join(',\n') + '\n' + indent + '}';
  }
  return writeScalar(v);
}

function writeCompact(v: JsonValue): string {
  if (Array.isArray(v)) return '[' + v.map(writeCompact).join(',') + ']';
  if (isJsonObject(v)) return '{' + Object.keys(v).map((k) => pyString(k) + ':' + writeCompact(v[k])).join(',') + '}';
  return writeScalar(v);
}

function isJsonObject(v: JsonValue): v is JsonObject {
  return typeof v === 'object' && !(v instanceof PyFloat) && !Array.isArray(v);
}

function writeScalar(v: number | string | boolean | PyFloat): string {
  if (v instanceof PyFloat) return pyFloatRepr(v.value);
  if (typeof v === 'string') return pyString(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return pyIntRepr(v);
}

/** Integers as Python writes them. Every integer the model holds is safe, so `String` gives plain digits. */
function pyIntRepr(v: number): string {
  if (!Number.isSafeInteger(v)) throw new ValidationError(`cannot write ${v} as an integer`);
  return String(v === 0 ? 0 : v); // -0 -> "0"
}

/**
 * Python's `repr(float)`: the shortest round-trip digits (as JavaScript also finds them), positional for
 * decimal exponents -5 < e < 16 with at least one fractional digit, otherwise `d.ddde±XX`.
 */
export function pyFloatRepr(x: number): string {
  if (Number.isNaN(x)) return 'NaN';
  if (x === Infinity) return 'Infinity';
  if (x === -Infinity) return '-Infinity';
  if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0';
  const [mantissa, expText] = x.toExponential().split('e');
  const exp = Number(expText);
  const sign = mantissa.startsWith('-') ? '-' : '';
  const digits = mantissa.replace('-', '').replace('.', '');
  if (exp < -4 || exp >= 16) {
    const frac = digits.length > 1 ? '.' + digits.slice(1) : '';
    const e = String(Math.abs(exp)).padStart(2, '0');
    return `${sign}${digits[0]}${frac}e${exp < 0 ? '-' : '+'}${e}`;
  }
  if (exp < 0) return `${sign}0.${'0'.repeat(-exp - 1)}${digits}`;
  const intPart = digits.slice(0, exp + 1).padEnd(exp + 1, '0');
  const fracPart = digits.slice(exp + 1) || '0';
  return `${sign}${intPart}.${fracPart}`;
}

/** A JSON string literal as Python's `ensure_ascii=True` writes it: everything outside printable ASCII escaped. */
export function pyString(s: string): string {
  return JSON.stringify(s).replace(/[^\x20-\x7e]/g, (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
}

// --- reader -----------------------------------------------------------------------------------------------------

/**
 * Reads `.hexdio` text (any version this build knows) into a fresh project. Damaged data is repaired where §9.1 /
 * PLAN.md D17 say so, each kind of repair reported once in `warnings`; a file that cannot be honoured throws
 * {@link ProjectFileError}. Nothing else escapes: any unexpected failure is reported as a ProjectFileError too.
 */
export function loadProject(text: string): LoadResult {
  try {
    return load(text);
  } catch (e) {
    if (e instanceof ProjectFileError) throw e;
    // The reader validates everything before the model sees it, so this is a reader bug; still never crash the UI.
    throw new ProjectFileError(`cannot load the project (internal error: ${e instanceof Error ? e.message : String(e)})`);
  }
}

function load(text: string): LoadResult {
  if (typeof text !== 'string') throw new ProjectFileError('cannot read the file: not text');
  const data = parseJson(text);
  if (!isPlainObject(data)) throw new ProjectFileError('top-level JSON must be an object');

  const version = own(data, 'format_version');
  if (version !== 1 && version !== FORMAT_VERSION) {
    throw new ProjectFileError(
      `unsupported format_version ${describe(version)} (this build reads 1 and ${FORMAT_VERSION})`,
    );
  }

  const warnings: string[] = [];
  const { cols, rows } = readGrid(data);
  const params = readParameters(data);
  const name = readName(data, warnings);
  const levels = readLevels(own(data, 'levels'), cols, rows, warnings);

  let palette: Palette;
  let faceRef: Int32Array;
  let wallRef: Int32Array;
  let grooveRef: number;
  let grooveColorEnabled: boolean;
  let grooveColorDepthMm: number;
  if (version === 1) {
    let unparseable: number;
    ({ palette, faceRef, wallRef, grooveRef, unparseable } = migrateV1Colors(data, cols, rows));
    ({ grooveColorEnabled, grooveColorDepthMm } = readGrooveSettings(data, warnings));
    if (unparseable > 0) warnings.push(`repaired ${unparseable} invalid hex color(s) during migration`);
    warnings.push(`migrated v1 project to palette format (${palette.size} colors)`);
  } else {
    palette = readPalette(own(data, 'palette'), warnings);
    faceRef = readRefs(own(data, 'face_ref'), 'face', cols, rows, palette, warnings);
    wallRef = readRefs(own(data, 'wall_ref'), 'wall', cols, rows, palette, warnings);
    grooveRef = readGrooveRef(own(data, 'groove_ref'), palette, warnings);
    ({ grooveColorEnabled, grooveColorDepthMm } = readGrooveSettings(data, warnings));
  }

  const project = Project.fromState({
    name,
    cols,
    rows,
    params,
    palette,
    levels,
    faceRef,
    wallRef,
    grooveRef,
    grooveColorEnabled,
    grooveColorDepthMm,
  });
  return { project, warnings: Object.freeze(warnings) };
}

// --- JSON ---------------------------------------------------------------------------------------------------------

/** Placeholder for a `NaN` / `Infinity` literal during the second parse; the NUL keeps it out of real names. */
const NON_FINITE_TAG = '\u0000hexdio-non-finite:';

/**
 * `JSON.parse`, plus Python's non-standard `NaN`, `Infinity` and `-Infinity` literals (its `json` module writes
 * and reads them). They come back as the numbers they name, so the field rules decide (a NaN parameter is refused
 * for being non-finite, not for being "not JSON"). A leading byte-order mark is ignored.
 */
function parseJson(text: string): unknown {
  const body = text.startsWith('﻿') ? text.slice(1) : text;
  try {
    return JSON.parse(body);
  } catch (first) {
    const tagged = tagNonFiniteLiterals(body);
    if (tagged !== null) {
      try {
        return JSON.parse(tagged, (_key, value: unknown) => {
          if (typeof value === 'string' && value.startsWith(NON_FINITE_TAG)) {
            const literal = value.slice(NON_FINITE_TAG.length);
            if (literal === 'NaN') return NaN;
            if (literal === 'Infinity') return Infinity;
            if (literal === '-Infinity') return -Infinity;
          }
          return value;
        });
      } catch {
        // fall through: report the original error, which points at the real problem
      }
    }
    throw new ProjectFileError(`not valid JSON: ${first instanceof Error ? first.message : String(first)}`);
  }
}

/** The text with every `NaN` / `Infinity` / `-Infinity` outside a string replaced by a tagged string, or null if none. */
function tagNonFiniteLiterals(text: string): string | null {
  let out = '';
  let found = false;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') {
      // copy the whole string literal, honouring escapes
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    const literal = ['-Infinity', 'Infinity', 'NaN'].find((lit) => text.startsWith(lit, i));
    if (literal !== undefined && !/[A-Za-z0-9_.]/.test(text[i - 1] ?? ' ') && !/[A-Za-z0-9_]/.test(text[i + literal.length] ?? ' ')) {
      out += JSON.stringify(NON_FINITE_TAG + literal);
      i += literal.length;
      found = true;
      continue;
    }
    out += ch;
    i += 1;
  }
  return found ? out : null;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** An own property only, so keys such as `constructor` never pick up Object.prototype members. */
function own(obj: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

/** A value for an error message: JSON spelling where possible ("missing" for an absent field). */
function describe(v: unknown): string {
  if (v === undefined) return 'missing';
  if (typeof v === 'number') return String(v);
  try {
    const s = JSON.stringify(v) ?? typeof v;
    return s.length > 60 ? s.slice(0, 57) + '...' : s;
  } catch {
    return typeof v;
  }
}

/** numpy's shape of nested lists: `[]` for a scalar, null for a ragged or mixed nesting. */
function shapeOf(v: unknown): number[] | null {
  if (!Array.isArray(v)) return [];
  if (v.length === 0) return [0];
  const first = shapeOf(v[0]);
  if (first === null) return null;
  for (let i = 1; i < v.length; i++) {
    const s = shapeOf(v[i]);
    if (s === null || s.length !== first.length || s.some((d, k) => d !== first[k])) return null;
  }
  return [v.length, ...first];
}

/** A shape as Python prints a tuple: `()`, `(5,)`, `(3, 4)`. */
function tupleText(shape: readonly number[]): string {
  return shape.length === 1 ? `(${shape[0]},)` : `(${shape.join(', ')})`;
}

// --- fields ---------------------------------------------------------------------------------------------------------

/** `grid.cols` / `grid.rows`: integer numbers in 1..50 (D17: no truncation, no numeric strings). */
function readGrid(data: Record<string, unknown>): { cols: number; rows: number } {
  const grid = own(data, 'grid');
  if (!isPlainObject(grid)) throw new ProjectFileError(`invalid grid: expected an object with cols and rows, got ${describe(grid)}`);
  const cols = own(grid, 'cols');
  const rows = own(grid, 'rows');
  // Type-checked here so the model's message formatting never sees a parsed object (its String() can throw).
  for (const [field, value] of [['cols', cols], ['rows', rows]] as const) {
    if (typeof value !== 'number') throw new ProjectFileError(`invalid grid: ${field} must be an integer, got ${describe(value)}`);
  }
  try {
    validateGrid(cols as number, rows as number);
  } catch (e) {
    if (e instanceof ValidationError) throw new ProjectFileError(`invalid grid: ${e.message}`);
    throw e;
  }
  return { cols: cols as number, rows: rows as number };
}

/**
 * `parameters`: an object of known names with finite numbers (§9.1, D17); a missing name takes its §4.2 default,
 * so `{}` loads. Anything else, or a set breaking a §4.2 rule, refuses the file.
 */
function readParameters(data: Record<string, unknown>) {
  const raw = own(data, 'parameters');
  if (!isPlainObject(raw)) throw new ProjectFileError(`invalid parameters: expected an object, got ${describe(raw)}`);
  for (const [name, value] of Object.entries(raw)) {
    // Unknown names are left to makeParameters (it lists them all); non-numbers are refused here, with the
    // model's wording, so its String() never formats a parsed object.
    if (isParamName(name) && typeof value !== 'number') {
      throw new ProjectFileError(`invalid parameters: ${name} must be a finite number > 0, got ${describe(value)}`);
    }
  }
  try {
    return makeParameters(raw as Partial<Record<ParamName, number>>);
  } catch (e) {
    if (e instanceof ValidationError) throw new ProjectFileError(`invalid parameters: ${e.message}`);
    throw e;
  }
}

/** `name`: missing → "Untitled" silently; not a string → "Untitled" with a warning (D17). */
function readName(data: Record<string, unknown>, warnings: string[]): string {
  const raw = own(data, 'name');
  if (raw === undefined) return DEFAULT_PROJECT_NAME;
  if (typeof raw === 'string') return raw;
  warnings.push(`project name ${describe(raw)} is not text; using "${DEFAULT_PROJECT_NAME}"`);
  return DEFAULT_PROJECT_NAME;
}

/**
 * `levels`: a cols×rows array of safe integers, else the file is refused (§9.1, D17, D32). Negative levels are
 * clamped to 0 with one warning.
 */
function readLevels(raw: unknown, cols: number, rows: number, warnings: string[]): Float64Array {
  if (raw === undefined) throw new ProjectFileError(`levels missing (expected a ${cols}×${rows} array)`);
  const shape = shapeOf(raw);
  if (shape === null) {
    throw new ProjectFileError(`levels shape does not match grid (${cols}, ${rows}): the array is ragged or mixes lists and values`);
  }
  if (shape.length !== 2 || shape[0] !== cols || shape[1] !== rows) {
    throw new ProjectFileError(`levels shape ${tupleText(shape)} does not match grid (${cols}, ${rows})`);
  }
  const grid = raw as unknown[][];
  const out = new Float64Array(cols * rows);
  let negative = 0;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const v = grid[c][r];
      if (typeof v !== 'number' || !Number.isSafeInteger(v)) {
        throw new ProjectFileError(`level at (${c}, ${r}) must be a whole number, got ${describe(v)}`);
      }
      if (v < 0) negative += 1;
      out[c * rows + r] = Math.max(0, v);
    }
  }
  if (negative > 0) warnings.push(`clamped ${negative} negative level(s) to 0`);
  return out;
}

/**
 * `palette` (§9.1, D17). Entries that are not objects or lack a usable `id` / `rgb` / `source` are skipped, as are
 * ids below 1 (they collide with the sentinels) and repeated ids (the first is kept, as references resolved to
 * it). An imported entry without a valid `import_index` becomes builtin; an `import_index` on a builtin entry is
 * dropped silently (no build ever wrote one and none ever used it). Missing, empty, or emptied by skipping → the
 * starting palette. One warning per kind.
 */
function readPalette(raw: unknown, warnings: string[]): Palette {
  const colors: PaletteColor[] = [];
  const seen = new Set<number>();
  let malformed = 0;
  let belowOne = 0;
  let duplicate = 0;
  let unpinned = 0;
  let badName = 0;
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (!isPlainObject(entry)) {
        malformed += 1;
        continue;
      }
      const id = own(entry, 'id');
      const rgb = parseFileColor(own(entry, 'rgb'));
      const sourceRaw = own(entry, 'source') === undefined ? 'builtin' : own(entry, 'source');
      if (typeof id !== 'number' || !Number.isInteger(id) || id > MAX_COLOR_ID || rgb === null) {
        malformed += 1;
        continue;
      }
      if (sourceRaw !== 'builtin' && sourceRaw !== 'imported') {
        malformed += 1;
        continue;
      }
      if (id < 1) {
        belowOne += 1;
        continue;
      }
      if (seen.has(id)) {
        duplicate += 1;
        continue;
      }
      let name = own(entry, 'name');
      if (name === undefined) {
        name = '';
      } else if (typeof name !== 'string') {
        badName += 1;
        name = '';
      }
      let source: ColorSource = sourceRaw;
      let importIndex: number | undefined;
      if (source === 'imported') {
        const idx = own(entry, 'import_index');
        if (typeof idx === 'number' && Number.isSafeInteger(idx) && idx >= 0) {
          importIndex = idx === 0 ? 0 : idx; // -0 (a legal JSON number) is slot 0
        } else {
          unpinned += 1;
          source = 'builtin';
        }
      }
      seen.add(id);
      colors.push(makeColor(id, rgb, name as string, source, importIndex));
    }
  }
  if (malformed > 0) warnings.push(`ignored ${malformed} malformed palette entr${malformed === 1 ? 'y' : 'ies'}`);
  if (belowOne > 0) warnings.push(`ignored ${belowOne} palette entr${belowOne === 1 ? 'y' : 'ies'} with an id below 1`);
  if (duplicate > 0) warnings.push(`ignored ${duplicate} palette entr${duplicate === 1 ? 'y' : 'ies'} with a duplicate id`);
  if (badName > 0) warnings.push(`cleared ${badName} palette color name(s) that were not text`);
  if (unpinned > 0) warnings.push(`loaded ${unpinned} imported palette color(s) without a valid import_index as builtin`);
  if (colors.length === 0) {
    warnings.push('missing/empty palette; using the starting palette');
    return new Palette(STARTING_PALETTE, STARTING_PALETTE.length + 1);
  }
  return new Palette(colors); // the id counter continues after the highest id (§9.1)
}

/**
 * A file color: `#RRGGBB`, case-insensitive, with or without `#`, surrounding whitespace ignored (Python's
 * `hex_to_rgb`). Stricter than the slicer parser: an alpha byte is not a file color.
 */
function parseFileColor(v: unknown): RGB | null {
  if (typeof v !== 'string') return null;
  const m = /^#*([0-9a-fA-F]{6})$/.exec(v.trim());
  if (m === null) return null;
  const hex = m[1];
  return Object.freeze([0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))) as unknown as RGB;
}

/**
 * `face_ref` / `wall_ref` (§9.1, D17). Missing or null → all defaults, silently. Not a rectangular cols×rows
 * array (wrong shape, ragged, not an array) → all defaults with a warning. Within a good array each cell that is
 * not an integer naming a sentinel valid for the slot or a palette id → the slot default, counted in one warning.
 */
function readRefs(
  raw: unknown,
  kind: 'face' | 'wall',
  cols: number,
  rows: number,
  palette: Palette,
  warnings: string[],
): Int32Array {
  const allowInherit = kind === 'wall';
  const fallback = allowInherit ? INHERIT_REF : DEFAULT_REF;
  const out = new Int32Array(cols * rows).fill(fallback);
  if (raw === undefined || raw === null) return out;
  const shape = shapeOf(raw);
  if (shape === null) {
    warnings.push(`${kind}_ref is ragged or mixes lists and values; using defaults`);
    return out;
  }
  if (shape.length !== 2 || shape[0] !== cols || shape[1] !== rows) {
    warnings.push(`${kind}_ref shape ${tupleText(shape)} != grid (${cols}, ${rows}); using defaults`);
    return out;
  }
  const grid = raw as unknown[][];
  let bad = 0;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const v = grid[c][r];
      const ref = validRef(v, palette, allowInherit, fallback);
      if (ref !== v) bad += 1;
      out[c * rows + r] = ref;
    }
  }
  if (bad > 0) warnings.push(`repaired ${bad} invalid ${kind} reference(s)`);
  return out;
}

/** `v` when it is a reference valid for the slot, else `fallback`. Non-integers are never truncated (D17). */
function validRef(v: unknown, palette: Palette, allowInherit: boolean, fallback: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v)) return fallback;
  if (v === DEFAULT_REF) return DEFAULT_REF;
  if (v === INHERIT_REF) return allowInherit ? INHERIT_REF : fallback;
  return v >= 1 && palette.contains(v) ? v : fallback;
}

/**
 * `groove_ref`: missing or null → `DEFAULT_REF`; an integer that is not a valid id → `DEFAULT_REF` silently (§9.1);
 * anything else (non-integer, text, …) → `DEFAULT_REF` with a warning (D17).
 */
function readGrooveRef(raw: unknown, palette: Palette, warnings: string[]): number {
  if (raw === undefined || raw === null) return DEFAULT_REF;
  if (typeof raw !== 'number' || !Number.isInteger(raw)) {
    warnings.push(`repaired invalid groove_ref ${describe(raw)} to the default color`);
    return DEFAULT_REF;
  }
  return validRef(raw, palette, false, DEFAULT_REF);
}

/**
 * `groove_color_enabled`: missing → true; not a boolean → true with a warning (D17).
 * `groove_color_depth_mm`: missing → 0.5; not a finite number → 0.5 with a warning (D17); negative → 0 with a
 * warning (§9.1).
 */
function readGrooveSettings(
  data: Record<string, unknown>,
  warnings: string[],
): { grooveColorEnabled: boolean; grooveColorDepthMm: number } {
  let grooveColorEnabled = true;
  const enabled = own(data, 'groove_color_enabled');
  if (typeof enabled === 'boolean') grooveColorEnabled = enabled;
  else if (enabled !== undefined) warnings.push(`groove_color_enabled ${describe(enabled)} is not true/false; using true`);

  let grooveColorDepthMm = DEFAULT_GROOVE_COLOR_DEPTH_MM;
  const depth = own(data, 'groove_color_depth_mm');
  if (typeof depth === 'number' && Number.isFinite(depth)) {
    if (depth < 0) {
      warnings.push(`clamped negative groove_color_depth_mm (${pyFloatRepr(depth)}) to 0`);
      grooveColorDepthMm = 0;
    } else {
      grooveColorDepthMm = depth === 0 ? 0 : depth;
    }
  } else if (depth !== undefined) {
    warnings.push(`groove_color_depth_mm ${describe(depth)} is not a number; using ${DEFAULT_GROOVE_COLOR_DEPTH_MM}`);
  }
  return { grooveColorEnabled, grooveColorDepthMm };
}

// --- v1 migration (§9.2) ----------------------------------------------------------------------------------------

/**
 * Turns v1 raw colors into a palette plus references (§9.2): position 0 is the v1 default fill (200,200,200) as
 * "Default" (so untouched hexes become `DEFAULT_REF`); hexes are visited in hex-id order, face before wall, each
 * new RGB appended as "Color N" (N = its 1-based position); the groove color comes last. An unparseable face →
 * default, wall → inherit, groove → (70,70,70); a missing groove → (70,70,70) too (D16). Unparseable colors are
 * counted (`unparseable`) for the D16 warning. Only values the arrays actually hold count: a missing `colors` /
 * `wall_colors` array, or one too short, just means default / inherit.
 */
function migrateV1Colors(
  data: Record<string, unknown>,
  cols: number,
  rows: number,
): { palette: Palette; faceRef: Int32Array; wallRef: Int32Array; grooveRef: number; unparseable: number } {
  const palette = new Palette([makeColor(1, V1_DEFAULT_COLOR, 'Default', 'builtin')], 2);
  const idByRgb = new Map<string, number>([[rgbToHex(V1_DEFAULT_COLOR), DEFAULT_REF]]);
  const ensure = (rgb: RGB): number => {
    const key = rgbToHex(rgb);
    const known = idByRgb.get(key);
    if (known !== undefined) return known;
    const color = palette.add(rgb, `Color ${palette.size + 1}`);
    idByRgb.set(key, color.id);
    return color.id;
  };

  const facesRaw = own(data, 'colors');
  const wallsRaw = own(data, 'wall_colors');
  const faceRef = new Int32Array(cols * rows).fill(DEFAULT_REF);
  const wallRef = new Int32Array(cols * rows).fill(INHERIT_REF);
  let bad = 0;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const face = cellAt(facesRaw, c, r);
      if (face.present) {
        const rgb = parseFileColor(face.value);
        if (rgb === null) bad += 1;
        else faceRef[c * rows + r] = ensure(rgb);
      }
      const wall = cellAt(wallsRaw, c, r);
      if (wall.present && wall.value !== null) {
        const rgb = parseFileColor(wall.value);
        if (rgb === null) bad += 1;
        else wallRef[c * rows + r] = ensure(rgb);
      }
    }
  }

  const grooveRaw = own(data, 'groove_color');
  let grooveRgb = V1_DEFAULT_GROOVE_COLOR;
  if (grooveRaw !== undefined && grooveRaw !== null) {
    const parsed = parseFileColor(grooveRaw);
    if (parsed === null) bad += 1;
    else grooveRgb = parsed;
  }
  const grooveRef = ensure(grooveRgb);

  return { palette, faceRef, wallRef, grooveRef, unparseable: bad };
}

/** `raw[c][r]` when `raw` is an array of arrays holding that cell; `present: false` otherwise. */
function cellAt(raw: unknown, c: number, r: number): { present: boolean; value: unknown } {
  if (!Array.isArray(raw) || c >= raw.length) return { present: false, value: undefined };
  const column: unknown = raw[c];
  if (!Array.isArray(column) || r >= column.length) return { present: false, value: undefined };
  return { present: true, value: column[r] };
}
