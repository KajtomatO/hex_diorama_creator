import { BufferAttribute, BufferGeometry, FrontSide, Mesh, MeshBasicMaterial } from 'three';
import { DISPLAY_TRIANGLES, DISPLAY_VERTS_PER_HEX, type DisplayMesh, EXPANDED_VERTS_PER_HEX } from '../core/geometry';

/** DESIGN.md §7.1 highlight colors. */
export const HOVER_COLOR = 0xffd000;
export const HOVER_OPACITY = 0.55;
export const SELECTION_COLOR = 0x22d3ee;
export const SELECTION_OPACITY = 0.45;

/**
 * A translucent copy of some hexes' triangles drawn over the model (§7.1): the hover and the selection highlight.
 * Depth-biased toward the camera with polygonOffset so it never z-fights the hex under it, writes no depth so the
 * two overlays blend, and is not pickable. The owner rebuilds it after every model change so it follows its hexes.
 */
export class HexOverlay {
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  private positions = new Float32Array(0);
  private hexes: readonly number[] = [];

  constructor(color: number, opacity: number, renderOrder: number) {
    const material = new MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      side: FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    });
    this.mesh = new Mesh(new BufferGeometry(), material);
    this.mesh.renderOrder = renderOrder;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    // Never in the way of a pick.
    this.mesh.raycast = () => {};
  }

  /** The hexes highlighted now. */
  get hexIds(): readonly number[] {
    return this.hexes;
  }

  /** Redraws the overlay over `hexIds` (ids past the mesh are skipped) from the display mesh's current vertices. */
  update(display: DisplayMesh, hexIds: readonly number[]): void {
    const ids = hexIds.filter((k) => Number.isInteger(k) && k >= 0 && k < display.hexCount);
    this.hexes = ids;
    if (ids.length === 0) {
      this.mesh.visible = false;
      return;
    }
    const floats = ids.length * EXPANDED_VERTS_PER_HEX * 3;
    let attribute = this.mesh.geometry.getAttribute('position') as BufferAttribute | undefined;
    if (this.positions.length < floats) {
      // Grow by doubling, so a selection that grows hex by hex reallocates rarely.
      this.positions = new Float32Array(Math.max(floats, this.positions.length * 2));
      attribute = new BufferAttribute(this.positions, 3);
      this.mesh.geometry.setAttribute('position', attribute);
    }
    writeHexTriangles(display, ids, this.positions);
    attribute!.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, ids.length * EXPANDED_VERTS_PER_HEX);
    this.mesh.visible = true;
  }

  clear(): void {
    this.hexes = [];
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Every triangle of each hex in `ids`, packed one hex after another (174 vertices each), from the indexed layout. */
export function writeHexTriangles(display: DisplayMesh, ids: readonly number[], out: Float32Array): void {
  const p = display.positions;
  let o = 0;
  for (const k of ids) {
    const base = k * DISPLAY_VERTS_PER_HEX;
    for (let i = 0; i < DISPLAY_TRIANGLES.length; i++) {
      const v = 3 * (base + DISPLAY_TRIANGLES[i]);
      out[o++] = p[v];
      out[o++] = p[v + 1];
      out[o++] = p[v + 2];
    }
  }
}
