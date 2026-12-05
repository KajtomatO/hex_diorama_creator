import { ValidationError } from '../model';

/** A press becomes a drag once the pointer has moved more than this many pixels along either axis (§6.3). */
export const DRAG_THRESHOLD_PX = 4;

/** True when a pointer that moved (dx, dy) px from the press point is dragging rather than clicking. */
export function isDrag(dx: number, dy: number): boolean {
  return Math.abs(dx) > DRAG_THRESHOLD_PX || Math.abs(dy) > DRAG_THRESHOLD_PX;
}

/** One or many hex ids. */
export type HexIds = number | Iterable<number>;

/**
 * The selected hexes, by hex id (DESIGN.md §6.3). Not part of the project file and not undoable; New / Open and
 * leaving the Select tool clear it. Listeners hear only real changes, so a redundant click redraws nothing.
 */
export class Selection {
  private readonly ids = new Set<number>();
  private readonly listeners = new Set<() => void>();

  get size(): number {
    return this.ids.size;
  }

  has(id: number): boolean {
    return this.ids.has(id);
  }

  /** The selected hex ids in ascending order. */
  values(): number[] {
    return [...this.ids].sort((a, b) => a - b);
  }

  /** Adds hexes; returns true when the selection changed. */
  add(ids: HexIds): boolean {
    let changed = false;
    for (const id of list(ids)) {
      if (!this.ids.has(id)) {
        this.ids.add(id);
        changed = true;
      }
    }
    return this.changed(changed);
  }

  /** Removes hexes (absent ones are ignored); returns true when the selection changed. */
  remove(ids: HexIds): boolean {
    let changed = false;
    for (const id of list(ids)) changed = this.ids.delete(id) || changed;
    return this.changed(changed);
  }

  /** Flips each hex's membership; returns true when the selection changed. */
  toggle(ids: HexIds): boolean {
    const all = list(ids);
    for (const id of new Set(all)) {
      if (!this.ids.delete(id)) this.ids.add(id);
    }
    return this.changed(all.length > 0);
  }

  /** Replaces the selection; returns true when it changed. */
  set(ids: HexIds): boolean {
    const next = new Set(list(ids));
    const same = next.size === this.ids.size && [...next].every((id) => this.ids.has(id));
    if (same) return false;
    this.ids.clear();
    for (const id of next) this.ids.add(id);
    return this.changed(true);
  }

  /** Empties the selection; returns true when it held anything. */
  clear(): boolean {
    const changed = this.ids.size > 0;
    this.ids.clear();
    return this.changed(changed);
  }

  /** Calls `listener` after every change; returns a function that unsubscribes it. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private changed(changed: boolean): boolean {
    if (changed) for (const l of [...this.listeners]) l();
    return changed;
  }
}

/** A hex centre projected to screen pixels; `behind` marks centres behind the camera. */
export interface ProjectedPoint {
  readonly hexId: number;
  readonly x: number;
  readonly y: number;
  readonly behind: boolean;
}

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * Box select (§6.3): the hexes whose projected centre lies inside the rectangle spanned by two corners given in
 * any order, edges included. There is no occlusion test; centres behind the camera are skipped because their
 * projection is meaningless. Returns hex ids in input order.
 */
export function boxSelect(points: Iterable<ProjectedPoint>, a: ScreenPoint, b: ScreenPoint): number[] {
  const xmin = Math.min(a.x, b.x);
  const xmax = Math.max(a.x, b.x);
  const ymin = Math.min(a.y, b.y);
  const ymax = Math.max(a.y, b.y);
  const out: number[] = [];
  for (const p of points) {
    if (p.behind) continue;
    if (p.x >= xmin && p.x <= xmax && p.y >= ymin && p.y <= ymax) out.push(p.hexId);
  }
  return out;
}

/** Hex ids as a checked list: each must be an integer >= 0. */
function list(ids: HexIds): number[] {
  const all = typeof ids === 'number' ? [ids] : [...ids];
  for (const id of all) {
    if (!Number.isInteger(id) || id < 0) throw new ValidationError(`hex id must be an integer >= 0, got ${String(id)}`);
  }
  return all;
}
