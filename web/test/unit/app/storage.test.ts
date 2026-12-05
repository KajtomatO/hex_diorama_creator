// Browser storage (PLAN.md D30, D31; DESIGN.md §8.8): typed, never throwing, falling back to defaults.
import { describe, expect, it } from 'vitest';
import { AUTOSAVE_KEY, AppStorage, DEFAULT_LAYOUT, LAYOUT_KEY, MAX_RECENT, MemoryStorage, RECENT_KEY, THEME_KEY, type KeyValueStorage, type RecentProject } from '../../../src/app/storage';

const entry = (fileName: string, json = '{}'): RecentProject => ({ fileName, projectName: fileName.replace('.hexdio', ''), savedAt: '2026-12-05T12:00:00.000Z', json });

/** A storage where every access throws, as a blocked one does. */
const throwing: KeyValueStorage = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('SecurityError');
  },
  removeItem: () => {
    throw new Error('SecurityError');
  },
};

describe('theme', () => {
  it('defaults to dark and round-trips under the key index.html reads', () => {
    const backing = new MemoryStorage();
    const s = new AppStorage(backing);
    expect(s.readTheme()).toBe('dark');
    expect(s.writeTheme('light')).toBe(true);
    expect(backing.getItem(THEME_KEY)).toBe('light');
    expect(s.readTheme()).toBe('light');
    expect(THEME_KEY).toBe('hdc-theme');
  });
});

describe('layout', () => {
  it('defaults to every panel shown, and keeps what was written', () => {
    const s = new AppStorage(new MemoryStorage());
    expect(s.readLayout()).toEqual(DEFAULT_LAYOUT);
    const layout = { panels: { tools: true, colors: false, settings: true }, sidebarCollapsed: true };
    s.writeLayout(layout);
    expect(s.readLayout()).toEqual(layout);
  });

  it('fills malformed fields with the defaults', () => {
    const backing = new MemoryStorage();
    backing.setItem(LAYOUT_KEY, JSON.stringify({ panels: { tools: 'no', colors: false }, sidebarCollapsed: 1 }));
    expect(new AppStorage(backing).readLayout()).toEqual({ panels: { tools: true, colors: false, settings: true }, sidebarCollapsed: false });
    backing.setItem(LAYOUT_KEY, 'not json');
    expect(new AppStorage(backing).readLayout()).toEqual(DEFAULT_LAYOUT);
  });
});

describe('autosave (D30)', () => {
  it('round-trips and clears', () => {
    const s = new AppStorage(new MemoryStorage());
    expect(s.readAutosave()).toBeNull();
    const a = { json: '{"format_version":2}', fileName: 'castle.hexdio', dirty: true, savedAt: '2026-12-05T12:00:00.000Z' };
    expect(s.writeAutosave(a)).toBe(true);
    expect(s.readAutosave()).toEqual(a);
    s.clearAutosave();
    expect(s.readAutosave()).toBeNull();
  });

  it('ignores a malformed autosave', () => {
    const backing = new MemoryStorage();
    const s = new AppStorage(backing);
    for (const bad of ['[]', '{"json": 3}', '{"json": ""}', 'garbage']) {
      backing.setItem(AUTOSAVE_KEY, bad);
      expect(s.readAutosave()).toBeNull();
    }
    backing.setItem(AUTOSAVE_KEY, JSON.stringify({ json: '{}', fileName: 7, dirty: 'yes' }));
    expect(s.readAutosave()).toEqual({ json: '{}', fileName: null, dirty: false, savedAt: '' });
  });

  it('reports a full quota instead of throwing', () => {
    const backing = new MemoryStorage();
    backing.quota = 10;
    expect(new AppStorage(backing).writeAutosave({ json: 'x'.repeat(100), fileName: null, dirty: false, savedAt: '' })).toBe(false);
  });
});

describe('recent projects (D31)', () => {
  it('most recent first, de-duplicated by file name, at most 8', () => {
    const s = new AppStorage(new MemoryStorage());
    for (let i = 0; i < 10; i++) s.addRecent(entry(`p${i}.hexdio`));
    let list = s.readRecent();
    expect(list.map((e) => e.fileName)).toEqual(['p9', 'p8', 'p7', 'p6', 'p5', 'p4', 'p3', 'p2'].map((n) => `${n}.hexdio`));
    expect(list).toHaveLength(MAX_RECENT);
    list = s.addRecent(entry('p5.hexdio', '{"new":1}'));
    expect(list.map((e) => e.fileName).slice(0, 3)).toEqual(['p5.hexdio', 'p9.hexdio', 'p8.hexdio']);
    expect(list).toHaveLength(MAX_RECENT);
    expect(list.filter((e) => e.fileName === 'p5.hexdio')).toHaveLength(1);
    expect(s.readRecent()[0].json).toBe('{"new":1}');
  });

  it('removes one entry', () => {
    const s = new AppStorage(new MemoryStorage());
    s.addRecent(entry('a.hexdio'));
    s.addRecent(entry('b.hexdio'));
    expect(s.removeRecent('a.hexdio').map((e) => e.fileName)).toEqual(['b.hexdio']);
    expect(s.readRecent().map((e) => e.fileName)).toEqual(['b.hexdio']);
  });

  it('drops the oldest entries when the quota is full', () => {
    const backing = new MemoryStorage();
    const s = new AppStorage(backing);
    s.addRecent(entry('old.hexdio', 'x'.repeat(400)));
    s.addRecent(entry('mid.hexdio', 'x'.repeat(400)));
    backing.quota = 1000;
    const list = s.addRecent(entry('new.hexdio', 'x'.repeat(400)));
    expect(list.map((e) => e.fileName)).toEqual(['new.hexdio', 'mid.hexdio']);
    expect(s.readRecent().map((e) => e.fileName)).toEqual(['new.hexdio', 'mid.hexdio']);
  });

  it('setRecent stores a whole list, trimmed to the maximum', () => {
    const s = new AppStorage(new MemoryStorage());
    const many = Array.from({ length: MAX_RECENT + 2 }, (_, i) => entry(`${i}.hexdio`));
    expect(s.setRecent(many)).toHaveLength(MAX_RECENT);
    expect(s.setRecent(many.slice(0, 2)).map((e) => e.fileName)).toEqual(['0.hexdio', '1.hexdio']);
    expect(s.readRecent().map((e) => e.fileName)).toEqual(['0.hexdio', '1.hexdio']);
  });

  it('skips malformed and duplicate entries when reading', () => {
    const backing = new MemoryStorage();
    backing.setItem(RECENT_KEY, JSON.stringify([entry('a.hexdio'), { fileName: 3 }, null, entry('a.hexdio'), { fileName: 'b.hexdio', json: '{}' }]));
    expect(new AppStorage(backing).readRecent().map((e) => [e.fileName, e.projectName])).toEqual([
      ['a.hexdio', 'a'],
      ['b.hexdio', ''],
    ]);
  });
});

describe('blocked storage', () => {
  it('a missing storage reads defaults and writes nothing', () => {
    const s = new AppStorage(null);
    expect(s.available).toBe(false);
    expect(s.readTheme()).toBe('dark');
    expect(s.writeTheme('light')).toBe(false);
    expect(s.readRecent()).toEqual([]);
    // The list still comes back, so the session can show it until the page closes.
    expect(s.addRecent(entry('a.hexdio')).map((e) => e.fileName)).toEqual(['a.hexdio']);
    expect(s.readAutosave()).toBeNull();
  });

  it('a storage that throws on every call never throws out', () => {
    const s = new AppStorage(throwing);
    expect(s.readTheme()).toBe('dark');
    expect(s.writeTheme('light')).toBe(false);
    expect(s.readLayout()).toEqual(DEFAULT_LAYOUT);
    expect(s.writeAutosave({ json: '{}', fileName: null, dirty: false, savedAt: '' })).toBe(false);
    expect(() => s.clearAutosave()).not.toThrow();
    expect(s.addRecent(entry('a.hexdio'))).toEqual([]);
  });
});
