import type { ManifoldToplevel } from 'manifold-3d';
import { bootManifold } from './bootManifold';
import { handleExportRequest } from './exportJob';
import type { FromExportWorker, ToExportWorker } from './protocol';

/**
 * Module worker for the STL export (PLAN.md D37): boots manifold-3d once, on the first request, and answers every
 * request in order. The page stays responsive while a 50×50 union runs for seconds.
 */

let booting: Promise<ManifoldToplevel> | null = null;
let chain: Promise<void> = Promise.resolve();

const post = (message: FromExportWorker, transfer: Transferable[] = []): void => self.postMessage(message, { transfer });

async function answer(request: ToExportWorker): Promise<void> {
  let wasm: ManifoldToplevel;
  try {
    booting ??= bootManifold();
    wasm = await booting;
  } catch (error) {
    booting = null; // let a later request try again
    post({ t: 'stl', id: request.id, ok: false, error: `The geometry engine could not start: ${String(error)}`, diagnostics: '' });
    return;
  }
  const { reply, transfer } = handleExportRequest(wasm, request);
  post(reply, transfer);
}

// Attached before any await, so no message that arrives while the module evaluates is lost.
self.onmessage = (event: MessageEvent<ToExportWorker>) => {
  const request = event.data;
  chain = chain.then(() => answer(request));
};
