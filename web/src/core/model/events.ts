import type { Cell } from './cells';
import type { ParamName } from './params';

/**
 * What a project mutator announces (DESIGN.md §3.1). Every mutator emits exactly one event, through plain callbacks,
 * so the domain stays free of any UI framework.
 *
 * - `LEVELS`: those hexes' heights changed; the viewport moves their top vertices.
 * - `COLORS`: those hexes' colors changed; an empty `cells` means "everything" (palette edits, groove settings,
 *   including the groove spill depth, which also moves every hex's wall split ring, §5.7). A paint call with no
 *   cells therefore reads as a full recolor: harmless, and the command layer drops such no-op edits (PLAN.md D15).
 * - `PARAMETERS`: a physical parameter changed; the display mesh is rebuilt.
 * - `METADATA`: the project name changed (PLAN.md D5); the title and header refresh.
 */
export type ChangeEvent =
  | { readonly kind: 'LEVELS'; readonly cells: readonly Cell[] }
  | { readonly kind: 'COLORS'; readonly cells: readonly Cell[] }
  | { readonly kind: 'PARAMETERS'; readonly name: ParamName }
  | { readonly kind: 'METADATA' };

export type ChangeKind = ChangeEvent['kind'];

export type ChangeListener = (event: ChangeEvent) => void;
