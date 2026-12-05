import type { ChangeEvent, RGB } from '../model';
import { type Bounds, boundsOf } from './bounds';
import { allCellCenters, hexHeights } from './hexmath';
import {
  type CornerRings,
  DISPLAY_RING,
  DISPLAY_TRIANGLES,
  DISPLAY_TRIANGLE_SLOT,
  DISPLAY_TRIS_PER_HEX,
  DISPLAY_VERTS_PER_HEX,
  EXPANDED_VERTS_PER_HEX,
  SLOT_FACE,
  SLOT_GROOVE,
  cornerRings,
  writeDisplayHex,
} from './solids';
import type { DisplaySource } from './source';

/** The hex a display triangle belongs to (§5.6, §7.2, PLAN.md D36): integer division, never coordinate math. */
export function triangleHex(triangle: number): number {
  return Math.floor(triangle / DISPLAY_TRIS_PER_HEX);
}

/**
 * What {@link DisplayMesh.applyEvent} changed, so the view re-uploads only those ranges. A hex `k` owns indexed
 * vertices `[31k, 31k+31)`, triangles `[58k, 58k+58)` and expanded GPU vertices `[174k, 174k+174)`.
 */
export interface DisplayUpdate {
  /** Hexes whose vertices moved: their ids, or 'all'. */
  readonly moved: readonly number[] | 'all';
  /** Hexes whose triangle colors changed: their ids, or 'all'. */
  readonly recolored: readonly number[] | 'all';
  /** The hex count changed, so every buffer was reallocated (a different project was built). */
  readonly resized: boolean;
}

/** sRGB byte → linear float, for float color targets fed to a linear-workflow renderer. */
const SRGB_TO_LINEAR: Float32Array = (() => {
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    lut[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }
  return lut;
})();

export interface ExpandedColorOptions {
  /** Float targets only: convert sRGB to linear (three.js reads vertex colors as linear). Default false: `byte / 255`. */
  readonly linear?: boolean;
}

/**
 * The display mesh of §5.5–§5.7: every hex's 31-vertex display solid concatenated without welding, in double
 * precision (PLAN.md D32). Topology is fixed for a given hex count, so edits only move vertices or recolor triangles,
 * and an incrementally patched mesh is identical to a full rebuild of the same state.
 *
 * The indexed layout here is what box-select centroids (§6.3) and the 3MF export (§11.1) are defined on; the GPU
 * gets the non-indexed copy written by {@link writeExpandedPositions} / {@link writeExpandedColors} (§14).
 */
export class DisplayMesh {
  /** Indexed vertices, x, y, z interleaved: hex `k` owns vertices `[31k, 31k+31)`. */
  positions: Float64Array = new Float64Array(0);
  /** 3 vertex indices per triangle: hex `k` owns triangles `[58k, 58k+58)`. */
  triangles: Uint32Array = new Uint32Array(0);
  /** Color slot per triangle: 0 face, 1 groove, 2 wall. */
  triangleSlot: Uint8Array = new Uint8Array(0);
  /** Resolved RGB per triangle, 3 bytes each. */
  triangleRgb: Uint8Array = new Uint8Array(0);

  private source: DisplaySource | null = null;
  private rings: CornerRings | null = null;
  private centers: Float64Array = new Float64Array(0);
  private _hexCount = 0;

  constructor(source?: DisplaySource) {
    if (source) this.build(source);
  }

  get hexCount(): number {
    return this._hexCount;
  }
  get vertexCount(): number {
    return this._hexCount * DISPLAY_VERTS_PER_HEX;
  }
  get triangleCount(): number {
    return this._hexCount * DISPLAY_TRIS_PER_HEX;
  }
  /** Floats a non-indexed position (or float color) buffer needs: 3 per vertex, 174 vertices per hex. */
  get expandedLength(): number {
    return this._hexCount * EXPANDED_VERTS_PER_HEX * 3;
  }

  /**
   * Full build from `source`, which later partial updates read again. Buffers are reused when the hex count is the
   * same (a parameter change, §5.7), and reallocated otherwise; returns true when they were reallocated.
   */
  build(source: DisplaySource): boolean {
    const n = source.cols * source.rows;
    const resized = n !== this._hexCount || this.positions.length === 0;
    this.source = source;
    if (resized) {
      this._hexCount = n;
      this.positions = new Float64Array(n * DISPLAY_VERTS_PER_HEX * 3);
      this.triangles = new Uint32Array(n * DISPLAY_TRIS_PER_HEX * 3);
      this.triangleSlot = new Uint8Array(n * DISPLAY_TRIS_PER_HEX);
      this.triangleRgb = new Uint8Array(n * DISPLAY_TRIS_PER_HEX * 3);
      this.fillTopology();
    }
    this.rings = cornerRings(source.params);
    this.centers = allCellCenters(source.params, source.cols, source.rows);
    const { params, levels, grooveColorDepthMm: spill } = source;
    for (let k = 0; k < n; k++) {
      const h = hexHeights(params, levels[k], spill);
      writeDisplayHex(this.positions, k * DISPLAY_VERTS_PER_HEX, this.centers[2 * k], this.centers[2 * k + 1], h.zTop, h.zGroove, h.zBand, this.rings);
    }
    this.recolor();
    return resized;
  }

  /** Rebuilds from the source last built from (§5.7 PARAMETERS). */
  rebuild(): boolean {
    return this.build(this.requireSource());
  }

  /**
   * §5.7 LEVELS: for each hex, moves T and C to z_top, Gi and Gf to z_groove, M to z_band. B stays at 0; nothing
   * else changes.
   */
  updateLevels(hexIds: Iterable<number>): void {
    const { params, levels, grooveColorDepthMm: spill } = this.requireSource();
    const p = this.positions;
    for (const k of hexIds) {
      this.checkHex(k);
      const h = hexHeights(params, levels[k], spill);
      const base = k * DISPLAY_VERTS_PER_HEX;
      setZ(p, base + DISPLAY_RING.T, 6, h.zTop);
      setZ(p, base + DISPLAY_RING.Gi, 12, h.zGroove); // Gi and Gf are contiguous
      setZ(p, base + DISPLAY_RING.M, 6, h.zBand);
      setZ(p, base + DISPLAY_RING.C, 1, h.zTop);
    }
  }

  /** Repositions every hex's M ring (covers a groove spill depth change, §5.7 COLORS). */
  updateBand(): void {
    const { params, levels, grooveColorDepthMm: spill } = this.requireSource();
    for (let k = 0; k < this._hexCount; k++) {
      setZ(this.positions, k * DISPLAY_VERTS_PER_HEX + DISPLAY_RING.M, 6, hexHeights(params, levels[k], spill).zBand);
    }
  }

  /** Recomputes per-triangle colors for the given hexes, or for all of them. */
  recolor(hexIds?: Iterable<number>): void {
    const src = this.requireSource();
    const paint = (k: number): void => {
      this.checkHex(k);
      const face = src.faceRgb(k);
      const groove = src.grooveRgb(k);
      const wall = src.wallRgb(k);
      let o = 3 * k * DISPLAY_TRIS_PER_HEX;
      for (let t = 0; t < DISPLAY_TRIS_PER_HEX; t++) {
        const slot = DISPLAY_TRIANGLE_SLOT[t];
        const rgb: RGB = slot === SLOT_FACE ? face : slot === SLOT_GROOVE ? groove : wall;
        this.triangleRgb[o++] = rgb[0];
        this.triangleRgb[o++] = rgb[1];
        this.triangleRgb[o++] = rgb[2];
      }
    };
    if (hexIds === undefined) for (let k = 0; k < this._hexCount; k++) paint(k);
    else for (const k of hexIds) paint(k);
  }

  /**
   * Patches the mesh for a model event (§5.7) and says what changed. LEVELS moves those hexes; COLORS with cells
   * recolors those hexes (painting moves nothing); COLORS without cells repositions every M ring and recolors all;
   * PARAMETERS rebuilds in place; METADATA changes nothing.
   */
  applyEvent(event: ChangeEvent): DisplayUpdate {
    const rows = this.requireSource().rows;
    switch (event.kind) {
      case 'LEVELS': {
        const ids = event.cells.map(([c, r]) => c * rows + r);
        this.updateLevels(ids);
        return { moved: ids, recolored: [], resized: false };
      }
      case 'COLORS': {
        if (event.cells.length === 0) {
          this.updateBand();
          this.recolor();
          return { moved: 'all', recolored: 'all', resized: false };
        }
        const ids = event.cells.map(([c, r]) => c * rows + r);
        this.recolor(ids);
        return { moved: [], recolored: ids, resized: false };
      }
      case 'PARAMETERS':
        return { moved: 'all', recolored: [], resized: this.rebuild() };
      case 'METADATA':
        return { moved: [], recolored: [], resized: false };
    }
  }

  /**
   * Writes the non-indexed GPU positions (3 vertices per triangle, in triangle order, 174 per hex) of the given
   * hexes, or of all, into `target`, which must hold {@link expandedLength} floats.
   */
  writeExpandedPositions(target: Float32Array | Float64Array, hexIds?: Iterable<number>): void {
    this.checkTarget(target);
    const p = this.positions;
    const write = (k: number): void => {
      this.checkHex(k);
      const vBase = k * DISPLAY_VERTS_PER_HEX;
      let o = k * EXPANDED_VERTS_PER_HEX * 3;
      for (let i = 0; i < DISPLAY_TRIANGLES.length; i++) {
        const v = 3 * (vBase + DISPLAY_TRIANGLES[i]);
        target[o++] = p[v];
        target[o++] = p[v + 1];
        target[o++] = p[v + 2];
      }
    };
    if (hexIds === undefined) for (let k = 0; k < this._hexCount; k++) write(k);
    else for (const k of hexIds) write(k);
  }

  /**
   * Writes per-vertex colors for the non-indexed layout (each triangle's color on its 3 vertices) of the given hexes,
   * or of all. A Uint8Array gets the bytes (use a normalized attribute); a Float32Array gets `byte / 255`, or linear
   * values with `{ linear: true }`.
   */
  writeExpandedColors(target: Float32Array | Uint8Array, hexIds?: Iterable<number>, options: ExpandedColorOptions = {}): void {
    this.checkTarget(target);
    const rgb = this.triangleRgb;
    const asFloat = target instanceof Float32Array;
    const linear = asFloat && options.linear === true;
    const write = (k: number): void => {
      this.checkHex(k);
      const t0 = k * DISPLAY_TRIS_PER_HEX;
      let o = k * EXPANDED_VERTS_PER_HEX * 3;
      for (let t = t0; t < t0 + DISPLAY_TRIS_PER_HEX; t++) {
        const r = rgb[3 * t];
        const g = rgb[3 * t + 1];
        const b = rgb[3 * t + 2];
        const cr = linear ? SRGB_TO_LINEAR[r] : asFloat ? r / 255 : r;
        const cg = linear ? SRGB_TO_LINEAR[g] : asFloat ? g / 255 : g;
        const cb = linear ? SRGB_TO_LINEAR[b] : asFloat ? b / 255 : b;
        for (let c = 0; c < 3; c++) {
          target[o++] = cr;
          target[o++] = cg;
          target[o++] = cb;
        }
      }
    };
    if (hexIds === undefined) for (let k = 0; k < this._hexCount; k++) write(k);
    else for (const k of hexIds) write(k);
  }

  /**
   * A hex's centroid for box select (§6.3): the mean of its 31 indexed vertices, which is its centre in XY at
   * `z = (7·z_top + 12·z_groove + 6·z_band) / 31`.
   */
  hexCentroid(hexId: number): [number, number, number] {
    this.checkHex(hexId);
    let x = 0;
    let y = 0;
    let z = 0;
    const p = this.positions;
    for (let v = hexId * DISPLAY_VERTS_PER_HEX; v < (hexId + 1) * DISPLAY_VERTS_PER_HEX; v++) {
      x += p[3 * v];
      y += p[3 * v + 1];
      z += p[3 * v + 2];
    }
    return [x / DISPLAY_VERTS_PER_HEX, y / DISPLAY_VERTS_PER_HEX, z / DISPLAY_VERTS_PER_HEX];
  }

  /** Every hex's centroid, interleaved x, y, z in hex-id order. */
  hexCentroids(): Float64Array {
    const out = new Float64Array(3 * this._hexCount);
    for (let k = 0; k < this._hexCount; k++) out.set(this.hexCentroid(k), 3 * k);
    return out;
  }

  /** Bounding box of all vertices (the camera presets of §5.8 frame it). */
  bounds(): Bounds {
    return boundsOf(this.positions);
  }

  /**
   * True when the triangle has exactly zero area: the spill band at `s = 0`, or the lower wall once the spill
   * reaches the base. The colored 3MF export drops these (PLAN.md D18).
   */
  isDegenerate(triangle: number): boolean {
    const t = this.triangles;
    const p = this.positions;
    const a = 3 * t[3 * triangle];
    const b = 3 * t[3 * triangle + 1];
    const c = 3 * t[3 * triangle + 2];
    const ux = p[b] - p[a];
    const uy = p[b + 1] - p[a + 1];
    const uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a];
    const vy = p[c + 1] - p[a + 1];
    const vz = p[c + 2] - p[a + 2];
    return uy * vz - uz * vy === 0 && uz * vx - ux * vz === 0 && ux * vy - uy * vx === 0;
  }

  private fillTopology(): void {
    const n = this._hexCount;
    for (let k = 0; k < n; k++) {
      const vBase = k * DISPLAY_VERTS_PER_HEX;
      const iBase = k * DISPLAY_TRIANGLES.length;
      for (let i = 0; i < DISPLAY_TRIANGLES.length; i++) this.triangles[iBase + i] = vBase + DISPLAY_TRIANGLES[i];
      this.triangleSlot.set(DISPLAY_TRIANGLE_SLOT, k * DISPLAY_TRIS_PER_HEX);
    }
  }

  private requireSource(): DisplaySource {
    if (this.source === null) throw new Error('DisplayMesh: build() has not been called');
    return this.source;
  }

  private checkHex(k: number): void {
    if (!Number.isInteger(k) || k < 0 || k >= this._hexCount) throw new RangeError(`hex id ${k} out of range 0..${this._hexCount - 1}`);
  }

  private checkTarget(target: ArrayLike<number>): void {
    if (target.length < this.expandedLength) throw new RangeError(`target holds ${target.length} values, needs ${this.expandedLength}`);
  }
}

function setZ(p: Float64Array, vertex: number, count: number, z: number): void {
  for (let v = vertex; v < vertex + count; v++) p[3 * v + 2] = z;
}
