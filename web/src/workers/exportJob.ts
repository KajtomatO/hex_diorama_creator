import type { ManifoldToplevel } from 'manifold-3d';
import { type ExportMesh, GeometryError, type GeometrySource, checkGeometrySource, checkMesh, isPrintable, meshDiagnostics, sizeOf, unionExport } from '../core/geometry';
import { writeBinaryStl } from '../core/io/stl';
import { ValidationError } from '../core/model';
import type { ExportStlResult, ExportStlRequest, ExportStlReply } from './protocol';

/**
 * The STL export pipeline of DESIGN.md §10, run inside export.worker.ts and, unchanged, in Vitest: union, drop to
 * the plate, check (edge pairs + Manifold's status, PLAN.md D37), and only then write the binary STL.
 */

const now = (): number => (typeof performance === 'undefined' ? Date.now() : performance.now());

/** Steps 2–4 for an already fused mesh: check it, and write the STL only when it is watertight and consistently wound. */
export function stlFromExportMesh(mesh: ExportMesh, started = now()): ExportStlResult {
  if (mesh.status !== 'NoError') {
    return { ok: false, error: `The union failed (${mesh.status}), so no STL was written.`, diagnostics: `manifold_status=${mesh.status}` };
  }
  const report = checkMesh(mesh.positions, mesh.triangles);
  if (!isPrintable(report)) {
    return { ok: false, error: 'The fused mesh is not a watertight, consistently wound solid, so no STL was written.', diagnostics: meshDiagnostics(report) };
  }
  const stl = writeBinaryStl(mesh.positions, mesh.triangles);
  return { ok: true, stl, triangles: report.triangleCount, volumeMm3: report.volume, sizeMm: sizeOf(report.bounds), elapsedMs: now() - started };
}

/** The whole export for a project (or any geometry source), in this thread. Never throws for bad input or geometry. */
export function exportStl(wasm: ManifoldToplevel, source: GeometrySource): ExportStlResult {
  const started = now();
  try {
    checkGeometrySource(source);
    return stlFromExportMesh(unionExport(wasm, source), started);
  } catch (error) {
    if (error instanceof GeometryError) return { ok: false, error: `Cannot export STL: ${error.message}`, diagnostics: error.diagnostics };
    if (error instanceof ValidationError) return { ok: false, error: `Cannot export STL: ${error.message}`, diagnostics: '' };
    return { ok: false, error: `Cannot export STL: ${error instanceof Error ? error.message : String(error)}`, diagnostics: '' };
  }
}

/** Answers one request: the reply and what to transfer with it. */
export function handleExportRequest(wasm: ManifoldToplevel, request: ExportStlRequest): { reply: ExportStlReply; transfer: ArrayBuffer[] } {
  const result = exportStl(wasm, request);
  return { reply: { ...result, t: 'stl', id: request.id }, transfer: result.ok ? [result.stl] : [] };
}
