import { type BufferGeometry, DoubleSide, type Ray, type Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { DISPLAY_TRIS_PER_HEX } from '../core/geometry';

/** DESIGN.md §7.2: a triangle maps to its hex by index, never by coordinate math. */
export function hexOfTriangle(faceIndex: number): number {
  return Math.floor(faceIndex / DISPLAY_TRIS_PER_HEX);
}

/** What a pick found: the hex, the triangle and the world point hit. */
export interface PickHit {
  readonly hexId: number;
  readonly faceIndex: number;
  readonly point: Vector3;
  readonly distance: number;
}

/**
 * Picking on the drawn geometry with a bounding volume hierarchy (PLAN.md D36). The BVH is built in indirect mode,
 * so the non-indexed geometry keeps its triangle order and a hit's faceIndex is the display triangle's own index
 * (58 per hex). Level edits move vertices without changing topology, so they only mark the tree for a refit,
 * which runs before the next pick; a new geometry (another project) drops it.
 */
export class HexPicker {
  private geometry: BufferGeometry | null = null;
  private bvh: MeshBVH | null = null;
  private stale = false;

  setGeometry(geometry: BufferGeometry | null): void {
    if (geometry === this.geometry) return;
    this.geometry = geometry;
    this.bvh = null;
    this.stale = false;
  }

  /** Positions changed (levels, parameters): refit before the next pick. */
  markMoved(): void {
    if (this.bvh) this.stale = true;
  }

  /** The nearest hit along a world-space ray (the mesh has no transform), or null for a miss. */
  pick(ray: Ray): PickHit | null {
    const bvh = this.tree();
    if (!bvh) return null;
    const hit = bvh.raycastFirst(ray, DoubleSide);
    if (!hit || hit.faceIndex === undefined || hit.faceIndex === null) return null;
    return { hexId: hexOfTriangle(hit.faceIndex), faceIndex: hit.faceIndex, point: hit.point, distance: hit.distance };
  }

  private tree(): MeshBVH | null {
    if (!this.geometry) return null;
    if (!this.bvh) {
      this.bvh = new MeshBVH(this.geometry, { indirect: true });
      this.stale = false;
    } else if (this.stale) {
      this.bvh.refit();
      this.stale = false;
    }
    return this.bvh;
  }
}
