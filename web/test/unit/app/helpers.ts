import { readFileSync } from 'node:fs';
import type { GeometrySource } from '../../../src/core/geometry';
import { MemoryStorage } from '../../../src/app/storage';
import { type FileLike, Store, type StoreDeps, type StlExporter, type Timers } from '../../../src/app/store';
import type { ExportStlResult } from '../../../src/workers/protocol';

/** Timers the test runs by hand: `run()` fires everything due, `advance(ms)` moves the clock. */
export class FakeTimers implements Timers {
  now = 0;
  private next = 1;
  private readonly pending = new Map<number, { at: number; callback: () => void }>();

  set(callback: () => void, ms: number): unknown {
    const id = this.next++;
    this.pending.set(id, { at: this.now + ms, callback });
    return id;
  }

  clear(handle: unknown): void {
    this.pending.delete(handle as number);
  }

  advance(ms: number): void {
    this.now += ms;
    for (const [id, t] of [...this.pending].sort((a, b) => a[1].at - b[1].at)) {
      if (t.at > this.now) continue;
      this.pending.delete(id);
      t.callback();
    }
  }

  get size(): number {
    return this.pending.size;
  }
}

/** An exporter that answers from a function and records what it was asked. */
export class FakeExporter implements StlExporter {
  readonly calls: { cols: number; rows: number; levels: number[] }[] = [];
  constructor(private readonly answer: (source: GeometrySource) => ExportStlResult | Promise<ExportStlResult>) {}
  async export(source: GeometrySource): Promise<ExportStlResult> {
    this.calls.push({ cols: source.cols, rows: source.rows, levels: Array.from(source.levels) });
    return this.answer(source);
  }
}

export interface Download {
  fileName: string;
  mime: string | undefined;
  bytes: Uint8Array;
}

export interface Harness {
  store: Store;
  storage: MemoryStorage;
  timers: FakeTimers;
  downloads: Download[];
  text(i?: number): string;
}

/** A store on memory storage, fake timers and a recording download. */
export function makeStore(deps: Partial<StoreDeps> = {}, storage = new MemoryStorage()): Harness {
  const timers = new FakeTimers();
  const downloads: Download[] = [];
  const store = new Store({
    storage,
    timers,
    now: () => new Date(Date.UTC(2026, 11, 5, 12, 0, 0)),
    save: (fileName, bytes, mime) => downloads.push({ fileName, mime, bytes: bytes.slice() }),
    ...deps,
  });
  return {
    store,
    storage,
    timers,
    downloads,
    text: (i = downloads.length - 1) => new TextDecoder().decode(downloads[i].bytes),
  };
}

export function fileOf(name: string, content: string | Uint8Array): FileLike {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
  return { name, arrayBuffer: async () => bytes.slice().buffer };
}

/** A file from files-for-tests/ at the repo root (PrusaSlicer projects the Python app imported colors from). */
export function testFile(name: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`../../../../files-for-tests/${name}`, import.meta.url)));
}

export const appFixture = JSON.parse(readFileSync(new URL('fixtures/app.json', import.meta.url), 'utf8')) as {
  stl: { cols: number; rows: number; levels: [number, number, number][]; params: Record<string, number>; triangles: number; volume: number; size: [number, number, number]; text: string }[];
  titles: { name: string; dirty: boolean; file: string | null; title: string }[];
};

/** Answers the next unsaved-changes question once the store asks it. */
export async function answerUnsavedSoon(store: Store, choice: 'save' | 'discard' | 'cancel'): Promise<void> {
  await Promise.resolve();
  store.answerUnsaved(choice);
}
