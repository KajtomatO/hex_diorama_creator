import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Download, type Page } from '@playwright/test';
import type { ClientPoint } from '../src/view/scene';
import type { TestHooks } from '../src/app/testHooks';
import { NO_FIREFOX_WEBGL } from './firefox';

/** The repository's root (web/ is one level down), where files-for-tests/ lives. */
export const REPO = join(import.meta.dirname, '..', '..');
export const WEB = join(import.meta.dirname, '..');
/** The PrusaSlicer projects the Python app imported colors from. */
export const PRUSA_FILES = join(REPO, 'files-for-tests');
export const PROJECT_FIXTURES = join(WEB, 'test', 'fixtures', 'projectfile');

/** What a test learns about a page while it runs: its errors, and every request that left for another host. */
export interface PageWatch {
  errors: string[];
  foreign: string[];
}

/**
 * Opens the app with the test hooks (`?test=1`: no New Project dialog on launch, downloads recorded). Every
 * request goes through a route, so one to any host but the server's is refused and recorded: the app must work
 * with no network past its own server.
 */
export async function openApp(page: Page, query = ''): Promise<PageWatch> {
  const watch = await watchPage(page);
  await page.goto(`/?test=1${query}`);
  await waitForApp(page);
  return watch;
}

/** After a load or a reload: the hooks are up and the UI has rendered. */
export async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => '__hdc' in window);
  await expect(page.getByTestId('app-version')).toBeVisible();
}

export async function watchPage(page: Page): Promise<PageWatch> {
  const watch: PageWatch = { errors: [], foreign: [] };
  const host = new URL(test.info().project.use.baseURL!).hostname;
  page.on('pageerror', (e) => watch.errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') watch.errors.push(m.text());
  });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.protocol !== 'data:' && url.protocol !== 'blob:' && url.hostname !== host) {
      watch.foreign.push(url.href);
      await route.abort();
      return;
    }
    await route.continue();
  });
  return watch;
}

/** Runs code in the page against `window.__hdc` (src/app/testHooks.ts). The function is sent as source: it sees nothing of the test's scope but `arg`. */
export function hdc<R, A = undefined>(page: Page, run: (h: TestHooks, arg: A) => R | Promise<R>, arg?: A): Promise<R> {
  return page.evaluate(
    ([source, a]) => {
      const fn = new Function(`return (${source})`)() as (h: unknown, arg: unknown) => unknown;
      return fn((window as unknown as { __hdc: unknown }).__hdc, a);
    },
    [run.toString(), arg] as const,
  ) as Promise<R>;
}

/** True where the 3D view started. Firefox has no WebGL without a display. */
export async function canDraw(page: Page): Promise<boolean> {
  return hdc(page, (h) => h.scene !== null);
}

/** Skips the test where the page has no 3D view, naming why. */
export async function needView(page: Page): Promise<void> {
  const ok = await canDraw(page);
  test.skip(!ok && test.info().project.name === 'firefox', NO_FIREFOX_WEBGL);
  expect(ok, 'the 3D view started').toBe(true);
}

/** Two animation frames, so a requested render (and the hover pick) has happened. */
export async function nextFrame(page: Page): Promise<void> {
  await hdc(page, (h) => h.nextFrame());
}

/** The page point of hex (col, row)'s top centre. */
export async function hexPoint(page: Page, col: number, row: number): Promise<ClientPoint> {
  await nextFrame(page);
  const p = await hdc(page, (h, [c, r]) => h.hexScreenPoint(c, r), [col, row] as [number, number]);
  expect(p, `hex (${col}, ${row}) is on screen`).not.toBeNull();
  // The point must really pick that hex: an edge-on view or a taller neighbour in front would hide it.
  expect(await hdc(page, (h, q) => h.pick(q.x, q.y), p!)).toEqual([col, row]);
  // And nothing may lie over the canvas there, such as a toast or a card.
  const top = await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return el instanceof HTMLCanvasElement ? null : (el?.closest('[data-testid]')?.getAttribute('data-testid') ?? el?.className ?? 'nothing');
  }, p!);
  expect(top, `hex (${col}, ${row}) is covered`).toBeNull();
  return p!;
}

/** A click on a hex: left is the tool's primary action, right (or Alt+left) the secondary one. */
export async function clickHex(page: Page, col: number, row: number, options: { button?: 'left' | 'right'; alt?: boolean } = {}): Promise<void> {
  const p = await hexPoint(page, col, row);
  if (options.alt) await page.keyboard.down('Alt');
  await page.mouse.click(p.x, p.y, { button: options.button ?? 'left' });
  if (options.alt) await page.keyboard.up('Alt');
  await nextFrame(page);
}

/** A press on one hex, moves through the others in small steps, and a release on the last. */
export async function dragThrough(page: Page, cells: [number, number][], options: { button?: 'left' | 'right' } = {}): Promise<void> {
  const points: ClientPoint[] = [];
  for (const [c, r] of cells) points.push(await hexPoint(page, c, r));
  await page.mouse.move(points[0].x, points[0].y);
  await page.mouse.down({ button: options.button ?? 'left' });
  for (let i = 1; i < points.length; i++) await page.mouse.move(points[i].x, points[i].y, { steps: 6 });
  await page.mouse.up({ button: options.button ?? 'left' });
  await nextFrame(page);
}

export async function level(page: Page, col: number, row: number): Promise<number> {
  return hdc(page, (h, [c, r]) => h.level(c, r), [col, row] as [number, number]);
}

/** The undo stack's step count and position. */
export async function historyState(page: Page): Promise<{ count: number; position: number; canUndo: boolean }> {
  return hdc(page, (h) => ({ count: h.store.history.count, position: h.store.history.position, canUndo: h.store.history.canUndo }));
}

/** A download's bytes, read from Playwright's copy (the browser saved it). */
export async function downloadBytes(download: Download): Promise<Uint8Array> {
  const path = await download.path();
  return new Uint8Array(readFileSync(path));
}

/** Clicks `testid` and returns the download it starts. */
export async function downloadFrom(page: Page, testid: string): Promise<Download> {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId(testid).click()]);
  return download;
}

/** Picks `path` in the file chooser that clicking `testid` (or the File menu item) opens. */
export async function chooseFile(page: Page, open: () => Promise<void>, path: string): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), open()]);
  await chooser.setFiles(path);
}

/** Opens the File menu and clicks one of its items. */
export async function fileMenu(page: Page, item: string): Promise<void> {
  await page.getByTestId('file-menu').click();
  await page.getByTestId(item).click();
}

/** Closes every toast, so none covers a hex the test clicks. */
export async function closeToasts(page: Page): Promise<void> {
  const close = page.getByTestId('toast-close');
  while ((await close.count()) > 0) await close.first().click();
}

/** Starts a new project of the given size through the store (the dialog itself is tested on its own). */
export async function newProject(page: Page, cols: number, rows: number, name = 'Test'): Promise<void> {
  const refused = await hdc(page, (h, o) => h.store.submitNewProject(o), { name, cols, rows });
  expect(refused).toBeNull();
  await nextFrame(page);
}

/** Every page error and console error, except the browser's own complaints about software WebGL. */
export function appErrors(watch: PageWatch): string[] {
  return watch.errors.filter((e) => !/GPU stall|WebGL: |Automatic fallback to software WebGL/.test(e));
}
