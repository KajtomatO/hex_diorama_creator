import {
  type CellsArg,
  type ColorSource,
  DEFAULT_REF,
  INHERIT_REF,
  type PaletteColor,
  type ParamName,
  type Project,
  type RGB,
  type RemovedColor,
  ValidationError,
  cellOf,
  isParamName,
  makeColor,
  normRgb,
  normalizeCellIds,
  sameRgb,
  withChange,
} from '../model';
import type { Command } from './history';

/**
 * The undoable commands of DESIGN.md §6.1, plus the groove switch and spill depth (PLAN.md D4), the project
 * rename (D5) and the import pin (D14, D24).
 *
 * Every command is built right before it is pushed: the constructor validates its input (a refused value throws
 * {@link ValidationError} and never reaches the stack) and captures the prior state, against which `isNoop`
 * answers (D15). Commands change the project only through its mutators, so each step announces itself with the
 * model's normal events.
 */

// --- level commands ------------------------------------------------------

/** Shared by the level commands: the cells (deduplicated), their hex ids, and their levels before. */
abstract class LevelCommand implements Command {
  abstract readonly label: string;
  protected readonly ids: readonly number[];
  protected readonly prior: readonly number[];

  constructor(
    protected readonly project: Project,
    cells: CellsArg,
  ) {
    this.ids = normalizeCellIds(cells, project.cols, project.rows).ids;
    this.prior = this.ids.map((id) => project.level(id));
  }

  /** Level each hex gets from `redo`. */
  protected abstract target(prior: number): number;

  get hexCount(): number {
    return this.ids.length;
  }

  isNoop(): boolean {
    return this.ids.every((id, i) => this.target(this.prior[i]) === this.prior[i]);
  }

  abstract redo(): void;

  /** Puts back the exact prior levels, one mutation per distinct value. */
  undo(): void {
    for (const [value, ids] of groupBy(this.ids, this.prior)) this.project.setLevel(cellsOf(this.project, ids), value);
  }
}

/** Adds `delta` to each cell's level, clamped at 0. */
export class AdjustLevels extends LevelCommand {
  readonly label: string;

  constructor(
    project: Project,
    cells: CellsArg,
    readonly delta: number,
  ) {
    super(project, cells);
    if (!Number.isSafeInteger(delta)) throw new ValidationError(`level delta must be a safe integer, got ${delta}`);
    // Refuse here what the model would refuse on redo, so the command never reaches the stack.
    if (this.prior.some((v) => !Number.isSafeInteger(this.target(v)))) {
      throw new ValidationError('a level would exceed the largest safe integer');
    }
    this.label = `${delta >= 0 ? 'Raise' : 'Lower'} ${hexes(this.ids.length)}`;
  }

  protected target(prior: number): number {
    return Math.max(0, prior + this.delta);
  }

  redo(): void {
    if (this.ids.length > 0) this.project.adjustLevel(cellsOf(this.project, this.ids), this.delta);
  }
}

/** Sets each cell's level to one value (clamped at 0). */
export class SetLevels extends LevelCommand {
  readonly label: string;
  readonly value: number;

  constructor(project: Project, cells: CellsArg, value: number) {
    super(project, cells);
    if (!Number.isSafeInteger(value)) throw new ValidationError(`level must be a safe integer, got ${value}`);
    this.value = Math.max(0, value);
    this.label = `Set ${hexes(this.ids.length)} to level ${this.value}`;
  }

  protected target(): number {
    return this.value;
  }

  redo(): void {
    if (this.ids.length > 0) this.project.setLevel(cellsOf(this.project, this.ids), this.value);
  }
}

// --- paint commands ------------------------------------------------------

/** Shared by the paint commands: the cells, the new reference, and each cell's reference before. */
abstract class PaintRefCommand implements Command {
  abstract readonly label: string;
  protected readonly ids: readonly number[];
  protected readonly prior: readonly number[];

  constructor(
    protected readonly project: Project,
    cells: CellsArg,
    readonly ref: number,
  ) {
    checkRef(project, ref, this.allowsInherit());
    this.ids = normalizeCellIds(cells, project.cols, project.rows).ids;
    const refs = this.refs();
    this.prior = this.ids.map((id) => refs[id]);
  }

  protected abstract allowsInherit(): boolean;
  protected abstract refs(): Int32Array;
  protected abstract set(ids: readonly number[], ref: number): void;

  get hexCount(): number {
    return this.ids.length;
  }

  isNoop(): boolean {
    return this.prior.every((r) => r === this.ref);
  }

  redo(): void {
    if (this.ids.length > 0) this.set(this.ids, this.ref);
  }

  /** Puts back each cell's exact prior reference, one mutation per distinct value. */
  undo(): void {
    for (const [ref, ids] of groupBy(this.ids, this.prior)) this.set(ids, ref);
  }
}

/** Paints the cells' faces with `DEFAULT_REF` or a palette id. */
export class PaintFaceRef extends PaintRefCommand {
  readonly label: string;

  constructor(project: Project, cells: CellsArg, ref: number) {
    super(project, cells, ref);
    this.label = `Paint ${hexes(this.ids.length)}`;
  }

  protected allowsInherit(): boolean {
    return false;
  }

  protected refs(): Int32Array {
    return this.project.faceRef;
  }

  protected set(ids: readonly number[], ref: number): void {
    this.project.setFaceRef(cellsOf(this.project, ids), ref);
  }
}

/** Paints the cells' walls with a palette id or `DEFAULT_REF`; `INHERIT_REF` clears them to the face color. */
export class PaintWallRef extends PaintRefCommand {
  readonly label: string;

  constructor(project: Project, cells: CellsArg, ref: number) {
    super(project, cells, ref);
    this.label = `${ref === INHERIT_REF ? 'Clear walls on' : 'Paint walls on'} ${hexes(this.ids.length)}`;
  }

  protected allowsInherit(): boolean {
    return true;
  }

  protected refs(): Int32Array {
    return this.project.wallRef;
  }

  protected set(ids: readonly number[], ref: number): void {
    this.project.setWallRef(cellsOf(this.project, ids), ref);
  }
}

// --- palette commands ----------------------------------------------------

/** Appends a palette color. Undo removes it; redo puts it back with the same id at the same position. */
export class AddColor implements Command {
  readonly label: string;
  private readonly rgb: RGB;
  private added: PaletteColor | null = null;
  private position = 0;

  constructor(
    private readonly project: Project,
    rgb: readonly number[],
    readonly name: string,
    readonly source: ColorSource = 'builtin',
    readonly importIndex?: number,
  ) {
    // Checks the entry the palette would build (rgb, name, source/slot pairing, id range) before anything runs.
    const probe = makeColor(project.palette.nextId, rgb, name, source, importIndex);
    this.rgb = probe.rgb;
    this.label = `Add color ${name}`;
  }

  /** The new color's id, once the command has run. */
  get colorId(): number | null {
    return this.added?.id ?? null;
  }

  isNoop(): boolean {
    return false;
  }

  redo(): void {
    if (this.added === null) this.added = this.project.addColor(this.rgb, this.name, this.source, this.importIndex);
    else this.project.restoreColor(this.added, this.position);
  }

  undo(): void {
    if (this.added === null) return;
    this.position = this.project.palette.indexOf(this.added.id);
    this.project.removeColor(this.added.id);
  }
}

/** Removes a palette color; its hexes and the groove fall back to `DEFAULT_REF`. Undo restores entry and refs. */
export class RemoveColor implements Command {
  readonly label: string;
  private removed: RemovedColor | null = null;

  constructor(
    private readonly project: Project,
    readonly colorId: number,
  ) {
    const color = project.palette.byId(colorId);
    if (project.palette.size <= 1) throw new ValidationError('cannot remove the last palette color');
    this.label = `Remove color ${color.name}`;
  }

  isNoop(): boolean {
    return false;
  }

  redo(): void {
    this.removed = this.project.removeColor(this.colorId);
  }

  undo(): void {
    const r = this.removed;
    if (r === null) return;
    this.project.restoreColor(r.color, r.position, r);
  }
}

/** Recolors a palette entry. Consecutive recolors of the same entry merge into one step. */
export class SetColorRgb implements Command {
  readonly label = 'Recolor';
  private readonly old: RGB;
  private next: RGB;

  constructor(
    private readonly project: Project,
    readonly colorId: number,
    rgb: readonly number[],
  ) {
    this.old = project.palette.byId(colorId).rgb;
    this.next = normRgb(rgb);
  }

  get rgb(): RGB {
    return this.next;
  }

  isNoop(): boolean {
    return sameRgb(this.old, this.next);
  }

  redo(): void {
    this.project.setColorRgb(this.colorId, this.next);
  }

  undo(): void {
    this.project.setColorRgb(this.colorId, this.old);
  }

  mergeWith(other: Command): boolean {
    if (!(other instanceof SetColorRgb) || other.project !== this.project || other.colorId !== this.colorId) return false;
    this.next = other.next;
    return true;
  }
}

export class RenameColor implements Command {
  readonly label = 'Rename color';
  private readonly old: string;

  constructor(
    private readonly project: Project,
    readonly colorId: number,
    readonly name: string,
  ) {
    if (typeof name !== 'string') throw new ValidationError(`palette color name must be a string, got ${String(name)}`);
    this.old = project.palette.byId(colorId).name;
  }

  isNoop(): boolean {
    return this.old === this.name;
  }

  redo(): void {
    this.project.renameColor(this.colorId, this.name);
  }

  undo(): void {
    this.project.renameColor(this.colorId, this.old);
  }
}

/** Moves a palette entry to another position (clamped to the list); undo moves it back. */
export class MoveColor implements Command {
  readonly label = 'Reorder color';
  private readonly old: number;
  readonly position: number;

  constructor(
    private readonly project: Project,
    readonly colorId: number,
    position: number,
  ) {
    this.old = project.palette.indexOf(colorId);
    if (!Number.isInteger(position)) throw new ValidationError(`palette position must be an integer, got ${position}`);
    this.position = Math.max(0, Math.min(position, project.palette.size - 1));
  }

  isNoop(): boolean {
    return this.old === this.position;
  }

  redo(): void {
    this.project.moveColor(this.colorId, this.position);
  }

  undo(): void {
    this.project.moveColor(this.colorId, this.old);
  }
}

/**
 * Pins a color to a 3MF extruder slot (it becomes imported) or, with undefined, unpins it (it becomes builtin).
 * Built by the import merge (PLAN.md D14, D24).
 */
export class SetColorImport implements Command {
  readonly label: string;
  private readonly old: number | undefined;

  constructor(
    private readonly project: Project,
    readonly colorId: number,
    readonly importIndex: number | undefined,
  ) {
    const color = project.palette.byId(colorId);
    if (importIndex !== undefined && (!Number.isSafeInteger(importIndex) || importIndex < 0)) {
      throw new ValidationError(`an import index must be an integer >= 0, got ${String(importIndex)}`);
    }
    this.old = color.importIndex;
    this.label = importIndex === undefined ? 'Unpin color' : `Pin color to extruder ${importIndex + 1}`;
  }

  isNoop(): boolean {
    return this.old === this.importIndex;
  }

  redo(): void {
    this.project.setColorImport(this.colorId, this.importIndex);
  }

  undo(): void {
    this.project.setColorImport(this.colorId, this.old);
  }
}

// --- groove commands -----------------------------------------------------

/** Sets the global groove color (`DEFAULT_REF` or a palette id). */
export class SetGrooveRef implements Command {
  readonly label = 'Set groove color';
  private readonly old: number;

  constructor(
    private readonly project: Project,
    readonly ref: number,
  ) {
    checkRef(project, ref, false);
    this.old = project.grooveRef;
  }

  isNoop(): boolean {
    return this.old === this.ref;
  }

  redo(): void {
    this.project.setGrooveRef(this.ref);
  }

  undo(): void {
    this.project.setGrooveRef(this.old);
  }
}

/** Switches the global groove color on or off (PLAN.md D4). */
export class SetGrooveColorEnabled implements Command {
  readonly label: string;
  private readonly old: boolean;

  constructor(
    private readonly project: Project,
    readonly enabled: boolean,
  ) {
    if (typeof enabled !== 'boolean') throw new ValidationError(`grooveColorEnabled must be a boolean, got ${String(enabled)}`);
    this.old = project.grooveColorEnabled;
    this.label = enabled ? 'Turn groove color on' : 'Turn groove color off';
  }

  isNoop(): boolean {
    return this.old === this.enabled;
  }

  redo(): void {
    this.project.setGrooveColorEnabled(this.enabled);
  }

  undo(): void {
    this.project.setGrooveColorEnabled(this.old);
  }
}

/** Sets how far the groove color spills down the wall (PLAN.md D4). Consecutive changes merge into one step. */
export class SetGrooveColorDepth implements Command {
  readonly label = 'Change groove color depth';
  private readonly old: number;
  private next: number;

  constructor(
    private readonly project: Project,
    depthMm: number,
  ) {
    if (typeof depthMm !== 'number' || !Number.isFinite(depthMm) || depthMm < 0) {
      throw new ValidationError(`groove_color_depth_mm must be a finite number >= 0, got ${String(depthMm)}`);
    }
    this.old = project.grooveColorDepthMm;
    this.next = depthMm;
  }

  get depthMm(): number {
    return this.next;
  }

  isNoop(): boolean {
    return this.old === this.next;
  }

  redo(): void {
    this.project.setGrooveColorDepth(this.next);
  }

  undo(): void {
    this.project.setGrooveColorDepth(this.old);
  }

  mergeWith(other: Command): boolean {
    if (!(other instanceof SetGrooveColorDepth) || other.project !== this.project) return false;
    this.next = other.next;
    return true;
  }
}

// --- parameters and metadata ---------------------------------------------

/**
 * Changes one physical parameter. Validated when built, so an invalid value never reaches the stack.
 * Consecutive changes of the same parameter merge into one step (spinning a number box is one undo).
 */
export class ChangeParameter implements Command {
  readonly label: string;
  readonly name: ParamName;
  private readonly old: number;
  private next: number;

  constructor(
    private readonly project: Project,
    name: string,
    value: number,
  ) {
    withChange(project.params, name, value); // throws ValidationError for an unknown name or an invalid value
    if (!isParamName(name)) throw new ValidationError(`unknown parameter: ${name}`);
    this.name = name;
    this.old = project.params[name];
    this.next = value;
    this.label = `Change ${name}`;
  }

  get value(): number {
    return this.next;
  }

  isNoop(): boolean {
    return this.old === this.next;
  }

  redo(): void {
    this.project.setParameter(this.name, this.next);
  }

  undo(): void {
    this.project.setParameter(this.name, this.old);
  }

  mergeWith(other: Command): boolean {
    if (!(other instanceof ChangeParameter) || other.project !== this.project || other.name !== this.name) return false;
    this.next = other.next;
    return true;
  }
}

/** Renames the project (PLAN.md D5). */
export class RenameProject implements Command {
  readonly label = 'Rename project';
  private readonly old: string;

  constructor(
    private readonly project: Project,
    readonly name: string,
  ) {
    if (typeof name !== 'string') throw new ValidationError(`name must be a string, got ${String(name)}`);
    this.old = project.name;
  }

  isNoop(): boolean {
    return this.old === this.name;
  }

  redo(): void {
    this.project.setName(this.name);
  }

  undo(): void {
    this.project.setName(this.old);
  }
}

// --- helpers -------------------------------------------------------------

/** "1 hex", "3 hexes". */
function hexes(n: number): string {
  return n === 1 ? '1 hex' : `${n} hexes`;
}

/** Refuses a reference the model would refuse on redo: `DEFAULT_REF`, `INHERIT_REF` where allowed, or a palette id. */
function checkRef(project: Project, ref: number, allowInherit: boolean): void {
  if (ref === DEFAULT_REF) return;
  if (ref === INHERIT_REF) {
    if (allowInherit) return;
    throw new ValidationError('INHERIT_REF is only valid for walls');
  }
  if (!Number.isInteger(ref) || ref < 1 || !project.palette.contains(ref)) {
    throw new ValidationError(`no palette color with id ${ref}`);
  }
}

function cellsOf(project: Project, ids: readonly number[]): [number, number][] {
  return ids.map((id) => cellOf(id, project.rows) as [number, number]);
}

/** Hex ids grouped by their value, groups in first-seen order. */
function groupBy(ids: readonly number[], values: readonly number[]): Map<number, number[]> {
  const groups = new Map<number, number[]>();
  ids.forEach((id, i) => {
    const g = groups.get(values[i]);
    if (g) g.push(id);
    else groups.set(values[i], [id]);
  });
  return groups;
}
