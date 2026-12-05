import type { FullConfig } from '@playwright/test';

/**
 * Warms the development server before the first test. Vite only finds manifold-3d when it first transforms the
 * export worker's code, and once it has bundled the package it reloads every open page: on a cold server
 * (a fresh clone, or CI) that would be the page of whichever test exports first. Transforming the worker's
 * import of manifold-3d here, and fetching the bundled package, lets Vite do that with no page open.
 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  const dev = config.projects.find((p) => p.name === 'dev')?.use.baseURL;
  if (!dev) return;
  const boot = await fetch(new URL('/src/workers/bootManifold.ts', dev));
  if (!boot.ok) throw new Error(`The development server did not serve the worker's code: ${boot.status}`);
  for (const [, path] of (await boot.text()).matchAll(/from\s+["']([^"']*manifold-3d[^"']*)["']/g)) {
    const dep = await fetch(new URL(path, dev));
    if (!dep.ok) throw new Error(`The development server did not bundle ${path}: ${dep.status}`);
    await dep.arrayBuffer();
  }
}
