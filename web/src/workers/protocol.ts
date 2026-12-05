import type { GeometrySource } from '../core/geometry';
import type { Parameters } from '../core/model';

/**
 * Messages between the main thread and export.worker.ts (PLAN.md D37). The project crosses as plain data: the STL
 * needs only the grid, the parameters and the levels, so colors and the palette never leave the main thread.
 */

/** Ask for a binary STL of the fused export mesh. `levels` is a copy the caller may transfer. */
export interface ExportStlRequest {
  readonly t: 'stl';
  readonly id: number;
  readonly cols: number;
  readonly rows: number;
  readonly params: Parameters;
  readonly levels: Float64Array;
}

/** A written STL and the figures the export summary reports (§10 step 4). */
export interface ExportStlSuccess {
  readonly ok: true;
  /** Binary STL bytes, transferred. */
  readonly stl: ArrayBuffer;
  readonly triangles: number;
  readonly volumeMm3: number;
  /** Bounding-box extents x, y, z in mm. */
  readonly sizeMm: readonly [number, number, number];
  /** Time spent on union, check and writing, in ms. */
  readonly elapsedMs: number;
}

/** No STL: the union failed, or its result did not pass the check, which an STL is never written without (§10). */
export interface ExportStlFailure {
  readonly ok: false;
  readonly error: string;
  /** The mesh report (watertight, winding, open edges, bodies, Euler number) or Manifold's status; may be empty. */
  readonly diagnostics: string;
}

export type ExportStlResult = ExportStlSuccess | ExportStlFailure;

export type ExportStlReply = ExportStlResult & { readonly t: 'stl'; readonly id: number };

/** Messages main → worker. */
export type ToExportWorker = ExportStlRequest;
/** Messages worker → main. */
export type FromExportWorker = ExportStlReply;

/** The request for `source` (a Project fits), with copies of its parameters and levels so the levels can be transferred. */
export function exportStlRequest(source: GeometrySource, id: number): ExportStlRequest {
  return {
    t: 'stl',
    id,
    cols: source.cols,
    rows: source.rows,
    params: { ...source.params },
    levels: Float64Array.from(source.levels),
  };
}
