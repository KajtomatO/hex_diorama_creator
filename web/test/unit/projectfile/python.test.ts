// Files written by the TypeScript writer must load in the Python app, into the same state and without warnings.
// Spawns the repo's .venv Python on test/fixtures/projectfile/py_load_state.py; skipped when that venv is absent
// (e.g. in CI for the web app alone).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadProject, saveProject } from '../../../src/core/io/projectFile';
import { Project, makeParameters } from '../../../src/core/model';
import { type DumpedState, FIXTURES, dumpState, fixtureText } from './helpers';

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const PYTHON = join(REPO, '.venv', 'bin', 'python');
const SCRIPT = fileURLToPath(new URL('py_load_state.py', FIXTURES));

/** Loads each text with the Python app; returns its state per file, or the error it raised. */
function pythonLoad(texts: string[]): ({ ok: DumpedState } | { error: string })[] {
  const dir = mkdtempSync(join(tmpdir(), 'hexdio-py-'));
  try {
    const paths = texts.map((t, i) => {
      const path = join(dir, `p${i}.hexdio`);
      writeFileSync(path, t, 'utf8');
      return path;
    });
    const run = spawnSync(PYTHON, [SCRIPT, ...paths], {
      encoding: 'utf8',
      env: { ...process.env, PYTHONPATH: join(REPO, 'src'), QT_QPA_PLATFORM: 'offscreen', PYTHONDONTWRITEBYTECODE: '1' },
      maxBuffer: 64 << 20,
    });
    if (run.status !== 0) throw new Error(`python failed: ${run.stderr}`);
    return JSON.parse(run.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function tsProjects(): Project[] {
  const rich = Project.create({
    cols: 5,
    rows: 4,
    params: makeParameters({ hex_width_mm: 9, hex_height_mm: 0.1, groove_width_mm: 1e-5, groove_depth_mm: 1.9999999999999998 }),
    name: 'Żółć 山 🏔 "q" \\ \t\n\u007f\u0000 \ud800',
  });
  rich.setLevel([[0, 0], [2, 2]], 3);
  rich.setLevel([4, 3], Number.MAX_SAFE_INTEGER);
  const a = rich.addColor([48, 80, 200], 'Bläu ✓');
  const b = rich.addColor([1, 2, 3], 'Imp', 'imported', 7);
  rich.removeColor(4);
  rich.moveColor(b.id, 0);
  rich.setFaceRef([[0, 0], [2, 2]], a.id);
  rich.setWallRef([2, 2], b.id);
  rich.setWallRef([1, 1], 0);
  rich.setGrooveRef(a.id);
  rich.setGrooveColorEnabled(false);
  rich.setGrooveColorDepth(1e16);

  const single = Project.create({ cols: 1, rows: 1, name: '' });
  single.setGrooveColorDepth(0);
  const big = Project.create({ cols: 50, rows: 50 });
  big.setLevel([[49, 49], [0, 49]], 12);

  const fromFixtures = ['v1_basic', 'v1_no_groove', 'v1_bad_colors', 'v2_repairs', 'v2_missing_fields', 'v2_imported'].map(
    (n) => loadProject(fixtureText(`${n}.hexdio`)).project,
  );
  return [rich, single, big, ...fromFixtures];
}

describe.skipIf(!existsSync(PYTHON))('the Python app reads files written here', () => {
  it('pretty files load into the same state, without warnings', () => {
    const projects = tsProjects();
    const results = pythonLoad(projects.map((p) => saveProject(p)));
    results.forEach((res, i) => {
      expect(res, `project ${i}`).toHaveProperty('ok');
      expect((res as { ok: DumpedState }).ok).toEqual({ ...dumpState(projects[i]), warnings: [] });
    });
  });

  it('compact (autosave) text loads in Python too', () => {
    const projects = tsProjects().slice(0, 2);
    const results = pythonLoad(projects.map((p) => saveProject(p, { compact: true })));
    results.forEach((res, i) => expect((res as { ok: DumpedState }).ok).toEqual({ ...dumpState(projects[i]), warnings: [] }));
  });
});
