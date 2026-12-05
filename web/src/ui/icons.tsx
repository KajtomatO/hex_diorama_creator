/** Line icons drawn for this app, in currentColor on a 24 unit grid (the sibling project's style). */

const stroke = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;

/** A raised hex tile seen from above at an angle: the app's mark. */
export function Logo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M3.5 8.5l4.25-3.5h8.5l4.25 3.5-4.25 3.5h-8.5z" fill="currentColor" fill-opacity="0.28" />
      <path d="M3.5 8.5v6l4.25 3.5h8.5l4.25-3.5v-6" />
      <path d="M7.75 12v6M16.25 12v6" />
    </svg>
  );
}

export function Sun() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
    </svg>
  );
}

export function Moon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1z" />
    </svg>
  );
}

/** Points right; rotated by CSS where it must point another way. */
export function Chevron() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke} stroke-width="2.6">
      <path d="M9 5l7 7-7 7" />
    </svg>
  );
}

export function Cross() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke} stroke-width="2.2">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

/** A hooked arrow back to the left. Redo is its mirror image, drawn on its own. */
export function Undo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M9 14.5L4 9.5l5-5" />
      <path d="M4 9.5h10.5a5.5 5.5 0 0 1 0 11H11" />
    </svg>
  );
}

export function Redo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M15 14.5l5-5-5-5" />
      <path d="M20 9.5H9.5a5.5 5.5 0 0 0 0 11H13" />
    </svg>
  );
}

/** A sheet with a plus: New Project. */
export function NewFile() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M13.5 3H7a1.5 1.5 0 0 0-1.5 1.5v15A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.5V8z" />
      <path d="M13.5 3v5h5M12 11.5v6M9 14.5h6" />
    </svg>
  );
}

/** An open folder: Open. */
export function Folder() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M3.5 18.5V6a1.5 1.5 0 0 1 1.5-1.5h4l2 2.5h7a1.5 1.5 0 0 1 1.5 1.5v2" />
      <path d="M3.5 18.5l2.6-7a1.5 1.5 0 0 1 1.4-1h12.9a1 1 0 0 1 .95 1.3l-2.3 6.7a1.5 1.5 0 0 1-1.4 1H3.5z" />
    </svg>
  );
}

/** A floppy disk: Save. */
export function Disk() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M5 3.5h11.5l4 4V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5z" />
      <path d="M7.5 3.5v5h8v-5M7 20.5v-6.5h10v6.5" />
    </svg>
  );
}

/** An arrow into a tray: a download (the exports). */
export function Download() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5" />
      <path d="M4 15.5v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </svg>
  );
}

/** A drop of paint on a swatch card: Import colors from 3MF. */
export function Palette() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.3 0 1.9-.8 1.9-1.8 0-1.3-1-1.6-1-2.7 0-1 .8-1.7 1.8-1.7h2.2a3.6 3.6 0 0 0 3.6-3.6C20.5 6.7 16.7 3.5 12 3.5z" />
      <circle cx="7.6" cy="11" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="10.2" cy="7.4" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="14.6" cy="7.6" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** A clock: Recent projects. */
export function Clock() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}

/** An i in a circle: About. */
export function Info() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5M12 7.6v.1" stroke-width="2.2" />
    </svg>
  );
}

/** Three bars: the File menu. */
export function MenuBars() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M4.5 7h15M4.5 12h15M4.5 17h15" />
    </svg>
  );
}

/** A small caret under a menu button's label. */
export function Caret() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke} stroke-width="2.4">
      <path d="M7 10l5 5 5-5" />
    </svg>
  );
}

/** Up and down arrows: the Raise / Lower tool. */
export function RaiseLower() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M12 3.5v17M8 7.5l4-4 4 4M8 16.5l4 4 4-4" />
    </svg>
  );
}

/** A brush: the Paint tool. */
export function Brush() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M19.5 4.5l-8.6 8.6" />
      <path d="M10.9 13.1l-1.7-1.7a1.3 1.3 0 0 0-1.9 0c-1 1-.8 2.5-1.6 3.6-.6.8-1.7 1.2-2.2 1.3 1.8 2.3 5.6 3 7.7.9 1-1 1-2.8 0-3.8z" />
    </svg>
  );
}

/** A dashed box with a pointer: the Select tool. */
export function SelectBox() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M12 4h2M18 4h.5A1.5 1.5 0 0 1 20 5.5V8M4 12v2M4 18v.5A1.5 1.5 0 0 0 5.5 20H8" />
      <path d="M12.5 12.5l7 2.6-3 1.1-1.1 3z" fill="currentColor" fill-opacity="0.25" />
    </svg>
  );
}

export function Plus() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke} stroke-width="2.2">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function ArrowUp() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke} stroke-width="2.2">
      <path d="M12 19V5M6 11l6-6 6 6" />
    </svg>
  );
}

export function ArrowDown() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke} stroke-width="2.2">
      <path d="M12 5v14M6 13l6 6 6-6" />
    </svg>
  );
}

/** Four corners: Zoom to Fit. */
export function Fit() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      <path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" />
      <path d="M9 12h6M12 9v6" stroke-width="1.5" />
    </svg>
  );
}

/**
 * A curved arrow for the 90° view steps: ↶ for rotate left, its mirror ↷ for right; turned a quarter clockwise it
 * points up (tilt up), and that mirrored top to bottom points down (tilt down).
 */
export function TurnArrow({ to }: { to: 'left' | 'right' | 'up' | 'down' }) {
  const transform = { left: undefined, right: 'matrix(-1 0 0 1 24 0)', up: 'rotate(90 12 12)', down: 'matrix(1 0 0 -1 0 24) rotate(90 12 12)' }[to];
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke} stroke-width="2">
      <g transform={transform}>
        <path d="M19 17.5a7.5 7.5 0 0 0-12.9-7.2" />
        <path d="M5.2 5.2v5.4h5.4" />
      </g>
    </svg>
  );
}
