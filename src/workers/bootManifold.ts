import Module, { type ManifoldToplevel } from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';

/**
 * Loads manifold-3d in the browser. Vite's `?url` import gives the hashed URL of the .wasm file it copies into the
 * build, and `locateFile` hands that to the emscripten glue, which would otherwise look next to the bundled script.
 * Node tests do not come here: they call `Module()` directly, which finds the .wasm in node_modules.
 */
export async function bootManifold(): Promise<ManifoldToplevel> {
  const api = await Module({ locateFile: () => wasmUrl });
  api.setup();
  return api;
}
