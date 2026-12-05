import { cellOf, hexId as hexIdOf, type PaletteColor } from '../core/model';
import type { ClientPoint, ViewScene } from '../view/scene';
import type { Store } from './store';

/** A file the app handed to the user, as the test hooks recorded it. */
export interface RecordedDownload {
  readonly fileName: string;
  readonly mime: string;
  readonly bytes: Uint8Array;
}

/** The project as plain data, for assertions. */
export interface ProjectSnapshotData {
  name: string;
  cols: number;
  rows: number;
  levels: number[];
  faceRef: number[];
  wallRef: number[];
  grooveRef: number;
  grooveColorEnabled: boolean;
  grooveColorDepthMm: number;
  params: Record<string, number>;
  palette: { id: number; rgb: [number, number, number]; name: string; source: string; importIndex?: number }[];
}

/** What Playwright drives the app with, on `window.__hdc` when the page URL has `?test=1`. */
export interface TestHooks {
  readonly store: Store;
  /** Null where WebGL could not start. */
  readonly scene: ViewScene | null;
  /** The page point of hex (col, row)'s top centre, or null without a view or for a cell off the grid. */
  hexScreenPoint(col: number, row: number): ClientPoint | null;
  /** The hex (col, row) under a page point, or null. */
  pick(clientX: number, clientY: number): [number, number] | null;
  level(col: number, row: number): number;
  project(): ProjectSnapshotData;
  /** Selected cells, ascending by hex id. */
  selection(): [number, number][];
  dirty(): boolean;
  title(): string;
  status(): { hover: string; maxHeight: string; hexCount: string; dirty: string; note: string | null };
  messages(): { kind: string; title: string; lines: readonly string[] }[];
  downloads(): readonly RecordedDownload[];
  /** The last download decoded as text (projects, 3MF entries are binary). */
  lastDownloadText(): string | null;
  /** Frames the scene has drawn. */
  frames(): number;
  /** Resolves after the next two animation frames, when a requested render has happened. */
  nextFrame(): Promise<void>;
}

/** Installs the hooks on `window.__hdc` and returns them. `downloads` is the list the boot code records into. */
export function installTestHooks(store: Store, scene: ViewScene | null, downloads: RecordedDownload[]): TestHooks {
  const hooks: TestHooks = {
    store,
    scene,
    hexScreenPoint(col, row) {
      const p = store.project.value;
      if (!scene || !Number.isInteger(col) || !Number.isInteger(row) || col < 0 || row < 0 || col >= p.cols || row >= p.rows) return null;
      return scene.hexScreenPoint(hexIdOf(col, row, p.rows));
    },
    pick(clientX, clientY) {
      const id = scene?.pickAt(clientX, clientY) ?? null;
      return id === null ? null : (cellOf(id, store.project.value.rows) as [number, number]);
    },
    level: (col, row) => store.project.value.levelAt(col, row),
    project() {
      const p = store.project.value;
      return {
        name: p.name,
        cols: p.cols,
        rows: p.rows,
        levels: Array.from(p.levels),
        faceRef: Array.from(p.faceRef),
        wallRef: Array.from(p.wallRef),
        grooveRef: p.grooveRef,
        grooveColorEnabled: p.grooveColorEnabled,
        grooveColorDepthMm: p.grooveColorDepthMm,
        params: { ...p.params },
        palette: p.palette.colors.map((c: PaletteColor) => ({ id: c.id, rgb: [c.rgb[0], c.rgb[1], c.rgb[2]] as [number, number, number], name: c.name, source: c.source, ...(c.importIndex !== undefined ? { importIndex: c.importIndex } : {}) })),
      };
    },
    selection: () => store.selection.values().map((id) => cellOf(id, store.project.value.rows) as [number, number]),
    dirty: () => store.dirty.value,
    title: () => store.windowTitle.value,
    status: () => ({ hover: store.hoverText.value, maxHeight: store.maxHeightText.value, hexCount: store.hexCountText.value, dirty: store.dirtyText.value, note: store.statusNote.value }),
    messages: () => store.messages.value.map(({ kind, title, lines }) => ({ kind, title, lines })),
    downloads: () => downloads,
    lastDownloadText() {
      const last = downloads.at(-1);
      return last ? new TextDecoder().decode(last.bytes) : null;
    },
    frames: () => scene?.frames ?? 0,
    nextFrame: () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  };
  (window as unknown as { __hdc: TestHooks }).__hdc = hooks;
  return hooks;
}
