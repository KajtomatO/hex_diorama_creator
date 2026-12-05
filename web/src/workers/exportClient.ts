import type { GeometrySource } from '../core/geometry';
import { type ExportStlResult, type FromExportWorker, type ToExportWorker, exportStlRequest } from './protocol';

/** The part of a Worker the client uses, so tests can supply one that runs in the same process. */
export interface ExportWorkerLike {
  onmessage: ((event: { data: FromExportWorker }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  postMessage(message: ToExportWorker, transfer: Transferable[]): void;
  terminate(): void;
}

/** The real module worker; Vite bundles export.worker.ts from this `new URL(…, import.meta.url)` pattern. */
export function spawnExportWorker(): ExportWorkerLike {
  return new Worker(new URL('./export.worker.ts', import.meta.url), { type: 'module' }) as unknown as ExportWorkerLike;
}

/**
 * Main-thread side of the STL export: one long-lived worker (so manifold boots once), requests matched to replies
 * by id. A worker crash fails every pending export and the next export starts a fresh worker.
 */
export class StlExportClient {
  private worker: ExportWorkerLike | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, (result: ExportStlResult) => void>();

  constructor(private readonly spawn: () => ExportWorkerLike = spawnExportWorker) {}

  /** Exports `source` (a Project fits): resolves with the STL bytes or the failure, never rejects. */
  export(source: GeometrySource): Promise<ExportStlResult> {
    const request = exportStlRequest(source, this.nextId++);
    const worker = this.ensureWorker();
    return new Promise((resolve) => {
      this.pending.set(request.id, resolve);
      worker.postMessage(request, [request.levels.buffer]);
    });
  }

  /** Number of exports still waiting for the worker. */
  get busy(): number {
    return this.pending.size;
  }

  /** Stops the worker; pending exports fail. */
  dispose(): void {
    this.fail('The export was cancelled.');
  }

  private ensureWorker(): ExportWorkerLike {
    if (this.worker) return this.worker;
    const worker = this.spawn();
    worker.onmessage = (event) => {
      const { t: _t, id, ...result } = event.data;
      const resolve = this.pending.get(id);
      if (!resolve) return;
      this.pending.delete(id);
      resolve(result as ExportStlResult);
    };
    worker.onerror = (event) => {
      const message = event && typeof event === 'object' && 'message' in event ? String((event as { message: unknown }).message) : 'unknown error';
      this.fail(`The export worker stopped: ${message}`);
    };
    this.worker = worker;
    return worker;
  }

  private fail(error: string): void {
    this.worker?.terminate();
    this.worker = null;
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const resolve of waiting) resolve({ ok: false, error, diagnostics: '' });
  }
}
