import type { Parameters } from '../model';
import { capZ, grooveFloorZ, hexCornerOffsets, hexMetrics, insetRadius } from './hexmath';

/**
 * The two per-hex vertex/triangle patterns of DESIGN.md §5.4 (export, 25 v / 46 t) and §5.5 (display, 31 v / 58 t).
 * Index tables are relative to a hex's own vertex block, triangles wind counter-clockwise seen from outside (cap +Z,
 * base −Z), and the order of vertices and triangles is the Python app's, so meshes match it index for index.
 */

// --- export layout (§5.4) ------------------------------------------------------------------------------------------

/** Vertices per hex in the export solid: rings T, Gi, Gf, B and the centre C. */
export const EXPORT_VERTS_PER_HEX = 25;
/** Triangles per hex in the export solid. */
export const EXPORT_TRIS_PER_HEX = 46;
/** The first triangles of either layout form the top cap fan. */
export const CAP_TRIANGLE_COUNT = 6;

/** Export ring starts: T (inset, z_top), Gi (inset, z_groove), Gf (full, z_groove), B (full, 0), C (centre, z_top). */
export const EXPORT_RING = Object.freeze({ T: 0, Gi: 6, Gf: 12, B: 18, C: 24 });

function exportPattern(): readonly number[] {
  const t: number[] = [];
  for (let i = 0; i < 6; i++) t.push(24, i, (i + 1) % 6); // top cap fan (+Z)
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    t.push(i, 6 + i, 6 + j, i, 6 + j, j); // inset wall: cap edge → channel inner
  }
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    t.push(6 + i, 12 + i, 12 + j, 6 + i, 12 + j, 6 + j); // channel floor (+Z)
  }
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    t.push(12 + i, 18 + i, 18 + j, 12 + i, 18 + j, 12 + j); // outer wall: channel outer → base
  }
  for (let k = 1; k <= 4; k++) t.push(18, 18 + k + 1, 18 + k); // base fan (−Z)
  return Object.freeze(t);
}

/** Export triangle table, 3 indices per triangle (138 values). */
export const EXPORT_TRIANGLES: readonly number[] = exportPattern();

// --- display layout (§5.5) -----------------------------------------------------------------------------------------

/** Vertices per hex in the display solid: rings T, Gi, Gf, M, B and the centre C. */
export const DISPLAY_VERTS_PER_HEX = 31;
/** Triangles per hex in the display solid; also the divisor that maps a picked triangle to its hex (§7.2). */
export const DISPLAY_TRIS_PER_HEX = 58;
/** Vertices per hex in the non-indexed GPU layout: 3 per triangle (§14). */
export const EXPANDED_VERTS_PER_HEX = 3 * DISPLAY_TRIS_PER_HEX;

/** Display ring starts: as the export layout plus M (full, z_band), which splits the outer wall for the groove spill. */
export const DISPLAY_RING = Object.freeze({ T: 0, Gi: 6, Gf: 12, M: 18, B: 24, C: 30 });

/** Color slots a display triangle draws from. */
export const SLOT_FACE = 0;
export const SLOT_GROOVE = 1;
export const SLOT_WALL = 2;
export type ColorSlot = typeof SLOT_FACE | typeof SLOT_GROOVE | typeof SLOT_WALL;

function displayPattern(): { triangles: readonly number[]; slots: readonly ColorSlot[] } {
  const t: number[] = [];
  const s: ColorSlot[] = [];
  const add = (slot: ColorSlot, ...idx: number[]): void => {
    t.push(...idx);
    for (let n = 0; n < idx.length / 3; n++) s.push(slot);
  };
  for (let i = 0; i < 6; i++) add(SLOT_FACE, 30, i, (i + 1) % 6); // top cap fan
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    add(SLOT_FACE, i, 6 + i, 6 + j, i, 6 + j, j); // inset wall
  }
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    add(SLOT_GROOVE, 6 + i, 12 + i, 12 + j, 6 + i, 12 + j, 6 + j); // channel floor
  }
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    add(SLOT_GROOVE, 12 + i, 18 + i, 18 + j, 12 + i, 18 + j, 12 + j); // wall spill band (Gf → M)
  }
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    add(SLOT_WALL, 18 + i, 24 + i, 24 + j, 18 + i, 24 + j, 18 + j); // lower wall (M → B)
  }
  for (let k = 1; k <= 4; k++) add(SLOT_WALL, 24, 24 + k + 1, 24 + k); // base fan
  return { triangles: Object.freeze(t), slots: Object.freeze(s) };
}

const DISPLAY = displayPattern();
/** Display triangle table, 3 indices per triangle (174 values). */
export const DISPLAY_TRIANGLES: readonly number[] = DISPLAY.triangles;
/** The color slot of each of the 58 display triangles. */
export const DISPLAY_TRIANGLE_SLOT: readonly ColorSlot[] = DISPLAY.slots;

// --- vertex writers ------------------------------------------------------------------------------------------------

/** The two corner rings every hex shares, as offsets from its centre (interleaved x, y). */
export interface CornerRings {
  readonly full: Float64Array;
  readonly inset: Float64Array;
}

export function cornerRings(params: Pick<Parameters, 'hex_width_mm' | 'groove_width_mm'>): CornerRings {
  return { full: hexCornerOffsets(hexMetrics(params).R), inset: hexCornerOffsets(insetRadius(params)) };
}

function writeRing(out: Float64Array, vertex: number, cx: number, cy: number, offsets: Float64Array, z: number): void {
  let o = 3 * vertex;
  for (let i = 0; i < 6; i++) {
    out[o++] = cx + offsets[2 * i];
    out[o++] = cy + offsets[2 * i + 1];
    out[o++] = z;
  }
}

/** Writes one hex's 25 export vertices into `out` starting at vertex index `vertex`. */
export function writeExportHex(out: Float64Array, vertex: number, cx: number, cy: number, zTop: number, zGroove: number, rings: CornerRings): void {
  writeRing(out, vertex + EXPORT_RING.T, cx, cy, rings.inset, zTop);
  writeRing(out, vertex + EXPORT_RING.Gi, cx, cy, rings.inset, zGroove);
  writeRing(out, vertex + EXPORT_RING.Gf, cx, cy, rings.full, zGroove);
  writeRing(out, vertex + EXPORT_RING.B, cx, cy, rings.full, 0);
  const c = 3 * (vertex + EXPORT_RING.C);
  out[c] = cx;
  out[c + 1] = cy;
  out[c + 2] = zTop;
}

/** Writes one hex's 31 display vertices into `out` starting at vertex index `vertex`. */
export function writeDisplayHex(out: Float64Array, vertex: number, cx: number, cy: number, zTop: number, zGroove: number, zBand: number, rings: CornerRings): void {
  writeRing(out, vertex + DISPLAY_RING.T, cx, cy, rings.inset, zTop);
  writeRing(out, vertex + DISPLAY_RING.Gi, cx, cy, rings.inset, zGroove);
  writeRing(out, vertex + DISPLAY_RING.Gf, cx, cy, rings.full, zGroove);
  writeRing(out, vertex + DISPLAY_RING.M, cx, cy, rings.full, zBand);
  writeRing(out, vertex + DISPLAY_RING.B, cx, cy, rings.full, 0);
  const c = 3 * (vertex + DISPLAY_RING.C);
  out[c] = cx;
  out[c + 1] = cy;
  out[c + 2] = zTop;
}

/** A closed solid as an indexed mesh: `vertices` interleaved x, y, z; `triangles` 3 indices each. */
export interface IndexedSolid {
  readonly vertices: Float64Array;
  readonly triangles: Uint32Array;
}

/** One closed, watertight export hex (§5.4) centred at `center`, for tests and the single-hex export. */
export function singleHexSolid(center: readonly [number, number], params: Parameters, level: number): IndexedSolid {
  const vertices = new Float64Array(3 * EXPORT_VERTS_PER_HEX);
  writeExportHex(vertices, 0, center[0], center[1], capZ(params, level), grooveFloorZ(params, level), cornerRings(params));
  return { vertices, triangles: Uint32Array.from(EXPORT_TRIANGLES) };
}
