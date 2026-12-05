import type { Parameters } from '../model';

/**
 * Flat-top hex metrics and the (col, row) → world (x, y) layout (DESIGN.md §5.1, §5.2). All values are millimetres.
 * Corners sit at 0°, 60°, …, 300°, so a hex has points on ±x and flat edges on ±y. Odd columns are shifted +W/2 in y
 * and the grid is centred so the mean of all hex centres is the origin.
 */

/** Derived dimensions of a flat-top hex of width `W = hex_width_mm` (§5.1). */
export interface HexMetrics {
  /** Apothem, centre → edge: `W / 2`. */
  readonly a: number;
  /** Circumradius, centre → corner: `W / √3`. */
  readonly R: number;
  /** x distance between adjacent column centres: `1.5 · R`. */
  readonly colSpacing: number;
  /** y distance between row centres within a column: `W`. */
  readonly rowSpacing: number;
}

export function hexMetrics(params: Pick<Parameters, 'hex_width_mm'>): HexMetrics {
  const w = params.hex_width_mm;
  const r = w / Math.sqrt(3);
  return { a: w / 2, R: r, colSpacing: 1.5 * r, rowSpacing: w };
}

/** Corner angles in radians, computed as numpy's deg2rad does so vertices match the Python app bit for bit. */
const CORNER_ANGLES: readonly number[] = Object.freeze([0, 1, 2, 3, 4, 5].map((k) => k * 60 * (Math.PI / 180)));

/**
 * The 6 corner offsets of a hex of circumradius `radius`, relative to its centre, interleaved `[x0, y0, x1, y1, …]`.
 * `insetMm` moves every edge inward by exactly that distance along its normal (a uniform scale about the centre).
 */
export function hexCornerOffsets(radius: number, insetMm = 0): Float64Array {
  const out = new Float64Array(12);
  for (let i = 0; i < 6; i++) {
    out[2 * i] = radius * Math.cos(CORNER_ANGLES[i]);
    out[2 * i + 1] = radius * Math.sin(CORNER_ANGLES[i]);
  }
  if (insetMm !== 0) {
    const apothem = (radius * Math.sqrt(3)) / 2;
    const scale = (apothem - insetMm) / apothem;
    for (let i = 0; i < 12; i++) out[i] *= scale;
  }
  return out;
}

/** Circumradius of the flat top: the hexagon inset by `groove_width / 2` on every edge, `R · (a − gw/2) / a` (§5.3). */
export function insetRadius(params: Pick<Parameters, 'hex_width_mm' | 'groove_width_mm'>): number {
  const m = hexMetrics(params);
  return m.R * ((m.a - params.groove_width_mm / 2) / m.a);
}

/** What is subtracted from the raw centres so their centroid is exactly the origin (§5.2 `offX`, `offY`). */
export function centeringOffset(metrics: HexMetrics, cols: number, rows: number): readonly [number, number] {
  const offX = ((cols - 1) / 2) * metrics.colSpacing;
  // offY includes the average odd-column shift, floor(cols/2) of the cols columns being shifted.
  let offY = ((rows - 1) / 2) * metrics.rowSpacing;
  offY += (metrics.rowSpacing / 2) * (Math.floor(cols / 2) / cols);
  return [offX, offY];
}

/** World (x, y) centre of hex (col, row) on a `cols × rows` grid. */
export function cellCenter(col: number, row: number, params: Pick<Parameters, 'hex_width_mm'>, cols: number, rows: number): readonly [number, number] {
  const m = hexMetrics(params);
  const [offX, offY] = centeringOffset(m, cols, rows);
  return [col * m.colSpacing - offX, row * m.rowSpacing + (col % 2) * (m.rowSpacing / 2) - offY];
}

/** Every hex centre, interleaved `[x, y]` in hex-id order (`col · rows + row`): `2 · cols · rows` values. */
export function allCellCenters(params: Pick<Parameters, 'hex_width_mm'>, cols: number, rows: number): Float64Array {
  const m = hexMetrics(params);
  const [offX, offY] = centeringOffset(m, cols, rows);
  const out = new Float64Array(2 * cols * rows);
  let k = 0;
  for (let col = 0; col < cols; col++) {
    const x = col * m.colSpacing - offX;
    const shift = (col % 2) * (m.rowSpacing / 2);
    for (let row = 0; row < rows; row++) {
      out[k++] = x;
      out[k++] = row * m.rowSpacing + shift - offY;
    }
  }
  return out;
}

/** The three heights of a hex at a level (§5.3). */
export interface HexHeights {
  /** Flat top: `T + L · h`. */
  readonly zTop: number;
  /** Channel floor, measured from this hex's own top: `z_top − d`. */
  readonly zGroove: number;
  /** Bottom of the groove-colored wall band, display only: `max(z_groove − s, 0)`. */
  readonly zBand: number;
}

type HeightParams = Pick<Parameters, 'plate_min_thickness_mm' | 'hex_height_mm' | 'groove_depth_mm'>;

/** World Z of a hex's flat top at `level`. */
export function capZ(params: HeightParams, level: number): number {
  return params.plate_min_thickness_mm + level * params.hex_height_mm;
}

/** World Z of a hex's channel floor at `level`. */
export function grooveFloorZ(params: HeightParams, level: number): number {
  return capZ(params, level) - params.groove_depth_mm;
}

/** All three heights of a hex at `level`, with the groove color spilling `spillMm` down its wall. */
export function hexHeights(params: HeightParams, level: number, spillMm: number): HexHeights {
  const zTop = capZ(params, level);
  const zGroove = zTop - params.groove_depth_mm;
  return { zTop, zGroove, zBand: Math.max(zGroove - spillMm, 0) };
}
