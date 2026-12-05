import { type ProjectedPoint, boxSelect, isDrag } from '../core/editing';
import { ValidationError } from '../core/model';
import type { ToolInput, ToolPointer } from '../view/controls';
import type { Store } from './store';

/** What the Select tool's box drag needs from the viewport: the projected hex centres and a rubber band to draw. */
export interface BoxView {
  projectCentroids(): ProjectedPoint[];
  showBand(x0: number, y0: number, x1: number, y1: number): void;
  hideBand(): void;
}

/**
 * Wires the viewport's tool gestures to the session's StrokeController (DESIGN.md §6.2, §6.3; PLAN.md D8, D12,
 * D34, D35):
 *
 * - Raise/Lower and Paint: the press opens the stroke with the tool, button, paint target and active color fixed
 *   for the whole gesture (D34) and edits the pressed hex; every hex entered during the drag is edited once; the
 *   release closes it as one undo step. A press that misses the model still starts the stroke (D12).
 * - Select: a press that moves more than 4 px becomes a box drag, drawn as a rubber band, which adds (left) or
 *   removes (right) every hex whose centroid projects inside it; otherwise it is a click on the hex under the
 *   pointer at release.
 *
 * The hover readout follows the pointer throughout.
 */
export class StrokeInput implements ToolInput {
  private pressed: { x: number; y: number; select: boolean; boxing: boolean } | null = null;

  constructor(
    private readonly store: Store,
    private readonly view: BoxView,
  ) {}

  /** Whether the Select tool is drawing a box now. */
  get boxing(): boolean {
    return this.pressed?.boxing ?? false;
  }


  press(pointer: ToolPointer): void {
    const store = this.store;
    store.setHover(pointer.hexId);
    const tool = store.tool.value;
    try {
      store.strokes.begin({ tool, button: pointer.button, paintWalls: store.paintWalls.value, activeRef: store.activeRef.value }, pointer.hexId);
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      store.notify({ kind: 'error', title: 'Cannot paint', lines: [error.message] });
      return;
    }
    this.pressed = { x: pointer.clientX, y: pointer.clientY, select: tool === 'select', boxing: false };
  }

  drag(pointer: ToolPointer): void {
    this.store.setHover(pointer.hexId);
    const press = this.pressed;
    if (press === null) return;
    if (!press.select) {
      this.store.strokes.enter(pointer.hexId);
      return;
    }
    // The tool left Select while the button was held: the gesture was dropped, so no band either.
    if (!this.store.strokes.active) {
      if (press.boxing) this.view.hideBand();
      press.boxing = false;
      return;
    }
    if (!press.boxing && isDrag(pointer.clientX - press.x, pointer.clientY - press.y)) press.boxing = true;
    if (press.boxing) this.view.showBand(press.x, press.y, pointer.clientX, pointer.clientY);
  }

  release(pointer: ToolPointer): void {
    const press = this.pressed;
    this.pressed = null;
    this.store.setHover(pointer.hexId);
    if (press === null) return;
    if (!press.select) {
      this.store.strokes.end();
      return;
    }
    if (press.boxing) {
      this.view.hideBand();
      if (!this.store.strokes.active) return;
      const box = boxSelect(this.view.projectCentroids(), { x: press.x, y: press.y }, { x: pointer.clientX, y: pointer.clientY });
      this.store.strokes.end({ box });
      return;
    }
    this.store.strokes.end({ hexId: pointer.hexId });
  }

  hover(hexId: number | null): void {
    this.store.setHover(hexId);
  }
}
