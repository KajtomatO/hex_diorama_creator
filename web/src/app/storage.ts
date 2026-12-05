/**
 * What the app keeps in browser storage (PLAN.md D30, D31; DESIGN.md §8.8): the theme, the panel layout, the
 * autosave and the recent projects. localStorage can be missing or throw (a private window, storage blocked, the
 * quota full); every read then falls back to the default and every write reports failure instead of throwing,
 * so the app runs the same, only without memory between visits.
 */

/** The part of `Storage` the app uses, so tests can pass a {@link MemoryStorage}. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type Theme = 'dark' | 'light';

/** Read by the inline script in index.html before the first paint, so keep the two in step. */
export const THEME_KEY = 'hdc-theme';
export const LAYOUT_KEY = 'hdc-layout';
export const AUTOSAVE_KEY = 'hdc-autosave';
export const RECENT_KEY = 'hdc-recent';

/** Recent projects kept (§8.8, D31). */
export const MAX_RECENT = 8;

/** Which sidebar panels show (§8.1: the three panels can be shown and hidden) and whether the sidebar is folded. */
export interface Layout {
  readonly panels: { readonly tools: boolean; readonly colors: boolean; readonly settings: boolean };
  readonly sidebarCollapsed: boolean;
}

export const DEFAULT_LAYOUT: Layout = Object.freeze({
  panels: Object.freeze({ tools: true, colors: true, settings: true }),
  sidebarCollapsed: false,
});

/** The last state of the project on screen (D30): compact `.hexdio` text plus what the session knew about it. */
export interface Autosave {
  /** The project as compact `.hexdio` JSON. */
  readonly json: string;
  /** The file it was opened from or saved as, or null for a project never saved. */
  readonly fileName: string | null;
  /** Whether it held changes not saved to that file, so a restored project still says "Modified". */
  readonly dirty: boolean;
  /** ISO time of the autosave. */
  readonly savedAt: string;
}

/** One entry of "Recent projects" (D31): a snapshot, as a browser cannot reopen a file by its path. */
export interface RecentProject {
  readonly fileName: string;
  readonly projectName: string;
  /** ISO time it was opened or saved. */
  readonly savedAt: string;
  /** The project as compact `.hexdio` JSON. */
  readonly json: string;
}

/** A storage that lives as long as the page: the fallback where localStorage is blocked, and the tests' backing. */
export class MemoryStorage implements KeyValueStorage {
  private readonly items = new Map<string, string>();
  /** Writes longer than this many characters in total throw, as a full quota does; Infinity by default. */
  quota = Infinity;

  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    let total = value.length;
    for (const [k, v] of this.items) if (k !== key) total += v.length;
    if (total > this.quota) throw new Error('QuotaExceededError');
    this.items.set(key, value);
  }

  removeItem(key: string): void {
    this.items.delete(key);
  }

  get size(): number {
    return this.items.size;
  }
}

/** The page's localStorage, or null where touching it throws (storage blocked). */
export function browserStorage(): KeyValueStorage | null {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return null;
    // Reading proves access; some browsers throw only on the first real use.
    storage.getItem(THEME_KEY);
    return storage;
  } catch {
    return null;
  }
}

/** Typed, never-throwing access to the app's keys. A null backing reads defaults and writes nothing. */
export class AppStorage {
  constructor(private readonly backing: KeyValueStorage | null) {}

  /** False where there is no storage to write to: nothing outlives the page. */
  get available(): boolean {
    return this.backing !== null;
  }

  readTheme(): Theme {
    return this.read(THEME_KEY) === 'light' ? 'light' : 'dark';
  }

  writeTheme(theme: Theme): boolean {
    return this.write(THEME_KEY, theme);
  }

  readLayout(): Layout {
    const value = this.readJson(LAYOUT_KEY);
    if (!isRecord(value)) return DEFAULT_LAYOUT;
    const panels = isRecord(value.panels) ? value.panels : {};
    const flag = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
    return {
      panels: {
        tools: flag(panels.tools, true),
        colors: flag(panels.colors, true),
        settings: flag(panels.settings, true),
      },
      sidebarCollapsed: flag(value.sidebarCollapsed, false),
    };
  }

  writeLayout(layout: Layout): boolean {
    return this.write(LAYOUT_KEY, JSON.stringify(layout));
  }

  readAutosave(): Autosave | null {
    const value = this.readJson(AUTOSAVE_KEY);
    if (!isRecord(value) || typeof value.json !== 'string' || value.json === '') return null;
    return {
      json: value.json,
      fileName: typeof value.fileName === 'string' && value.fileName !== '' ? value.fileName : null,
      dirty: value.dirty === true,
      savedAt: typeof value.savedAt === 'string' ? value.savedAt : '',
    };
  }

  writeAutosave(autosave: Autosave): boolean {
    return this.write(AUTOSAVE_KEY, JSON.stringify(autosave));
  }

  clearAutosave(): void {
    this.remove(AUTOSAVE_KEY);
  }

  /** Most recent first; malformed entries are skipped. */
  readRecent(): RecentProject[] {
    const value = this.readJson(RECENT_KEY);
    if (!Array.isArray(value)) return [];
    const out: RecentProject[] = [];
    for (const e of value) {
      if (!isRecord(e) || typeof e.fileName !== 'string' || e.fileName === '' || typeof e.json !== 'string') continue;
      if (out.some((o) => o.fileName === e.fileName)) continue;
      out.push({
        fileName: e.fileName,
        projectName: typeof e.projectName === 'string' ? e.projectName : '',
        savedAt: typeof e.savedAt === 'string' ? e.savedAt : '',
        json: e.json,
      });
    }
    return out.slice(0, MAX_RECENT);
  }

  /**
   * Puts `entry` first, dropping an older entry with the same file name and anything past {@link MAX_RECENT}.
   * When the quota is full the oldest entries go until the list fits; returns the list as stored (or as it would
   * have been, where nothing can be stored).
   */
  addRecent(entry: RecentProject): RecentProject[] {
    const list = [entry, ...this.readRecent().filter((e) => e.fileName !== entry.fileName)].slice(0, MAX_RECENT);
    return this.writeRecent(list);
  }

  /** Drops the entry with this file name; returns the remaining list. */
  removeRecent(fileName: string): RecentProject[] {
    return this.writeRecent(this.readRecent().filter((e) => e.fileName !== fileName));
  }

  /** Stores `list` as the whole of Recent projects (trimmed to fit, as {@link addRecent}); returns it as stored. */
  setRecent(list: readonly RecentProject[]): RecentProject[] {
    return this.writeRecent(list.slice(0, MAX_RECENT));
  }

  private writeRecent(list: RecentProject[]): RecentProject[] {
    if (this.backing === null) return list;
    for (let n = list.length; n >= 0; n--) {
      if (this.write(RECENT_KEY, JSON.stringify(list.slice(0, n)))) return list.slice(0, n);
    }
    return [];
  }

  private read(key: string): string | null {
    try {
      return this.backing?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  private readJson(key: string): unknown {
    const text = this.read(key);
    if (text === null) return null;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  }

  private write(key: string, value: string): boolean {
    if (this.backing === null) return false;
    try {
      this.backing.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }

  private remove(key: string): void {
    try {
      this.backing?.removeItem(key);
    } catch {
      // Nothing to do: the entry stays, and the next write replaces it.
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
