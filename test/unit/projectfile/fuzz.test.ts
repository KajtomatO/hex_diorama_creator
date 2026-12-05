// Fuzz: random mutations of valid project files (JSON-tree edits and raw-text edits). Every input must either
// load, or be refused with a ProjectFileError that is not the reader's internal-error fallback: no TypeError or
// other crash escapes, and the reader never relies on the fallback. A file that loads must re-save into a file
// that loads back to the same state without warnings (every repair is complete).
import { describe, expect, it } from 'vitest';
import { ProjectFileError, loadProject, saveProject } from '../../../src/core/io/projectFile';
import { Project } from '../../../src/core/model';
import { fixtureText } from './helpers';

/** mulberry32: small, seeded, reproducible. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function baseDoc(): unknown {
  const p = Project.create({ cols: 3, rows: 2, name: 'Fuzz' });
  const imp = p.addColor([9, 8, 7], 'Imp', 'imported', 2);
  p.setFaceRef([[1, 1], [2, 0]], imp.id);
  p.setWallRef([0, 1], 3);
  p.setLevel([1, 0], 2);
  p.setGrooveRef(imp.id);
  return JSON.parse(saveProject(p));
}

/** HEXDIO_FUZZ_SCALE=10 (say) runs ten times as many cases with other seeds, for a deeper local search. */
const SCALE = Math.max(1, Number(process.env.HEXDIO_FUZZ_SCALE) || 1);
const SEED_OFFSET = SCALE > 1 ? Date.now() % 100000 : 0;

const SEEDS: unknown[] = [
  baseDoc(),
  ...['v2_rich', 'v2_imported', 'v1_basic', 'v1_bad_colors', 'v2_repairs', 'v2_missing_fields'].map((n) =>
    JSON.parse(fixtureText(`${n}.hexdio`)),
  ),
];

const KEYS = [
  'format_version', 'name', 'grid', 'cols', 'rows', 'parameters', 'hex_width_mm', 'palette', 'id', 'rgb', 'source',
  'import_index', 'groove_ref', 'groove_color_enabled', 'groove_color_depth_mm', 'levels', 'face_ref', 'wall_ref',
  'colors', 'wall_colors', 'groove_color', 'constructor', 'toString', 'hasOwnProperty',
];

function randomValue(r: () => number, depth = 0): unknown {
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  const k = r();
  if (k < 0.45) {
    return pick([
      null, true, false, 0, -0, 1, -1, 2, 3, 11, 1.5, -2.5, 1e30, -1e30, 2 ** 53, 2 ** 31, 2 ** 31 - 1, 50, 51,
      '', 'x', '2', '#FFFFFF', 'ffffff', '#12', 'imported', 'builtin', 'NaN', '\u0000', '\ud800',
    ]);
  }
  if (depth > 2 || k < 0.6) return pick([[], {}, [[]], [[0, 0], [0, 0]], [[0, 0, 0], [0, 0, 0]], [[1, 1], [1]]]);
  if (k < 0.8) return Array.from({ length: Math.floor(r() * 4) }, () => randomValue(r, depth + 1));
  const o: Record<string, unknown> = {};
  for (let i = Math.floor(r() * 3); i > 0; i--) o[pick(KEYS)] = randomValue(r, depth + 1);
  return o;
}

/** Every container node with the key/index of each child, so one can be picked uniformly. */
function slots(node: unknown, out: [Record<string, unknown> | unknown[], string | number][] = []) {
  if (Array.isArray(node)) {
    node.forEach((child, i) => {
      out.push([node, i]);
      slots(child, out);
    });
  } else if (typeof node === 'object' && node !== null) {
    for (const [k, child] of Object.entries(node)) {
      out.push([node as Record<string, unknown>, k]);
      slots(child, out);
    }
  }
  return out;
}

function mutateTree(doc: unknown, r: () => number): unknown {
  const all = slots(doc);
  if (all.length === 0) return randomValue(r);
  const [parent, key] = all[Math.floor(r() * all.length)];
  const op = r();
  if (op < 0.5) {
    (parent as any)[key] = randomValue(r);
  } else if (op < 0.7) {
    if (Array.isArray(parent)) parent.splice(key as number, 1);
    else delete (parent as Record<string, unknown>)[key];
  } else if (op < 0.8) {
    if (Array.isArray(parent)) parent.splice(key as number, 0, structuredClone(parent[key as number]));
    else (parent as Record<string, unknown>)[KEYS[Math.floor(r() * KEYS.length)]] = randomValue(r);
  } else {
    // move another node's value here (keeps realistic shapes in unexpected places)
    const [p2, k2] = all[Math.floor(r() * all.length)];
    (parent as any)[key] = structuredClone((p2 as any)[k2]);
  }
  return doc;
}

function mutateText(text: string, r: () => number): string {
  const op = r();
  if (op < 0.3) {
    // a number token becomes one of Python's non-finite literals
    const nums = [...text.matchAll(/-?\d+(\.\d+)?([eE][+-]?\d+)?/g)];
    if (nums.length === 0) return text;
    const m = nums[Math.floor(r() * nums.length)];
    const lit = ['NaN', 'Infinity', '-Infinity'][Math.floor(r() * 3)];
    return text.slice(0, m.index) + lit + text.slice(m.index! + m[0].length);
  }
  if (op < 0.5) return text.replace('{', `{"__proto__": ${JSON.stringify(randomValue(r))}, `);
  if (op < 0.7) return text.slice(0, Math.floor(r() * text.length));
  const i = Math.floor(r() * text.length);
  const chars = '{}[],:"0-1.eEaN\\ \u0000';
  return text.slice(0, i) + chars[Math.floor(r() * chars.length)] + text.slice(i + 1);
}

function check(text: string, stats: { loaded: number; refused: number }): void {
  let result;
  try {
    result = loadProject(text);
  } catch (e) {
    if (!(e instanceof ProjectFileError) || /internal error/.test(e.message)) {
      throw new Error(`unexpected failure ${String(e)} (seed offset ${SEED_OFFSET}) for input:\n${text.slice(0, 2000)}`);
    }
    stats.refused += 1;
    return;
  }
  stats.loaded += 1;
  const again = loadProject(saveProject(result.project));
  if (again.warnings.length > 0) throw new Error(`re-saved file still warns ${again.warnings} (seed offset ${SEED_OFFSET}) for input:\n${text}`);
  expect(again.project.toState()).toEqual(result.project.toState());
}

describe('fuzzed project files', () => {
  it('JSON-tree mutations either load or throw ProjectFileError', () => {
    const r = rng(20261205 + SEED_OFFSET);
    const stats = { loaded: 0, refused: 0 };
    for (let i = 0; i < 4000 * SCALE; i++) {
      let doc = structuredClone(SEEDS[i % SEEDS.length]);
      for (let n = 1 + Math.floor(r() * 4); n > 0; n--) doc = mutateTree(doc, r);
      check(JSON.stringify(doc), stats);
    }
    // both outcomes are exercised
    expect(stats.loaded).toBeGreaterThan(500);
    expect(stats.refused).toBeGreaterThan(500);
  }, 60_000 * SCALE);

  it('raw-text mutations either load or throw ProjectFileError', () => {
    const r = rng(7 + SEED_OFFSET);
    const stats = { loaded: 0, refused: 0 };
    for (let i = 0; i < 3000 * SCALE; i++) {
      const seed = SEEDS[i % SEEDS.length];
      let text = r() < 0.5 ? JSON.stringify(seed, null, 2) : JSON.stringify(seed);
      for (let n = 1 + Math.floor(r() * 2); n > 0; n--) text = mutateText(text, r);
      check(text, stats);
    }
    expect(stats.loaded).toBeGreaterThan(100);
    expect(stats.refused).toBeGreaterThan(100);
  }, 60_000 * SCALE);
});
