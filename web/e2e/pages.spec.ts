import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { expect, test } from '@playwright/test';
import { readBinaryStl } from '../src/core/io/stl';
import { appErrors, downloadBytes, downloadFrom, hdc, needView, waitForApp, watchPage, REPO, WEB } from './appHarness';

/**
 * The GitHub Pages layout, as web/scripts/build-pages.sh makes it and as the site serves it: the release under
 * /hex_diorama_creator/ and the beta under /hex_diorama_creator/beta/. The script builds committed refs only, and
 * this checkout may hold changes not yet committed, so the test commits a snapshot of web/ (tracked and new
 * files, ignored ones left out) into a scratch repository outside this one, tags it as the release and branches
 * beta from it, and builds both with the script as it is in the snapshot.
 */
const PREFIX = '/hex_diorama_creator/';
const SNAPSHOT_DATE = '2026-01-02T03:04:05+01:00';
const pkg = JSON.parse(readFileSync(join(WEB, 'package.json'), 'utf8')) as { version: string };

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
};

let scratch = '';
let site = '';
let server: Server | null = null;
let base = '';
let betaCommit = '';
let buildLog = '';

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_DATE: SNAPSHOT_DATE, GIT_COMMITTER_DATE: SNAPSHOT_DATE } }).trim();
}

/** A static server for `root` under PREFIX, as GitHub Pages serves the site (a folder answers with its index.html). */
function serve(root: string, host: string): Promise<Server> {
  const s = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (!path.startsWith(PREFIX)) {
      res.writeHead(404).end();
      return;
    }
    let file = normalize(join(root, path.slice(PREFIX.length)));
    if (!file.startsWith(root + sep) && file !== root) {
      res.writeHead(403).end();
      return;
    }
    try {
      if (statSync(file).isDirectory()) file = join(file, 'index.html');
      const body = readFileSync(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((resolve) => s.listen(0, host, () => resolve(s)));
}

test.describe('the GitHub Pages site', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({}, info) => {
    test.skip(info.project.name !== 'preview', 'built and served once, in the preview project');
    test.setTimeout(300_000);
    scratch = mkdtempSync(join(tmpdir(), 'hdc-pages-test-'));
    const repo = join(scratch, 'repo');
    mkdirSync(repo);
    git(repo, 'init', '--quiet', '--initial-branch=master');
    git(repo, 'config', 'user.email', 'test@example.invalid');
    git(repo, 'config', 'user.name', 'Pages test');
    // web/ as the working tree has it, minus what .gitignore leaves out.
    const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z', '--', 'web'], { cwd: REPO, encoding: 'utf8' }).split('\0').filter(Boolean);
    for (const file of files) {
      const from = join(REPO, file);
      try {
        if (!statSync(from).isFile()) continue;
      } catch {
        continue; // deleted in the working tree
      }
      mkdirSync(dirname(join(repo, file)), { recursive: true });
      copyFileSync(from, join(repo, file));
    }
    git(repo, 'add', '-A');
    git(repo, 'commit', '--quiet', '-m', 'Snapshot');
    git(repo, 'tag', `v${pkg.version}`);
    git(repo, 'branch', 'beta');
    betaCommit = git(repo, 'rev-parse', '--short=7', 'beta');
    // The packages are this checkout's: the script links them when the lockfiles match.
    symlinkSync(join(WEB, 'node_modules'), join(repo, 'web', 'node_modules'));

    // A tag that is not package.json's version is refused before anything is built.
    git(repo, 'tag', 'v99.0.0');
    const wrong = spawnSync(join(repo, 'web', 'scripts', 'build-pages.sh'), ['v99.0.0', '-', join(scratch, 'wrong')], { encoding: 'utf8' });
    expect(wrong.status).toBe(1);
    expect(wrong.stderr).toContain(`Tag v99.0.0 does not match web/package.json at that tag, which says ${pkg.version}.`);

    site = join(scratch, 'site');
    const run = spawnSync(join(repo, 'web', 'scripts', 'build-pages.sh'), [`v${pkg.version}`, 'beta', site], { encoding: 'utf8' });
    buildLog = run.stdout + run.stderr;
    expect(run.status, buildLog).toBe(0);
    expect(buildLog).toContain(`The site is in ${site}: ${pkg.version} at the root, ${pkg.version} beta at beta/.`);
    // The worktrees are gone again.
    expect(git(repo, 'worktree', 'list').split('\n')).toHaveLength(1);

    const host = new URL(info.project.use.baseURL!).hostname;
    server = await serve(site, host);
    base = `http://${host}:${(server.address() as AddressInfo).port}${PREFIX}`;
  });

  test.afterAll(() => {
    server?.close();
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  });

  test('the root is the release: its version alone, no BETA chip, no noindex, and the STL worker loads under the sub-path', async ({ page }) => {
    const watch = await watchPage(page);
    await page.goto(`${base}?test=1`);
    await waitForApp(page);
    await expect(page.getByTestId('app-version')).toHaveText(`v${pkg.version}`);
    await expect(page.getByTestId('beta-chip')).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    await needView(page);
    await hdc(page, (h) => h.store.project.value.setLevel([[2, 2]], 3));
    const download = await downloadFrom(page, 'export-stl');
    expect(readBinaryStl(await downloadBytes(download)).triangleCount).toBeGreaterThan(0);
    expect(appErrors(watch)).toEqual([]);
    expect(watch.foreign).toEqual([]);
  });

  test('/beta/ is the beta: the BETA chip, the version with its commit, and noindex', async ({ page }) => {
    const watch = await watchPage(page);
    await page.goto(`${base}beta/?test=1`);
    await waitForApp(page);
    await expect(page.getByTestId('beta-chip')).toBeVisible();
    await expect(page.getByTestId('app-version')).toHaveText(`v${pkg.version}-beta+${betaCommit}`);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    // The commit's date, not the build's, so rebuilding the same commit gives the same files.
    await expect(page.getByTestId('app-version')).toHaveAttribute('title', /2 Jan 2026, 02:04 UTC/);
    expect(appErrors(watch)).toEqual([]);
  });
});
