import { type Cell, type CellsArg, MAX_GRID_DIM, hexId, normalizeCellIds } from './cells';
import { ValidationError } from './errors';
import type { ChangeEvent, ChangeListener } from './events';
import { DEFAULT_PARAMETERS, type Parameters, validateParameters, withChange } from './params';
import {
  type ColorSource,
  DEFAULT_REF,
  INHERIT_REF,
  Palette,
  type PaletteColor,
  type RGB,
  type ReadonlyPalette,
} from './palette';

/** The name a project gets when none is given (§4.3). */
export const DEFAULT_PROJECT_NAME = 'Untitled';
/** How far the groove color spills down the outer wall in a new project, in mm (§4.3). */
export const DEFAULT_GROOVE_COLOR_DEPTH_MM = 0.5;

/**
 * A project's complete state as plain data: what {@link Project.fromState} installs and {@link Project.toState}
 * returns. Per-hex arrays have `cols × rows` entries in hex-id order (`col × rows + row`).
 */
export interface ProjectState {
  readonly name: string;
  readonly cols: number;
  readonly rows: number;
  readonly params: Parameters;
  readonly palette: ReadonlyPalette;
  readonly levels: ArrayLike<number>;
  readonly faceRef: ArrayLike<number>;
  readonly wallRef: ArrayLike<number>;
  readonly grooveRef: number;
  readonly grooveColorEnabled: boolean;
  readonly grooveColorDepthMm: number;
}

/** What {@link Project.toState} returns: a {@link ProjectState} whose arrays are typed copies and palette a mutable copy. */
export interface ProjectSnapshot extends ProjectState {
  readonly palette: Palette;
  readonly levels: Float64Array;
  readonly faceRef: Int32Array;
  readonly wallRef: Int32Array;
}

export interface CreateProjectOptions {
  readonly name?: string;
  readonly cols: number;
  readonly rows: number;
  readonly params?: Parameters;
  /** Defaults to the §4.4 starting palette. Copied, never shared. */
  readonly palette?: ReadonlyPalette;
}

/**
 * What {@link Project.removeColor} took away: everything {@link Project.restoreColor} needs to put it back exactly,
 * the entry with its id and position, and every reference that pointed at it (§6.1 RemoveColor).
 */
export interface RemovedColor {
  readonly color: PaletteColor;
  readonly position: number;
  /** Hexes whose face reference was the color, now `DEFAULT_REF`. */
  readonly faceHexIds: readonly number[];
  /** Hexes whose wall reference was the color, now `DEFAULT_REF`. */
  readonly wallHexIds: readonly number[];
  /** Whether the groove reference was the color, now `DEFAULT_REF`. */
  readonly grooveWasRef: boolean;
}

/** References to put back with a restored color: the reference fields of a {@link RemovedColor}. */
export type RestoredRefs = Pick<RemovedColor, 'faceHexIds' | 'wallHexIds' | 'grooveWasRef'>;

/** Throws unless `cols` and `rows` are integers in 1..{@link MAX_GRID_DIM} (§4.1). */
export function validateGrid(cols: number, rows: number): void {
  for (const [field, value] of [['cols', cols], ['rows', rows]] as const) {
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      throw new ValidationError(`${field} must be an integer, got ${String(value)}`);
    }
    if (value < 1 || value > MAX_GRID_DIM) throw new ValidationError(`${field} must be in 1..${MAX_GRID_DIM}, got ${value}`);
  }
}

/**
 * The single source of truth for a diorama (DESIGN.md §3.1, §4): the fixed grid, the parameters, the palette, and
 * dense per-hex arrays in hex-id order.
 *
 * - `levels` is a `Float64Array` holding safe integers >= 0. Float64 rather than Int32 because there is no level cap
 *   (PLAN.md D32); the mutators keep every value a safe integer, so the doubles are exact.
 * - `faceRef` / `wallRef` are `Int32Array`s of references (`DEFAULT_REF`, `INHERIT_REF` for walls, or a palette id).
 *
 * The arrays and the palette are handed out for reading only: change them through the mutators, each of which
 * validates before it touches anything (a throw leaves the project unchanged) and then emits exactly one
 * {@link ChangeEvent}. Editing a hex to the value it already has still emits; dropping no-op edits is the
 * command layer's job (PLAN.md D15). The project keeps no dirty flag: "modified" is the undo stack's position
 * (PLAN.md D13).
 */
export class Project {
  private _name: string;
  private readonly _cols: number;
  private readonly _rows: number;
  private _params: Parameters;
  private readonly _palette: Palette;
  private readonly _levels: Float64Array;
  private readonly _faceRef: Int32Array;
  private readonly _wallRef: Int32Array;
  private _grooveRef: number;
  private _grooveColorEnabled: boolean;
  private _grooveColorDepthMm: number;
  private readonly listeners = new Set<ChangeListener>();

  /** Takes ownership of already-validated, unshared state; use {@link create} or {@link fromState}. */
  private constructor(s: {
    name: string;
    cols: number;
    rows: number;
    params: Parameters;
    palette: Palette;
    levels: Float64Array;
    faceRef: Int32Array;
    wallRef: Int32Array;
    grooveRef: number;
    grooveColorEnabled: boolean;
    grooveColorDepthMm: number;
  }) {
    this._name = s.name;
    this._cols = s.cols;
    this._rows = s.rows;
    this._params = s.params;
    this._palette = s.palette;
    this._levels = s.levels;
    this._faceRef = s.faceRef;
    this._wallRef = s.wallRef;
    this._grooveRef = s.grooveRef;
    this._grooveColorEnabled = s.grooveColorEnabled;
    this._grooveColorDepthMm = s.grooveColorDepthMm;
  }

  /**
   * A new project (§4.3 defaults): all levels 0, faces `DEFAULT_REF`, walls `INHERIT_REF`, groove color on with a
   * 0.5 mm spill, and the groove pointing at the palette's second color (Dark Grey in the starting palette), or at
   * `DEFAULT_REF` when the palette has only one color.
   */
  static create(opts: CreateProjectOptions): Project {
    const { cols, rows } = opts;
    validateGrid(cols, rows);
    const name = opts.name ?? DEFAULT_PROJECT_NAME;
    if (typeof name !== 'string') throw new ValidationError(`name must be a string, got ${String(name)}`);
    const params = checkedParams(opts.params ?? DEFAULT_PARAMETERS);
    const palette = opts.palette ? opts.palette.clone() : Palette.starting();
    const n = cols * rows;
    return new Project({
      name,
      cols,
      rows,
      params,
      palette,
      levels: new Float64Array(n),
      faceRef: new Int32Array(n).fill(DEFAULT_REF),
      wallRef: new Int32Array(n).fill(INHERIT_REF),
      grooveRef: palette.size > 1 ? palette.colors[1].id : DEFAULT_REF,
      grooveColorEnabled: true,
      grooveColorDepthMm: DEFAULT_GROOVE_COLOR_DEPTH_MM,
    });
  }

  /**
   * Installs a complete state at once, emitting no event: the entry point for the file reader and the autosave
   * restore, which build a fresh project rather than edit one. The state is copied, so later changes to the
   * caller's arrays or palette do not reach the project.
   *
   * It does not repair anything: the reader applies the §9.1 / PLAN.md D17 repairs first, and anything still
   * breaking a model invariant here (grid size, parameters, a level that is not a safe integer >= 0, a reference
   * that is not a sentinel valid for its slot or an id in the palette, a negative or non-finite groove depth, a
   * non-boolean groove switch, a non-string name, arrays of the wrong length) throws {@link ValidationError}.
   */
  static fromState(state: ProjectState): Project {
    const { cols, rows } = state;
    validateGrid(cols, rows);
    if (typeof state.name !== 'string') throw new ValidationError(`name must be a string, got ${String(state.name)}`);
    const params = checkedParams(state.params);
    const palette = state.palette.clone();
    const n = cols * rows;
    const levels = copyArray('levels', state.levels, n, Float64Array, (v) => Number.isSafeInteger(v) && v >= 0, 'a safe integer >= 0');
    const faceRef = copyArray('faceRef', state.faceRef, n, Int32Array, (v) => v === DEFAULT_REF || (v >= 1 && palette.contains(v)), 'DEFAULT_REF or a palette id');
    const wallRef = copyArray('wallRef', state.wallRef, n, Int32Array, (v) => v === DEFAULT_REF || v === INHERIT_REF || (v >= 1 && palette.contains(v)), 'INHERIT_REF, DEFAULT_REF or a palette id');
    const grooveRef = state.grooveRef;
    if (!(grooveRef === DEFAULT_REF || (Number.isInteger(grooveRef) && grooveRef >= 1 && palette.contains(grooveRef)))) {
      throw new ValidationError(`grooveRef must be DEFAULT_REF or a palette id, got ${String(grooveRef)}`);
    }
    if (typeof state.grooveColorEnabled !== 'boolean') {
      throw new ValidationError(`grooveColorEnabled must be a boolean, got ${String(state.grooveColorEnabled)}`);
    }
    checkGrooveDepth(state.grooveColorDepthMm);
    return new Project({
      name: state.name,
      cols,
      rows,
      params,
      palette,
      levels,
      faceRef,
      wallRef,
      grooveRef,
      grooveColorEnabled: state.grooveColorEnabled,
      grooveColorDepthMm: state.grooveColorDepthMm,
    });
  }

  /** A copy of the whole state (for the file writer and autosave); `Project.fromState(p.toState())` is a twin of `p`. */
  toState(): ProjectSnapshot {
    return {
      name: this._name,
      cols: this._cols,
      rows: this._rows,
      params: this._params,
      palette: this._palette.clone(),
      levels: this._levels.slice(),
      faceRef: this._faceRef.slice(),
      wallRef: this._wallRef.slice(),
      grooveRef: this._grooveRef,
      grooveColorEnabled: this._grooveColorEnabled,
      grooveColorDepthMm: this._grooveColorDepthMm,
    };
  }

  // --- read-only state -------------------------------------------------

  get name(): string {
    return this._name;
  }
  /** Fixed for the life of the project: there is no resize (§4.1). */
  get cols(): number {
    return this._cols;
  }
  get rows(): number {
    return this._rows;
  }
  get hexCount(): number {
    return this._cols * this._rows;
  }
  get params(): Parameters {
    return this._params;
  }
  /** Queries only; edit through the color mutators so every change is announced. */
  get palette(): ReadonlyPalette {
    return this._palette;
  }
  /** Read-only view, hex-id order. */
  get levels(): Float64Array {
    return this._levels;
  }
  /** Read-only view, hex-id order. */
  get faceRef(): Int32Array {
    return this._faceRef;
  }
  /** Read-only view, hex-id order. */
  get wallRef(): Int32Array {
    return this._wallRef;
  }
  get grooveRef(): number {
    return this._grooveRef;
  }
  get grooveColorEnabled(): boolean {
    return this._grooveColorEnabled;
  }
  get grooveColorDepthMm(): number {
    return this._grooveColorDepthMm;
  }

  /** Hex id of a cell, checked against the grid. */
  hexIdAt(col: number, row: number): number {
    return normalizeCellIds([[col, row]], this._cols, this._rows).ids[0];
  }

  levelAt(col: number, row: number): number {
    return this._levels[this.hexIdAt(col, row)];
  }

  level(id: number): number {
    return this._levels[this.checkId(id)];
  }

  faceRefAt(col: number, row: number): number {
    return this._faceRef[this.hexIdAt(col, row)];
  }

  wallRefAt(col: number, row: number): number {
    return this._wallRef[this.hexIdAt(col, row)];
  }

  // --- color resolution (§4.4) ------------------------------------------

  /** The hex's face color: its reference, with `DEFAULT_REF` meaning palette position 0. */
  faceRgb(id: number): RGB {
    return this._palette.rgbOf(this._faceRef[this.checkId(id)]);
  }

  /** The hex's wall color: the face color while the wall is `INHERIT_REF`. */
  wallRgb(id: number): RGB {
    const ref = this._wallRef[this.checkId(id)];
    return ref === INHERIT_REF ? this.faceRgb(id) : this._palette.rgbOf(ref);
  }

  /** The hex's groove color: the global groove color, or the hex's face color while that is switched off. */
  grooveRgb(id: number): RGB {
    this.checkId(id);
    return this._grooveColorEnabled ? this._palette.rgbOf(this._grooveRef) : this.faceRgb(id);
  }

  /**
   * Palette ids some triangle is actually painted with: every face and wall reference resolved (`DEFAULT_REF` to
   * the id at position 0, `INHERIT_REF` to the face's id), plus the groove's while the groove color is on. The
   * 3MF exporter writes a volume per id in this set.
   */
  usedColorIds(): Set<number> {
    const used = new Set<number>();
    const pal = this._palette;
    for (let i = 0; i < this._faceRef.length; i++) {
      const face = pal.resolveId(this._faceRef[i]);
      used.add(face);
      const wall = this._wallRef[i];
      used.add(wall === INHERIT_REF ? face : pal.resolveId(wall));
    }
    if (this._grooveColorEnabled) used.add(pal.resolveId(this._grooveRef));
    return used;
  }

  /**
   * Palette ids stored as references, as written: face and wall references and the groove reference (even while
   * the groove color is off, as it comes back when switched on), without the `DEFAULT_REF` / `INHERIT_REF`
   * sentinels. The import merge keeps these colors (§11.3).
   */
  referencedIds(): Set<number> {
    const ids = new Set<number>();
    for (const ref of this._faceRef) if (ref >= 1) ids.add(ref);
    for (const ref of this._wallRef) if (ref >= 1) ids.add(ref);
    if (this._grooveRef >= 1) ids.add(this._grooveRef);
    return ids;
  }

  /** The highest level on the grid. */
  maxLevel(): number {
    let max = 0;
    for (const v of this._levels) if (v > max) max = v;
    return max;
  }

  /** Height of the tallest hex top above the base, in mm: `maxLevel · hex_height + plate_min_thickness` (§5.3). */
  maxHeightMm(): number {
    return this.maxLevel() * this._params.hex_height_mm + this._params.plate_min_thickness_mm;
  }

  // --- change notifications -------------------------------------------

  /** Calls `listener` after every change; returns a function that unsubscribes it. Subscribing twice is one. */
  subscribe(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.unsubscribe(listener);
  }

  unsubscribe(listener: ChangeListener): void {
    this.listeners.delete(listener);
  }

  /** Listeners run synchronously, over a copy so one may unsubscribe while being called. */
  private emit(event: ChangeEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }

  // --- mutators: levels ------------------------------------------------

  /** Sets the cells' level to `value`, clamped at 0. `value` must be a safe integer. Emits `LEVELS`. */
  setLevel(cells: CellsArg, value: number): void {
    if (!Number.isSafeInteger(value)) throw new ValidationError(`level must be a safe integer, got ${value}`);
    const { cells: norm, ids } = this.cells(cells);
    const v = Math.max(0, value);
    for (const id of ids) this._levels[id] = v;
    this.emit(Object.freeze({ kind: 'LEVELS', cells: norm }));
  }

  /**
   * Adds `delta` to the cells' levels, clamping at 0 (so +1 does not always undo −1, §6.1). Throws, changing
   * nothing, when a result would pass `Number.MAX_SAFE_INTEGER`. Emits `LEVELS`.
   */
  adjustLevel(cells: CellsArg, delta: number): void {
    if (!Number.isSafeInteger(delta)) throw new ValidationError(`level delta must be a safe integer, got ${delta}`);
    const { cells: norm, ids } = this.cells(cells);
    const next = ids.map((id) => Math.max(0, this._levels[id] + delta));
    const bad = next.findIndex((v) => !Number.isSafeInteger(v));
    if (bad >= 0) throw new ValidationError(`level of cell (${norm[bad][0]}, ${norm[bad][1]}) would exceed the largest safe integer`);
    ids.forEach((id, i) => (this._levels[id] = next[i]));
    this.emit(Object.freeze({ kind: 'LEVELS', cells: norm }));
  }

  // --- mutators: per-hex paint -----------------------------------------

  /** Paints the cells' faces with `DEFAULT_REF` or a palette id. Emits `COLORS` for those cells. */
  setFaceRef(cells: CellsArg, ref: number): void {
    this.checkRef(ref, false);
    const { cells: norm, ids } = this.cells(cells);
    for (const id of ids) this._faceRef[id] = ref;
    this.emit(Object.freeze({ kind: 'COLORS', cells: norm }));
  }

  /** Paints the cells' walls with `INHERIT_REF` (clear), `DEFAULT_REF` or a palette id. Emits `COLORS` for those cells. */
  setWallRef(cells: CellsArg, ref: number): void {
    this.checkRef(ref, true);
    const { cells: norm, ids } = this.cells(cells);
    for (const id of ids) this._wallRef[id] = ref;
    this.emit(Object.freeze({ kind: 'COLORS', cells: norm }));
  }

  // --- mutators: palette (each emits a global COLORS) -------------------

  /** Appends a color with a fresh id (§4.4 add); returns the new entry. */
  addColor(rgb: readonly number[], name: string, source: ColorSource = 'builtin', importIndex?: number): PaletteColor {
    const color = this._palette.add(rgb, name, source, importIndex);
    this.emitAllColors();
    return color;
  }

  /**
   * Removes a color (§4.4 remove). Refused for the last color and for an unknown id. Every face, wall and groove
   * reference to it becomes `DEFAULT_REF`; the returned record lists them so {@link restoreColor} can undo exactly.
   */
  removeColor(id: number): RemovedColor {
    if (this._palette.size <= 1) throw new ValidationError('cannot remove the last palette color');
    this._palette.byId(id); // throws for an unknown id, before anything changes
    const faceHexIds = rewrite(this._faceRef, id, DEFAULT_REF);
    const wallHexIds = rewrite(this._wallRef, id, DEFAULT_REF);
    const grooveWasRef = this._grooveRef === id;
    if (grooveWasRef) this._grooveRef = DEFAULT_REF;
    const { color, position } = this._palette.remove(id);
    this.emitAllColors();
    return Object.freeze({ color, position, faceHexIds: Object.freeze(faceHexIds), wallHexIds: Object.freeze(wallHexIds), grooveWasRef });
  }

  /**
   * Re-inserts a removed color with its original id at `position` (clamped), and, when `refs` is given, points
   * those references back at it, all in one event: the undo of {@link removeColor} and the redo of
   * {@link addColor}. Throws, changing nothing, when the id is already in the palette or a hex id is out of range.
   */
  restoreColor(color: PaletteColor, position: number, refs?: RestoredRefs): void {
    if (this._palette.contains(color.id)) throw new ValidationError(`palette already holds id ${color.id}`);
    if (refs) for (const id of [...refs.faceHexIds, ...refs.wallHexIds]) this.checkId(id);
    this._palette.insert(color, position);
    if (refs) {
      for (const id of refs.faceHexIds) this._faceRef[id] = color.id;
      for (const id of refs.wallHexIds) this._wallRef[id] = color.id;
      if (refs.grooveWasRef) this._grooveRef = color.id;
    }
    this.emitAllColors();
  }

  /** Recolors an entry in place; every hex referencing it repaints. */
  setColorRgb(id: number, rgb: readonly number[]): void {
    this._palette.setRgb(id, rgb);
    this.emitAllColors();
  }

  renameColor(id: number, name: string): void {
    this._palette.rename(id, name);
    this.emitAllColors();
  }

  /** Reorders an entry (position clamped); moving to or from position 0 changes the default color. */
  moveColor(id: number, position: number): void {
    this._palette.move(id, position);
    this.emitAllColors();
  }

  /**
   * Pins a color to a 3MF extruder slot, making it imported, or with undefined unpins it, making it builtin
   * (PLAN.md D14, D24).
   */
  setColorImport(id: number, importIndex: number | undefined): void {
    this._palette.setImport(id, importIndex);
    this.emitAllColors();
  }

  // --- mutators: groove ------------------------------------------------

  /** Sets the global groove color to `DEFAULT_REF` or a palette id. */
  setGrooveRef(ref: number): void {
    this.checkRef(ref, false);
    this._grooveRef = ref;
    this.emitAllColors();
  }

  /** Switches the groove color on, or off so each hex's groove takes its face color (PLAN.md D4). */
  setGrooveColorEnabled(enabled: boolean): void {
    if (typeof enabled !== 'boolean') throw new ValidationError(`grooveColorEnabled must be a boolean, got ${String(enabled)}`);
    this._grooveColorEnabled = enabled;
    this.emitAllColors();
  }

  /**
   * Sets how far the groove color spills down the outer wall, mm >= 0, no upper limit (§5.5, PLAN.md D4). Emits a
   * global `COLORS`, on which the display moves every hex's wall split ring (§5.7).
   */
  setGrooveColorDepth(depthMm: number): void {
    checkGrooveDepth(depthMm);
    this._grooveColorDepthMm = depthMm;
    this.emitAllColors();
  }

  // --- mutators: parameters and metadata ---------------------------------

  /** Replaces one parameter, validating the whole set first; an invalid value throws and changes nothing. */
  setParameter(name: string, value: number): void {
    const next = withChange(this._params, name, value);
    this._params = next;
    this.emit(Object.freeze({ kind: 'PARAMETERS', name: name as keyof Parameters }));
  }

  /** Renames the project (PLAN.md D5). Emits `METADATA`. */
  setName(name: string): void {
    if (typeof name !== 'string') throw new ValidationError(`name must be a string, got ${String(name)}`);
    this._name = name;
    this.emit(Object.freeze({ kind: 'METADATA' }));
  }

  // --- helpers ---------------------------------------------------------

  private cells(cells: CellsArg): { cells: Cell[]; ids: number[] } {
    const r = normalizeCellIds(cells, this._cols, this._rows);
    Object.freeze(r.cells);
    return r;
  }

  private checkId(id: number): number {
    if (!Number.isInteger(id) || id < 0 || id >= this._levels.length) {
      throw new ValidationError(`hex id ${id} out of range 0..${this._levels.length - 1}`);
    }
    return id;
  }

  /** Every stored reference is `DEFAULT_REF`, `INHERIT_REF` (walls only), or an id in the palette (§4.4). */
  private checkRef(ref: number, allowInherit: boolean): void {
    if (ref === DEFAULT_REF) return;
    if (ref === INHERIT_REF) {
      if (allowInherit) return;
      throw new ValidationError('INHERIT_REF is only valid for walls');
    }
    if (!Number.isInteger(ref) || ref < 1 || !this._palette.contains(ref)) {
      throw new ValidationError(`no palette color with id ${ref}`);
    }
  }

  private emitAllColors(): void {
    this.emit(Object.freeze({ kind: 'COLORS', cells: EMPTY_CELLS }));
  }
}

const EMPTY_CELLS: readonly Cell[] = Object.freeze([]);

function checkedParams(p: Parameters): Parameters {
  const problem = validateParameters(p);
  if (problem !== null) throw new ValidationError(problem);
  return Object.isFrozen(p) ? p : Object.freeze({ ...p });
}

function checkGrooveDepth(depthMm: number): void {
  if (typeof depthMm !== 'number' || !Number.isFinite(depthMm) || depthMm < 0) {
    throw new ValidationError(`groove_color_depth_mm must be a finite number >= 0, got ${String(depthMm)}`);
  }
}

/** Sets every entry equal to `from` to `to`; returns the indices it changed. */
function rewrite(arr: Int32Array, from: number, to: number): number[] {
  const changed: number[] = [];
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] === from) {
      arr[i] = to;
      changed.push(i);
    }
  }
  return changed;
}

function copyArray<T extends Float64Array | Int32Array>(
  field: string,
  src: ArrayLike<number>,
  n: number,
  Ctor: { new (n: number): T },
  ok: (v: number) => boolean,
  want: string,
): T {
  if (src === null || typeof src !== 'object' || src.length !== n) {
    throw new ValidationError(`${field} must have ${n} entries, got ${src?.length}`);
  }
  const out = new Ctor(n);
  for (let i = 0; i < n; i++) {
    const v = src[i];
    if (typeof v !== 'number' || !ok(v)) throw new ValidationError(`${field}[${i}] must be ${want}, got ${String(v)}`);
    out[i] = v;
  }
  return out;
}
