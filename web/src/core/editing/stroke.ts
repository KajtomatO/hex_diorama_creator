import { DEFAULT_REF, INHERIT_REF, ValidationError, cellOf } from '../model';
import { AdjustLevels, PaintFaceRef, PaintWallRef } from './commands';
import type { Command } from './history';
import type { EditContext } from './groupOps';

export type StrokeTool = 'raise' | 'paint' | 'select';
/** Primary = left button; secondary = right button or Alt+left (PLAN.md D3). */
export type StrokeButton = 'primary' | 'secondary';

/** Everything a stroke does is fixed when it starts (PLAN.md D34). */
export interface StrokeOptions {
  readonly tool: StrokeTool;
  readonly button: StrokeButton;
  /** Paint target: walls instead of faces. */
  readonly paintWalls: boolean;
  /** The active color: `DEFAULT_REF` or a palette id. */
  readonly activeRef: number;
}

/** How a Select-tool gesture ended. */
export interface StrokeRelease {
  /** The hex under the pointer at release, for a click; defaults to the pressed hex. */
  readonly hexId?: number | null;
  /** The hexes inside the box when the press became a drag (from {@link boxSelect}). */
  readonly box?: readonly number[];
}

interface OpenStroke {
  readonly ctx: EditContext;
  readonly opts: StrokeOptions;
  readonly pressed: number | null;
  readonly touched: Set<number>;
  /** Builds the edit of one hex; null for the Select tool. */
  readonly build: ((hexId: number) => Command) | null;
}

/**
 * Turns pointer gestures into edits (DESIGN.md §6.2, PLAN.md D8, D12, D34, D35), free of any DOM or rendering:
 * the app feeds it the hex under the pointer.
 *
 * Raise / Paint: `begin` opens an undo macro and edits the pressed hex at once; `enter` edits each hex the first
 * time the pointer enters it; `end` closes the macro, so the gesture is one undo step, or none when it changed
 * nothing. A press that misses the model (`null`) still starts the stroke (D12). While the stroke is open the
 * macro is open, so undo/redo are ignored (D35).
 *
 * | Tool          | primary              | secondary              |
 * |---------------|----------------------|------------------------|
 * | raise         | +1 level             | −1 level (clamped)     |
 * | paint (face)  | face = active color  | face = `DEFAULT_REF`   |
 * | paint (walls) | wall = active color  | wall = `INHERIT_REF`   |
 * | select        | click / box: add     | click / box: remove    |
 *
 * Select: nothing happens until `end`, where the view says whether the gesture was a click or a box drag.
 */
export class StrokeController {
  private stroke: OpenStroke | null = null;

  /** Takes the context, or a getter for it when the session swaps projects; read once per stroke. */
  constructor(private readonly context: EditContext | (() => EditContext)) {}

  get active(): boolean {
    return this.stroke !== null;
  }

  /** The options of the open stroke, or null. */
  get options(): StrokeOptions | null {
    return this.stroke?.opts ?? null;
  }

  /** Starts a stroke on `hexId` (null when the press missed the model). An open stroke is ended first. */
  begin(opts: StrokeOptions, hexId: number | null): void {
    if (this.stroke !== null) this.end();
    const ctx = typeof this.context === 'function' ? this.context() : this.context;
    const build = editFor(ctx, opts);
    const stroke: OpenStroke = { ctx, opts: Object.freeze({ ...opts }), pressed: hexId, touched: new Set(), build };
    if (build !== null) ctx.history.beginMacro(macroLabel(opts));
    this.stroke = stroke;
    if (hexId !== null) this.enter(hexId);
  }

  /** The pointer is over `hexId` (null: off the model). Edits it if this stroke has not touched it yet. */
  enter(hexId: number | null): void {
    const s = this.stroke;
    if (s === null || s.build === null || hexId === null || s.touched.has(hexId)) return;
    s.touched.add(hexId);
    s.ctx.history.push(s.build(hexId));
  }

  /**
   * Ends the stroke. Raise / Paint: closes the macro. Select: applies the click or the box to the selection.
   * Returns true when the gesture changed something (an undo step, or the selection). Without an open stroke it
   * does nothing.
   */
  end(release: StrokeRelease = {}): boolean {
    const s = this.stroke;
    if (s === null) return false;
    this.stroke = null;
    // The macro may be gone if the history was cleared mid-stroke (New / Open).
    if (s.build !== null) return s.ctx.history.macroOpen ? s.ctx.history.endMacro() : false;
    const add = s.opts.button === 'primary';
    const sel = s.ctx.selection;
    if (release.box !== undefined) return add ? sel.add(release.box) : sel.remove(release.box);
    const hexId = release.hexId === undefined ? s.pressed : release.hexId;
    if (hexId === null) return false;
    return add ? sel.add(hexId) : sel.remove(hexId);
  }

  /**
   * Drops an open Select gesture without applying it (the tool was switched away from Select while the button
   * was held, §6.2). A Raise / Paint stroke has already edited what it touched, so it is ended as usual.
   */
  cancel(): void {
    const s = this.stroke;
    if (s === null) return;
    if (s.build !== null) {
      this.end();
      return;
    }
    this.stroke = null;
  }
}

/** The edit one hex gets in this stroke, fixed at press (D34); null for Select. Refuses a bad active color. */
function editFor(ctx: EditContext, opts: StrokeOptions): ((hexId: number) => Command) | null {
  const { project } = ctx;
  const cell = (id: number) => [cellOf(id, project.rows)];
  const primary = opts.button === 'primary';
  switch (opts.tool) {
    case 'raise': {
      const delta = primary ? 1 : -1;
      return (id) => new AdjustLevels(project, cell(id), delta);
    }
    case 'paint': {
      const ref = primary ? opts.activeRef : opts.paintWalls ? INHERIT_REF : DEFAULT_REF;
      if (primary && !(ref === DEFAULT_REF || (Number.isInteger(ref) && ref >= 1 && project.palette.contains(ref)))) {
        throw new ValidationError(`the active color ${ref} is not in the palette`);
      }
      return opts.paintWalls ? (id) => new PaintWallRef(project, cell(id), ref) : (id) => new PaintFaceRef(project, cell(id), ref);
    }
    case 'select':
      return null;
    default:
      throw new ValidationError(`unknown tool: ${String(opts.tool)}`);
  }
}

function macroLabel(opts: StrokeOptions): string {
  const primary = opts.button === 'primary';
  if (opts.tool === 'raise') return primary ? 'Raise' : 'Lower';
  if (opts.paintWalls) return primary ? 'Paint walls' : 'Clear walls';
  return primary ? 'Paint' : 'Clear paint';
}
