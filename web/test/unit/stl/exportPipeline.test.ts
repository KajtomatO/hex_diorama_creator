// The export worker's pipeline in Node (PLAN.md D37): request built from a project as plain data, handled by the
// same code the module worker runs, and the main-thread client with an in-process worker.
import type { ManifoldToplevel } from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkMesh, isPrintable } from '../../../src/core/geometry';
import { readBinaryStl } from '../../../src/core/io/stl';
import { DEFAULT_PARAMETERS } from '../../../src/core/model';
import { type ExportWorkerLike, StlExportClient } from '../../../src/workers/exportClient';
import { exportStl, handleExportRequest } from '../../../src/workers/exportJob';
import { type ExportStlRequest, type FromExportWorker, type ToExportWorker, exportStlRequest } from '../../../src/workers/protocol';
import { flat, loadManifold, mixed5x5 } from '../../fixtures/geometry/helpers';

let wasm: ManifoldToplevel;
beforeAll(async () => {
  wasm = await loadManifold();
});

/** Runs the worker's handler in this process; messages cross by structuredClone with transfer, as postMessage does. */
class InProcessWorker implements ExportWorkerLike {
  onmessage: ExportWorkerLike['onmessage'] = null;
  onerror: ExportWorkerLike['onerror'] = null;
  terminated = false;
  received: ToExportWorker[] = [];
  constructor(private readonly crash = false) {}
  postMessage(message: ToExportWorker, transfer: Transferable[]): void {
    const copy = structuredClone(message, { transfer });
    this.received.push(copy);
    setTimeout(() => {
      if (this.terminated) return;
      if (this.crash) {
        this.onerror?.({ message: 'boom' });
        return;
      }
      const { reply, transfer: back } = handleExportRequest(wasm, copy);
      const out = structuredClone(reply, { transfer: back }) as FromExportWorker;
      this.onmessage?.({ data: out });
    }, 0);
  }
  terminate(): void {
    this.terminated = true;
  }
}

describe('protocol', () => {
  it('a request carries plain copies of grid, parameters and levels', () => {
    const p = mixed5x5();
    const req = exportStlRequest(p, 7);
    expect(req).toMatchObject({ t: 'stl', id: 7, cols: 5, rows: 5, params: { ...DEFAULT_PARAMETERS } });
    expect(req.levels).toEqual(p.levels);
    expect(req.levels).not.toBe(p.levels);
    expect(Object.getPrototypeOf(req.params)).toBe(Object.prototype);
    const clone = structuredClone(req);
    expect(clone).toEqual(req);
  });
});

describe('handleExportRequest', () => {
  it('answers with the STL, transferred, and its figures', () => {
    const { reply, transfer } = handleExportRequest(wasm, exportStlRequest(mixed5x5(), 3));
    expect(reply.t).toBe('stl');
    expect(reply.id).toBe(3);
    if (!reply.ok) throw new Error(reply.error);
    expect(transfer).toEqual([reply.stl]);
    const back = readBinaryStl(reply.stl);
    expect(back.triangleCount).toBe(reply.triangles);
    expect(isPrintable(checkMesh(back.positions, back.triangles))).toBe(true);
    expect(reply.volumeMm3).toBeCloseTo(5752.5737, 2); // the Python app's mixed 5×5 volume (geometry.json)
    expect(reply.sizeMm[2]).toBeCloseTo(2 + 3 * 5.5, 5);
  });

  it('refuses malformed plain data with a message instead of throwing', () => {
    const bad: ExportStlRequest = { ...exportStlRequest(flat(2, 2), 1), levels: new Float64Array([0, 1, 2]) };
    const { reply, transfer } = handleExportRequest(wasm, bad);
    expect(reply).toMatchObject({ ok: false, id: 1 });
    expect(transfer).toEqual([]);
    const negative = { ...exportStlRequest(flat(1, 2), 2), levels: new Float64Array([0, -1]) };
    expect(handleExportRequest(wasm, negative).reply).toMatchObject({ ok: false });
    const params = { ...exportStlRequest(flat(1, 1), 3), params: { ...DEFAULT_PARAMETERS, groove_width_mm: 9 } };
    const r = handleExportRequest(wasm, params).reply;
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/groove_width_mm must be < hex_width_mm/);
    const grid = { ...exportStlRequest(flat(1, 1), 4), cols: 0, levels: new Float64Array(0) };
    expect(handleExportRequest(wasm, grid).reply.ok).toBe(false);
  });

  it('a single hex exports without a union', () => {
    const result = exportStl(wasm, flat(1, 1));
    expect(result).toMatchObject({ ok: true, triangles: 46 });
  });
});

describe('StlExportClient', () => {
  it('matches replies to requests and reuses one worker', async () => {
    const workers: InProcessWorker[] = [];
    const client = new StlExportClient(() => {
      const w = new InProcessWorker();
      workers.push(w);
      return w;
    });
    const p = flat(3, 3);
    const [a, b] = await Promise.all([client.export(p), client.export(mixed5x5())]);
    expect(workers).toHaveLength(1);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) {
      expect(a.sizeMm[2]).toBeCloseTo(2, 5);
      expect(b.sizeMm[2]).toBeCloseTo(18.5, 5);
    }
    // The project's own levels were copied, not transferred away.
    expect(p.levels.length).toBe(9);
    expect(workers[0].received.map((m) => m.id)).toEqual([1, 2]);
    expect(client.busy).toBe(0);
  });

  it('a crashed worker fails pending exports and the next export starts a fresh worker', async () => {
    let made = 0;
    const client = new StlExportClient(() => new InProcessWorker(made++ === 0));
    const failed = await client.export(flat(2, 2));
    expect(failed).toMatchObject({ ok: false, error: 'The export worker stopped: boom' });
    const next = await client.export(flat(2, 2));
    expect(next.ok).toBe(true);
    expect(made).toBe(2);
  });

  it('dispose fails pending exports', async () => {
    const client = new StlExportClient(() => new InProcessWorker());
    const pending = client.export(flat(2, 2));
    client.dispose();
    expect(await pending).toMatchObject({ ok: false, error: 'The export was cancelled.' });
  });
});
