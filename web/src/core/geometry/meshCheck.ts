import { type Bounds, boundsOf } from './bounds';

/**
 * Printability check of an indexed triangle mesh (DESIGN.md §10, PLAN.md D37), the port of trimesh's checks behind
 * the Python app's `mesh_diagnostics`. Vertices are first welded by exact position, so a triangle soup (an STL read
 * back) and an indexed mesh give the same answer.
 *
 * - watertight: every undirected edge is used by exactly two triangles;
 * - winding consistent: every edge used twice is used once in each direction (no edge used more than twice);
 * - bodies: connected components of the welded vertices;
 * - Euler number: V − E + F over welded vertices and unique edges.
 */
export interface MeshReport {
  /** Welded vertices that some triangle uses. */
  readonly vertexCount: number;
  readonly triangleCount: number;
  /** Unique undirected edges. */
  readonly edgeCount: number;
  readonly watertight: boolean;
  readonly windingConsistent: boolean;
  /** Edges used by exactly one triangle. */
  readonly openEdges: number;
  /** Edges used by more than two triangles. */
  readonly overusedEdges: number;
  readonly bodies: number;
  readonly eulerNumber: number;
  /** Signed volume in mm³ (positive for outward normals). */
  readonly volume: number;
  readonly bounds: Bounds;
}

/** Maps every vertex to a canonical index shared by all vertices at exactly the same position. */
export function weldByPosition(positions: ArrayLike<number>): { map: Uint32Array; count: number } {
  const n = Math.floor(positions.length / 3);
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  order.sort((i, j) => positions[3 * i] - positions[3 * j] || positions[3 * i + 1] - positions[3 * j + 1] || positions[3 * i + 2] - positions[3 * j + 2]);
  const map = new Uint32Array(n);
  let count = 0;
  for (let k = 0; k < n; k++) {
    const i = order[k];
    if (k > 0) {
      const j = order[k - 1];
      if (positions[3 * i] === positions[3 * j] && positions[3 * i + 1] === positions[3 * j + 1] && positions[3 * i + 2] === positions[3 * j + 2]) {
        map[i] = map[j];
        continue;
      }
    }
    map[i] = count++;
  }
  return { map, count };
}

/** Signed volume of a closed, outward-wound mesh: Σ a · (b × c) / 6. */
export function signedVolume(positions: ArrayLike<number>, triangles: ArrayLike<number>): number {
  let six = 0;
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    const a = 3 * triangles[t];
    const b = 3 * triangles[t + 1];
    const c = 3 * triangles[t + 2];
    const ax = positions[a], ay = positions[a + 1], az = positions[a + 2];
    const bx = positions[b], by = positions[b + 1], bz = positions[b + 2];
    const cx = positions[c], cy = positions[c + 1], cz = positions[c + 2];
    six += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  return six / 6;
}

export function checkMesh(positions: ArrayLike<number>, triangles: ArrayLike<number>): MeshReport {
  const { map, count: weldedCount } = weldByPosition(positions);
  const triCount = Math.floor(triangles.length / 3);

  // Undirected edge → slot; per slot: how many uses, and how many run from the lower to the higher index.
  const slots = new Map<number, number>();
  const uses = new Uint32Array(3 * triCount);
  const forward = new Uint32Array(3 * triCount);
  let edgeCount = 0;
  const used = new Uint8Array(weldedCount);
  const parent = new Uint32Array(weldedCount);
  for (let i = 0; i < weldedCount; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };

  for (let t = 0; t < triCount; t++) {
    for (let e = 0; e < 3; e++) {
      const a = map[triangles[3 * t + e]];
      const b = map[triangles[3 * t + ((e + 1) % 3)]];
      used[a] = 1;
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      const key = lo * weldedCount + hi;
      let slot = slots.get(key);
      if (slot === undefined) {
        slot = edgeCount++;
        slots.set(key, slot);
      }
      uses[slot]++;
      if (a < b) forward[slot]++;
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[ra] = rb;
    }
  }

  let openEdges = 0;
  let overusedEdges = 0;
  let misWound = 0;
  for (let s = 0; s < edgeCount; s++) {
    if (uses[s] === 1) openEdges++;
    else if (uses[s] > 2) overusedEdges++;
    else if (forward[s] !== 1) misWound++;
  }
  let vertexCount = 0;
  let bodies = 0;
  for (let v = 0; v < weldedCount; v++) {
    if (!used[v]) continue;
    vertexCount++;
    if (find(v) === v) bodies++;
  }

  return {
    vertexCount,
    triangleCount: triCount,
    edgeCount,
    watertight: triCount > 0 && openEdges === 0 && overusedEdges === 0,
    windingConsistent: triCount > 0 && misWound === 0 && overusedEdges === 0,
    openEdges,
    overusedEdges,
    bodies,
    eulerNumber: vertexCount - edgeCount + triCount,
    volume: signedVolume(positions, triangles),
    bounds: boundsOf(positions),
  };
}

/** Watertight and winding-consistent: the only meshes an STL is ever written from (§10). */
export function isPrintable(report: MeshReport): boolean {
  return report.watertight && report.windingConsistent;
}

/** One-line summary for error messages, as the Python app's `mesh_diagnostics`. */
export function meshDiagnostics(report: MeshReport): string {
  return (
    `watertight=${report.watertight}, winding_consistent=${report.windingConsistent}, ` +
    `open_edges=${report.openEdges}, bodies=${report.bodies}, euler_number=${report.eulerNumber}`
  );
}
