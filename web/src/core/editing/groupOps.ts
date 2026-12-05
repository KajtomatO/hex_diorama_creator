import { type Cell, INHERIT_REF, type Project, ValidationError, cellOf } from '../model';
import { AdjustLevels, PaintFaceRef, PaintWallRef, SetLevels } from './commands';
import type { Command, UndoStack } from './history';
import type { Selection } from './selection';

/** What the group operations work on. */
export interface EditContext {
  readonly project: Project;
  readonly history: UndoStack;
  readonly selection: Selection;
}

/** Inclusive range the "Set level…" dialog accepts (§6.3, PLAN.md D32). */
export const SET_LEVEL_MIN = 0;
export const SET_LEVEL_MAX = 9999;

/**
 * The group operations of §6.3: each is one command over the whole selection, and does nothing when the selection
 * is empty or nothing would change (PLAN.md D15). Each returns true when it recorded an undo step.
 */
export function raiseSelection(ctx: EditContext): boolean {
  return pushOverSelection(ctx, (cells) => new AdjustLevels(ctx.project, cells, 1));
}

export function lowerSelection(ctx: EditContext): boolean {
  return pushOverSelection(ctx, (cells) => new AdjustLevels(ctx.project, cells, -1));
}

/** Sets every selected hex to `level`, an integer in 0..9999. */
export function setSelectionLevel(ctx: EditContext, level: number): boolean {
  if (!Number.isInteger(level) || level < SET_LEVEL_MIN || level > SET_LEVEL_MAX) {
    throw new ValidationError(`level must be an integer in ${SET_LEVEL_MIN}..${SET_LEVEL_MAX}, got ${level}`);
  }
  return pushOverSelection(ctx, (cells) => new SetLevels(ctx.project, cells, level));
}

/**
 * Paints the selection with the active color: the faces, or the walls while "Paint walls" is on (PLAN.md D6).
 * `ref` is the active reference (`DEFAULT_REF` or a palette id).
 */
export function paintSelection(ctx: EditContext, ref: number, paintWalls: boolean): boolean {
  if (ref === INHERIT_REF) throw new ValidationError('the active color cannot be INHERIT_REF');
  return pushOverSelection(ctx, (cells) =>
    paintWalls ? new PaintWallRef(ctx.project, cells, ref) : new PaintFaceRef(ctx.project, cells, ref),
  );
}

function pushOverSelection(ctx: EditContext, build: (cells: Cell[]) => Command): boolean {
  if (ctx.selection.size === 0) return false;
  const cells = ctx.selection.values().map((id) => cellOf(id, ctx.project.rows));
  return ctx.history.push(build(cells));
}
