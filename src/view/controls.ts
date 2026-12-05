/**
 * The viewport's mouse scheme (DESIGN.md §7.3, PLAN.md D3): the unmodified left and right buttons belong to the
 * editing tool, the camera needs a modifier or the middle button.
 *
 * | Input                          | Action                                  |
 * |--------------------------------|-----------------------------------------|
 * | left / right press and drag    | tool, primary / secondary               |
 * | Alt + left                     | tool, secondary (trackpads, macOS)      |
 * | Shift + left drag              | orbit                                   |
 * | Ctrl/Cmd + left drag, middle   | pan                                     |
 * | Ctrl/Cmd + Shift + left drag   | spin (roll about the view axis)         |
 * | wheel                          | zoom to the cursor                      |
 *
 * Over the viewport the context menu, middle-click autoscroll (and Linux paste), page scroll and Ctrl+wheel page
 * zoom are suppressed. Tool gestures go to a {@link ToolInput} with the hex under the pointer already picked; what
 * they do is the app's business (app/strokes.ts).
 */

export type ToolButton = 'primary' | 'secondary';
export type CameraMode = 'orbit' | 'pan' | 'spin';

/** A tool gesture's pointer: where it is and the hex under it (null: off the model). */
export interface ToolPointer {
  readonly clientX: number;
  readonly clientY: number;
  readonly hexId: number | null;
  readonly button: ToolButton;
}

/** Receives the tool gestures. */
export interface ToolInput {
  press(pointer: ToolPointer): void;
  drag(pointer: ToolPointer): void;
  release(pointer: ToolPointer): void;
  /** The hex under the pointer while no button is held (null when it leaves the model or the canvas). */
  hover(hexId: number | null): void;
}

/** The part of the scene the controls drive. ViewScene satisfies it. */
export interface ControlledView {
  pickAt(clientX: number, clientY: number): number | null;
  orbitBy(dxPx: number, dyPx: number): void;
  panBy(dxPx: number, dyPx: number): void;
  spinBy(angle: number): void;
  zoomAt(clientX: number, clientY: number, factor: number): void;
}

export interface Modifiers {
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
}

export type PressKind = { readonly kind: 'tool'; readonly button: ToolButton } | { readonly kind: 'camera'; readonly mode: CameraMode } | null;

/** D3: what a press of mouse `button` (0 left, 1 middle, 2 right) with these modifiers starts. */
export function classifyPress(button: number, mods: Modifiers): PressKind {
  const command = mods.ctrlKey || mods.metaKey;
  if (button === 1) return { kind: 'camera', mode: 'pan' };
  if (button === 2) return { kind: 'tool', button: 'secondary' };
  if (button !== 0) return null;
  if (command && mods.shiftKey) return { kind: 'camera', mode: 'spin' };
  if (mods.shiftKey) return { kind: 'camera', mode: 'orbit' };
  if (command) return { kind: 'camera', mode: 'pan' };
  if (mods.altKey) return { kind: 'tool', button: 'secondary' };
  return { kind: 'tool', button: 'primary' };
}

/** Zoom factor of one wheel event: 10 % per 100 px notch, out for positive deltaY. Lines and pages are scaled to px. */
export function wheelFactor(deltaY: number, deltaMode: number): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.exp(Math.max(-500, Math.min(500, px)) * 0.001);
}

type Gesture =
  | { readonly kind: 'tool'; readonly pointerId: number; readonly button: ToolButton }
  | { readonly kind: 'camera'; readonly pointerId: number; readonly mode: CameraMode; x: number; y: number };

/** The Select tool's rubber band: a DOM rectangle over the canvas, in page coordinates. */
export class RubberBand {
  readonly element: HTMLDivElement;

  constructor(private readonly host: HTMLElement) {
    this.element = document.createElement('div');
    this.element.className = 'rubber-band';
    Object.assign(this.element.style, {
      position: 'absolute',
      display: 'none',
      pointerEvents: 'none',
      border: '1px dashed #22d3ee',
      background: 'rgba(34, 211, 238, 0.12)',
      zIndex: '5',
    });
    host.append(this.element);
  }

  /** Shows the rectangle spanned by two client points, in any order. */
  show(x0: number, y0: number, x1: number, y1: number): void {
    const rect = this.host.getBoundingClientRect();
    const s = this.element.style;
    s.left = `${Math.min(x0, x1) - rect.left + this.host.scrollLeft}px`;
    s.top = `${Math.min(y0, y1) - rect.top + this.host.scrollTop}px`;
    s.width = `${Math.abs(x1 - x0)}px`;
    s.height = `${Math.abs(y1 - y0)}px`;
    s.display = 'block';
  }

  hide(): void {
    this.element.style.display = 'none';
  }

  get visible(): boolean {
    return this.element.style.display !== 'none';
  }

  dispose(): void {
    this.element.remove();
  }
}

/**
 * Pointer handling on the canvas. One gesture at a time, captured to the canvas so a drag that leaves it keeps
 * going; a lost capture or a cancelled pointer ends it as a release where it was last seen. Hover picks are
 * coalesced to one per animation frame.
 *
 * A tool gesture only reaches hexes the user can see: a point outside the canvas (a captured drag over the
 * sidebar) picks nothing, and its coordinates are clamped to the canvas, so a box drag never reaches past it.
 * A press takes the keyboard focus from wherever it was (the press's default action, focusing, is suppressed),
 * so a sidebar field commits its typing before the gesture and the shortcuts work again afterwards.
 */
export class ViewControls {
  readonly band: RubberBand;
  private gesture: Gesture | null = null;
  private last: { x: number; y: number } = { x: 0, y: 0 };
  private hoverQueued: { x: number; y: number } | null = null;
  private hoverFrame = 0;
  private readonly abort = new AbortController();

  constructor(
    private readonly canvas: HTMLElement,
    host: HTMLElement,
    private readonly view: ControlledView,
    private readonly input: ToolInput,
  ) {
    this.band = new RubberBand(host);
    const signal = this.abort.signal;
    canvas.addEventListener('pointerdown', this.onDown, { signal });
    canvas.addEventListener('pointermove', this.onMove, { signal });
    canvas.addEventListener('pointerup', this.onUp, { signal });
    canvas.addEventListener('pointercancel', this.onCancel, { signal });
    canvas.addEventListener('lostpointercapture', this.onCancel, { signal });
    canvas.addEventListener('pointerleave', this.onLeave, { signal });
    canvas.addEventListener('wheel', this.onWheel, { signal, passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    // Middle-button autoscroll and the Linux middle-click paste come from the mouse events, not the pointer ones.
    canvas.addEventListener('mousedown', (e) => e.button === 1 && e.preventDefault(), { signal });
    canvas.addEventListener('auxclick', (e) => e.preventDefault(), { signal });
  }

  /** Whether a gesture (tool or camera) is under way. */
  get active(): boolean {
    return this.gesture !== null;
  }

  dispose(): void {
    if (this.gesture?.kind === 'tool') this.finishTool(this.last.x, this.last.y);
    this.gesture = null;
    cancelAnimationFrame(this.hoverFrame);
    this.abort.abort();
    this.band.dispose();
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (this.gesture !== null) return;
    const press = classifyPress(e.button, e);
    if (press === null) return;
    // preventDefault below also stops the browser moving the focus: blur by hand, so a field commits (§8.6) first.
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused !== document.body && focused !== this.canvas) focused.blur();
    e.preventDefault();
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // A synthetic pointer may not be capturable; the gesture still works while the pointer stays on the canvas.
    }
    this.last = { x: e.clientX, y: e.clientY };
    if (press.kind === 'camera') {
      this.gesture = { kind: 'camera', pointerId: e.pointerId, mode: press.mode, x: e.clientX, y: e.clientY };
      return;
    }
    this.gesture = { kind: 'tool', pointerId: e.pointerId, button: press.button };
    this.input.press(this.toolPointer(e.clientX, e.clientY, press.button));
  };

  private readonly onMove = (e: PointerEvent): void => {
    const g = this.gesture;
    if (g === null) {
      this.queueHover(e.clientX, e.clientY);
      return;
    }
    if (e.pointerId !== g.pointerId) return;
    this.last = { x: e.clientX, y: e.clientY };
    if (g.kind === 'tool') {
      this.input.drag(this.toolPointer(e.clientX, e.clientY, g.button));
      return;
    }
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (g.mode === 'orbit') this.view.orbitBy(dx, dy);
    else if (g.mode === 'pan') this.view.panBy(dx, dy);
    else this.view.spinBy(this.spinAngle(g.x, g.y, e.clientX, e.clientY));
    g.x = e.clientX;
    g.y = e.clientY;
  };

  private readonly onUp = (e: PointerEvent): void => {
    const g = this.gesture;
    if (g === null || e.pointerId !== g.pointerId) return;
    this.gesture = null;
    if (g.kind === 'tool') this.input.release(this.toolPointer(e.clientX, e.clientY, g.button));
    this.queueHover(e.clientX, e.clientY);
  };

  private readonly onCancel = (e: PointerEvent): void => {
    const g = this.gesture;
    if (g === null || e.pointerId !== g.pointerId) return;
    this.gesture = null;
    if (g.kind === 'tool') this.input.release(this.toolPointer(this.last.x, this.last.y, g.button));
  };

  private readonly onLeave = (): void => {
    if (this.gesture !== null) return;
    this.hoverQueued = null;
    this.input.hover(null);
  };

  private readonly onWheel = (e: WheelEvent): void => {
    // Always ours over the viewport: no page scroll, and no page zoom on Ctrl+wheel (D3).
    e.preventDefault();
    if (e.deltaY === 0) return;
    this.view.zoomAt(e.clientX, e.clientY, wheelFactor(e.deltaY, e.deltaMode));
    this.queueHover(e.clientX, e.clientY);
  };

  private finishTool(x: number, y: number): void {
    const g = this.gesture;
    if (g?.kind !== 'tool') return;
    this.gesture = null;
    this.input.release(this.toolPointer(x, y, g.button));
  }

  /** A tool pointer at a page point: off the model outside the canvas, and clamped to the canvas's rectangle. */
  private toolPointer(x: number, y: number, button: ToolButton): ToolPointer {
    const r = this.canvas.getBoundingClientRect();
    const inside = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);
    return { clientX: clamp(x, r.left, r.right), clientY: clamp(y, r.top, r.bottom), hexId: inside ? this.view.pickAt(x, y) : null, button };
  }

  /** The counter-clockwise screen angle from (x0, y0) to (x1, y1) about the canvas centre. */
  private spinAngle(x0: number, y0: number, x1: number, y1: number): number {
    const rect = this.canvas.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const a0 = Math.atan2(-(y0 - cy), x0 - cx);
    const a1 = Math.atan2(-(y1 - cy), x1 - cx);
    let d = a1 - a0;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    return d;
  }

  private queueHover(x: number, y: number): void {
    const first = this.hoverQueued === null;
    this.hoverQueued = { x, y };
    if (!first) return;
    this.hoverFrame = requestAnimationFrame(() => {
      const at = this.hoverQueued;
      this.hoverQueued = null;
      if (at === null || this.gesture !== null) return;
      this.input.hover(this.view.pickAt(at.x, at.y));
    });
  }
}
