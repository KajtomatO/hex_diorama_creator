import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import { GeometryError } from './errors';
import { allCellCenters, capZ } from './hexmath';
import { EXPORT_TRIANGLES, EXPORT_VERTS_PER_HEX, type IndexedSolid, cornerRings, writeExportHex } from './solids';
import type { GeometrySource } from './source';

/**
 * The export mesh of DESIGN.md §5.6: every hex's closed 25-vertex solid (§5.4) fused by a boolean union in
 * manifold-3d (PLAN.md D37), then translated so min Z = 0. Checking the result is the caller's job (meshCheck).
 */

/** Every hex's export solid, in hex-id order: hex `k` owns vertices `[25k, 25k+25)` (x, y, z interleaved). */
export interface ExportSolids {
  readonly count: number;
  readonly vertices: Float64Array;
}

export function buildExportSolids(src: GeometrySource): ExportSolids {
  const n = src.cols * src.rows;
  const { params, levels } = src;
  const rings = cornerRings(params);
  const centers = allCellCenters(params, src.cols, src.rows);
  const vertices = new Float64Array(n * EXPORT_VERTS_PER_HEX * 3);
  for (let k = 0; k < n; k++) {
    const zTop = capZ(params, levels[k]);
    writeExportHex(vertices, k * EXPORT_VERTS_PER_HEX, centers[2 * k], centers[2 * k + 1], zTop, zTop - params.groove_depth_mm, rings);
  }
  return { count: n, vertices };
}

/** Hex `k`'s solid on its own (a copy), with the shared §5.4 triangle table. */
export function exportSolid(solids: ExportSolids, k: number): IndexedSolid {
  if (!Number.isInteger(k) || k < 0 || k >= solids.count) throw new RangeError(`hex id ${k} out of range 0..${solids.count - 1}`);
  const span = EXPORT_VERTS_PER_HEX * 3;
  return { vertices: solids.vertices.slice(k * span, (k + 1) * span), triangles: Uint32Array.from(EXPORT_TRIANGLES) };
}

/** The fused export mesh, resting on the plate. */
export interface ExportMesh {
  /** x, y, z interleaved, in double precision (the union itself runs in manifold's 32-bit floats). */
  readonly positions: Float64Array;
  /** 3 vertex indices per triangle, counter-clockwise seen from outside. */
  readonly triangles: Uint32Array;
  /** Manifold's status of the union ('NoError' when it succeeded; also for the single hex, which skips it). */
  readonly status: string;
}

/**
 * Unions all export solids with manifold-3d's batch union. A single-hex project skips the union (§5.6). Throws
 * GeometryError when Manifold reports a failed status; frees every WASM object it made, whatever happens.
 */
export function unionExport(wasm: ManifoldToplevel, src: GeometrySource): ExportMesh {
  const solids = buildExportSolids(src);
  let positions: Float64Array;
  let triangles: Uint32Array;
  let status = 'NoError';
  if (solids.count === 1) {
    positions = solids.vertices;
    triangles = Uint32Array.from(EXPORT_TRIANGLES);
  } else {
    const made: Manifold[] = [];
    try {
      const triVerts = Uint32Array.from(EXPORT_TRIANGLES);
      const span = EXPORT_VERTS_PER_HEX * 3;
      for (let k = 0; k < solids.count; k++) {
        const vertProperties = Float32Array.from(solids.vertices.subarray(k * span, (k + 1) * span));
        const part = wasm.Manifold.ofMesh(new wasm.Mesh({ numProp: 3, vertProperties, triVerts }));
        made.push(part);
        const partStatus = part.status();
        if (partStatus !== 'NoError') throw new GeometryError(`hex ${k} is not a valid solid: ${partStatus}`, `manifold_status=${partStatus}`);
      }
      const fused = wasm.Manifold.union(made);
      made.push(fused);
      status = fused.status();
      if (status !== 'NoError') throw new GeometryError(`the union failed: ${status}`, `manifold_status=${status}`);
      const mesh = fused.getMesh();
      const stride = mesh.numProp;
      const nv = mesh.vertProperties.length / stride;
      positions = new Float64Array(3 * nv);
      for (let v = 0; v < nv; v++) {
        positions[3 * v] = mesh.vertProperties[stride * v];
        positions[3 * v + 1] = mesh.vertProperties[stride * v + 1];
        positions[3 * v + 2] = mesh.vertProperties[stride * v + 2];
      }
      triangles = Uint32Array.from(mesh.triVerts);
    } finally {
      for (const m of made) m.delete();
    }
  }
  dropToPlate(positions);
  return { positions, triangles, status };
}

/** Translates interleaved positions so their lowest Z is exactly 0 (§10: the model sits on the plate). */
export function dropToPlate(positions: Float64Array): void {
  let minZ = Infinity;
  for (let i = 2; i < positions.length; i += 3) if (positions[i] < minZ) minZ = positions[i];
  if (minZ !== 0 && Number.isFinite(minZ)) for (let i = 2; i < positions.length; i += 3) positions[i] -= minZ;
}
