import { describe, expect, it } from 'vitest';
import { buildProject } from '../../../src/app/store';
import { FakeExporter, makeStore } from './helpers';

/** Store.lastExport: the Export panel's card shows the outcome of the last export of the project on screen. */
describe('Store.lastExport', () => {
  const ok = new FakeExporter(() => ({ ok: true, stl: new ArrayBuffer(84), triangles: 0, volumeMm3: 12.5, sizeMm: [1, 2, 3], elapsedMs: 1 }));

  it('is null until an export runs', () => {
    const { store } = makeStore({ exporter: ok });
    expect(store.lastExport.value).toBeNull();
  });

  it('holds the STL summary, which is also queued as a message with the same id', async () => {
    const { store } = makeStore({ exporter: ok });
    expect(await store.exportStl()).toBe(true);
    const last = store.lastExport.value!;
    expect(last.title).toBe('Export complete');
    expect(last.lines[0]).toBe('Wrote Untitled.stl');
    expect(store.messages.value.map((m) => m.id)).toContain(last.id);
  });

  it('holds a failure too, and dismissing the message keeps the card', async () => {
    const failing = new FakeExporter(() => ({ ok: false, error: 'The union failed.', diagnostics: 'watertight=false' }));
    const { store } = makeStore({ exporter: failing });
    expect(await store.exportStl()).toBe(false);
    const last = store.lastExport.value!;
    expect(last.kind).toBe('error');
    expect(last.lines).toContain('Mesh check: watertight=false');
    store.dismissMessage(last.id);
    expect(store.lastExport.value).toBe(last);
  });

  it('holds the 3MF summary', async () => {
    const { store } = makeStore();
    expect(await store.export3mf()).toBe(true);
    expect(store.lastExport.value!.lines[0]).toBe('Wrote Untitled.3mf');
  });

  it('an STL export that finishes after a New or Open still downloads and reports, but leaves the new card empty', async () => {
    let finish!: () => void;
    const slow = new FakeExporter(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ ok: true, stl: new ArrayBuffer(84), triangles: 0, volumeMm3: 12.5, sizeMm: [1, 2, 3], elapsedMs: 1 });
        }),
    );
    const { store, downloads } = makeStore({ exporter: slow });
    store.replaceProject(buildProject({ name: 'Old', cols: 2, rows: 2 }), null);
    const running = store.exportStl();
    await Promise.resolve();
    store.replaceProject(buildProject({ name: 'Fresh', cols: 3, rows: 3 }), null);
    finish();
    expect(await running).toBe(true);
    expect(downloads.map((d) => d.fileName)).toEqual(['Old.stl']);
    expect(store.messages.value.at(-1)!.lines[0]).toBe('Wrote Old.stl');
    expect(store.lastExport.value).toBeNull();
  });

  it('a 3MF export that finishes after a New or Open leaves the new card empty too', async () => {
    const { store, downloads } = makeStore();
    store.replaceProject(buildProject({ name: 'Old', cols: 2, rows: 2 }), null);
    const running = store.export3mf();
    store.replaceProject(buildProject({ name: 'Fresh', cols: 3, rows: 3 }), null);
    expect(await running).toBe(true);
    expect(downloads.map((d) => d.fileName)).toEqual(['Old.3mf']);
    expect(store.lastExport.value).toBeNull();
  });

  it('is cleared when the project is replaced', async () => {
    const { store } = makeStore({ exporter: ok });
    await store.exportStl();
    store.replaceProject(buildProject({ cols: 2, rows: 2 }), null);
    expect(store.lastExport.value).toBeNull();
  });
});
