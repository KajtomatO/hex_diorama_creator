import { ValidationError } from './errors';

/**
 * Hex and groove color references are integers (DESIGN.md §4.4):
 * - `DEFAULT_REF` (0): whatever color is at palette position 0, so unpainted hexes follow a reorder and hexes
 *   orphaned by a removal have somewhere to go;
 * - `INHERIT_REF` (-1, walls only): the same hex's resolved face color;
 * - `>= 1`: the palette entry with that id.
 */
export const DEFAULT_REF = 0;
export const INHERIT_REF = -1;

/** Largest palette id: references live in `Int32Array`s, so an id must fit in one. */
export const MAX_COLOR_ID = 0x7fffffff;

/** 0–255 per channel. */
export type RGB = readonly [r: number, g: number, b: number];

export type ColorSource = 'builtin' | 'imported';

/**
 * One palette entry. Entries are frozen: an edit replaces the entry, so an undo command can keep the object it
 * removed and put exactly that back.
 */
export interface PaletteColor {
  /** Stable, monotonic, never reused; separate from the position. */
  readonly id: number;
  readonly rgb: RGB;
  readonly name: string;
  readonly source: ColorSource;
  /**
   * Imported colors only, always present on them: the extruder slot in the 3MF the color came from. Pins the
   * extruder in a template export (§11.2), orders imported colors in a standalone one.
   */
  readonly importIndex?: number;
}

/** The §4.4 starting palette, ids 1–10, all builtin. Position 0 is the default, position 1 the default groove. */
export const STARTING_PALETTE: readonly PaletteColor[] = Object.freeze(
  (
    [
      [[63, 163, 77], 'Green'],
      [[70, 70, 70], 'Dark Grey'],
      [[200, 200, 200], 'Light Grey'],
      [[110, 160, 90], 'Light Green'],
      [[150, 120, 80], 'Earth Brown'],
      [[90, 70, 50], 'Dark Brown'],
      [[70, 110, 160], 'Water Blue'],
      [[200, 180, 110], 'Sand'],
      [[180, 70, 60], 'Objective Red'],
      [[210, 210, 210], 'Near White'],
    ] as const
  ).map(([rgb, name], i) => makeColor(i + 1, rgb, name, 'builtin')),
);

/**
 * A frozen, checked palette entry. Channels are clamped to 0–255 and truncated to integers, as the Python palette
 * does; a non-finite channel throws. `importIndex` is required on imported colors and refused on builtin ones, so
 * "imported" always means "has a slot" (PLAN.md D17 loads an imported entry without one as builtin).
 */
export function makeColor(
  id: number,
  rgb: readonly number[],
  name: string,
  source: ColorSource = 'builtin',
  importIndex?: number,
): PaletteColor {
  if (!Number.isInteger(id) || id < 1 || id > MAX_COLOR_ID) {
    throw new ValidationError(`palette id must be an integer in 1..${MAX_COLOR_ID}, got ${id}`);
  }
  if (typeof name !== 'string') throw new ValidationError(`palette color name must be a string, got ${String(name)}`);
  if (source !== 'builtin' && source !== 'imported') {
    throw new ValidationError(`palette color source must be "builtin" or "imported", got ${String(source)}`);
  }
  const color: { -readonly [K in keyof PaletteColor]: PaletteColor[K] } = { id, rgb: normRgb(rgb), name, source };
  if (source === 'imported') {
    if (!Number.isSafeInteger(importIndex) || (importIndex as number) < 0) {
      throw new ValidationError(`an imported color needs an import index >= 0, got ${String(importIndex)}`);
    }
    color.importIndex = importIndex;
  } else if (importIndex !== undefined) {
    throw new ValidationError('a builtin color has no import index');
  }
  return Object.freeze(color);
}

/** Three channels clamped to 0–255 and truncated, as a frozen tuple. */
export function normRgb(rgb: readonly number[]): RGB {
  if (!Array.isArray(rgb) || rgb.length !== 3) throw new ValidationError(`rgb must have 3 channels, got ${String(rgb)}`);
  const out = rgb.map((c: unknown) => {
    if (typeof c !== 'number' || !Number.isFinite(c)) throw new ValidationError(`rgb channel must be a finite number, got ${String(c)}`);
    return Math.max(0, Math.min(255, Math.trunc(c)));
  });
  return Object.freeze(out) as unknown as RGB;
}

export function sameRgb(a: RGB, b: RGB): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

/** `#RRGGBB`, upper case, the file format's spelling (§9). */
export function rgbToHex(rgb: RGB): string {
  return '#' + rgb.map((c) => Math.max(0, Math.min(255, Math.trunc(c))).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/**
 * Parses `#RRGGBB` as files and slicers write it: case-insensitive, `#` optional, surrounding whitespace ignored.
 * `#RRGGBBAA` (PrusaSlicer's extruder colors) loses its alpha. Anything else is null.
 */
export function parseHexColor(text: unknown): RGB | null {
  if (typeof text !== 'string') return null;
  const m = /^#?([0-9a-fA-F]{6})(?:[0-9a-fA-F]{2})?$/.exec(text.trim());
  if (m === null) return null;
  const hex = m[1];
  return Object.freeze([0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))) as unknown as RGB;
}

/** The palette's queries: what the project hands out, so nothing outside it edits the palette behind its back. */
export interface ReadonlyPalette {
  /** Entries in position order. A new frozen array after every change, so a held array never changes under you. */
  readonly colors: readonly PaletteColor[];
  readonly size: number;
  /** The id the next {@link Palette.add} will use. */
  readonly nextId: number;
  contains(id: number): boolean;
  /** The entry with `id`, or undefined. */
  find(id: number): PaletteColor | undefined;
  /** The entry with `id`; throws when there is none. */
  byId(id: number): PaletteColor;
  /** Position of `id`; throws when there is none. */
  indexOf(id: number): number;
  /** Position 0, the default color. */
  defaultColor(): PaletteColor;
  /** `DEFAULT_REF` → position 0, an id → that entry. `INHERIT_REF` and unknown ids throw. */
  rgbOf(ref: number): RGB;
  /** `DEFAULT_REF` → the id at position 0, an id → itself (checked). */
  resolveId(ref: number): number;
  hasRgb(rgb: readonly number[]): boolean;
  /** The first entry, in position order, with this rgb. */
  findByRgb(rgb: readonly number[]): PaletteColor | undefined;
  /** An independent copy with the same entries, order and id counter. */
  clone(): Palette;
}

/**
 * An ordered, never-empty list of colors (DESIGN.md §4.4). Ids increase monotonically and are never reused: the
 * counter only moves up, also when an entry with a higher id is re-inserted by undo.
 */
export class Palette implements ReadonlyPalette {
  private _colors: readonly PaletteColor[] = [];
  private _byId = new Map<number, PaletteColor>();
  private _nextId: number;

  /**
   * `colors` must be non-empty with unique ids >= 1. The counter becomes `max(nextId, max id + 1)`, so a loaded
   * palette continues after its highest id (§9.1).
   */
  constructor(colors: readonly PaletteColor[], nextId = 1) {
    if (colors.length === 0) throw new ValidationError('a palette must have at least one color');
    const checked = colors.map((c) => makeColor(c.id, c.rgb, c.name, c.source, c.importIndex));
    const ids = new Set<number>();
    for (const c of checked) {
      if (ids.has(c.id)) throw new ValidationError(`duplicate palette id ${c.id}`);
      ids.add(c.id);
    }
    if (!Number.isSafeInteger(nextId)) throw new ValidationError(`palette next id must be an integer, got ${nextId}`);
    this._nextId = Math.max(nextId, ...checked.map((c) => c.id + 1));
    this.install(checked);
  }

  /** A fresh copy of the §4.4 starting palette (next id 11). */
  static starting(): Palette {
    return new Palette(STARTING_PALETTE, STARTING_PALETTE.length + 1);
  }

  // --- queries ---------------------------------------------------------

  get colors(): readonly PaletteColor[] {
    return this._colors;
  }

  get size(): number {
    return this._colors.length;
  }

  get nextId(): number {
    return this._nextId;
  }

  contains(id: number): boolean {
    return this._byId.has(id);
  }

  find(id: number): PaletteColor | undefined {
    return this._byId.get(id);
  }

  byId(id: number): PaletteColor {
    const c = this._byId.get(id);
    if (c === undefined) throw new ValidationError(`no palette color with id ${id}`);
    return c;
  }

  indexOf(id: number): number {
    const i = this._colors.findIndex((c) => c.id === id);
    if (i < 0) throw new ValidationError(`no palette color with id ${id}`);
    return i;
  }

  defaultColor(): PaletteColor {
    return this._colors[0];
  }

  rgbOf(ref: number): RGB {
    if (ref === DEFAULT_REF) return this._colors[0].rgb;
    if (ref === INHERIT_REF) throw new ValidationError('INHERIT_REF must be resolved to the face color first');
    return this.byId(ref).rgb;
  }

  resolveId(ref: number): number {
    if (ref === DEFAULT_REF) return this._colors[0].id;
    return this.byId(ref).id;
  }

  hasRgb(rgb: readonly number[]): boolean {
    return this.findByRgb(rgb) !== undefined;
  }

  findByRgb(rgb: readonly number[]): PaletteColor | undefined {
    const want = normRgb(rgb);
    return this._colors.find((c) => sameRgb(c.rgb, want));
  }

  clone(): Palette {
    return new Palette(this._colors, this._nextId);
  }

  // --- mutations -------------------------------------------------------

  /** Appends a color with a fresh id and returns the new entry. */
  add(rgb: readonly number[], name: string, source: ColorSource = 'builtin', importIndex?: number): PaletteColor {
    const color = makeColor(this._nextId, rgb, name, source, importIndex);
    this._nextId += 1;
    this.install([...this._colors, color]);
    return color;
  }

  /**
   * Puts an entry back with its own id (undo of a removal, redo of an add). `position` is clamped to the list.
   * The id must not be in the palette already; the counter moves past it if needed.
   */
  insert(color: PaletteColor, position: number): void {
    const checked = makeColor(color.id, color.rgb, color.name, color.source, color.importIndex);
    if (this._byId.has(checked.id)) throw new ValidationError(`palette already holds id ${checked.id}`);
    const pos = clampPosition(position, this._colors.length);
    const next = [...this._colors];
    next.splice(pos, 0, checked);
    this._nextId = Math.max(this._nextId, checked.id + 1);
    this.install(next);
  }

  /** Removes `id`, returning the entry and the position it had. The last color is never removed. */
  remove(id: number): { color: PaletteColor; position: number } {
    const position = this.indexOf(id);
    if (this._colors.length <= 1) throw new ValidationError('cannot remove the last palette color');
    const color = this._colors[position];
    this.install(this._colors.filter((c) => c.id !== id));
    return { color, position };
  }

  setRgb(id: number, rgb: readonly number[]): void {
    const c = this.byId(id);
    this.replace(makeColor(c.id, rgb, c.name, c.source, c.importIndex));
  }

  rename(id: number, name: string): void {
    const c = this.byId(id);
    this.replace(makeColor(c.id, c.rgb, name, c.source, c.importIndex));
  }

  /**
   * Pins `id` to a 3MF extruder slot (it becomes imported) or, with undefined, drops the pin (it becomes builtin).
   * Import merges re-pin or unpin surviving colors this way (PLAN.md D14, D24).
   */
  setImport(id: number, importIndex: number | undefined): void {
    const c = this.byId(id);
    this.replace(makeColor(c.id, c.rgb, c.name, importIndex === undefined ? 'builtin' : 'imported', importIndex));
  }

  /** Moves `id` to `position` (clamped to the list); position 0 makes it the default. */
  move(id: number, position: number): void {
    const from = this.indexOf(id);
    const next = [...this._colors];
    const [color] = next.splice(from, 1);
    next.splice(clampPosition(position, next.length), 0, color);
    this.install(next);
  }

  // --- internals -------------------------------------------------------

  private replace(color: PaletteColor): void {
    this.install(this._colors.map((c) => (c.id === color.id ? color : c)));
  }

  private install(colors: readonly PaletteColor[]): void {
    this._colors = Object.freeze([...colors]);
    this._byId = new Map(colors.map((c) => [c.id, c]));
  }
}

function clampPosition(position: number, length: number): number {
  if (!Number.isInteger(position)) throw new ValidationError(`palette position must be an integer, got ${position}`);
  return Math.max(0, Math.min(position, length));
}
