import { expect, test } from '@playwright/test';
import { versionString } from '../src/app/buildInfo';
import { buildConstants } from '../vite.config.ts';
import { appErrors, clickHex, dragThrough, hdc, historyState, level, needView, nextFrame, openApp } from './appHarness';

// The servers were built with the constants playwright.config.ts put in the environment.
const build = buildConstants(process.env);

test.describe('the app', () => {
  test('@smoke loads with its version in the header, the default 8×8 project and no errors', async ({ page }) => {
    const watch = await openApp(page);
    await expect(page.getByTestId('app-version')).toHaveText(`v${versionString(build.version, build.channel, build.commit)}`);
    await expect(page.getByTestId('beta-chip')).toHaveCount(0);
    await expect(page).toHaveTitle('Untitled — Hex Diorama Creator');
    await expect(page.getByTestId('status-hexes')).toHaveText('64 hexes');
    await expect(page.getByTestId('status-dirty')).toHaveText('Saved');
    await expect(page.getByTestId('tool-raise')).toHaveAttribute('aria-pressed', 'true');
    await needView(page);
    // The view draws.
    await expect.poll(() => hdc(page, (h) => h.frames())).toBeGreaterThan(0);
    await nextFrame(page);
    expect(appErrors(watch)).toEqual([]);
    expect(watch.foreign).toEqual([]);
  });

  test('@smoke a plain launch (no test hooks) offers the New Project dialog, and OK makes the project', async ({ page }) => {
    await page.goto('/');
    const dialog = page.getByTestId('new-project-dialog');
    await expect(dialog).toBeVisible();
    await page.getByTestId('new-name').fill('Fortress');
    await page.getByTestId('new-cols').fill('5');
    await page.getByTestId('new-rows').fill('51');
    await page.getByTestId('new-project-ok').click();
    await expect(page.getByTestId('new-rows-error')).toBeVisible();
    await page.getByTestId('new-rows').fill('4');
    await page.getByTestId('new-project-ok').click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('status-hexes')).toHaveText('20 hexes');
    await expect(page).toHaveTitle('Fortress — Hex Diorama Creator');
  });

  test('@smoke a click raises a hex, a right-click lowers it, and Alt+click lowers it too', async ({ page }) => {
    await openApp(page);
    await needView(page);
    await clickHex(page, 3, 3);
    expect(await level(page, 3, 3)).toBe(1);
    await clickHex(page, 3, 3);
    expect(await level(page, 3, 3)).toBe(2);
    await expect(page.getByTestId('status-dirty')).toHaveText('Modified *');
    await expect(page.getByTestId('header-modified')).toBeVisible();
    await clickHex(page, 3, 3, { button: 'right' });
    expect(await level(page, 3, 3)).toBe(1);
    await clickHex(page, 3, 3, { alt: true });
    expect(await level(page, 3, 3)).toBe(0);
    // Lowering stops at 0, and a no-op records no step (D15).
    const before = await historyState(page);
    await clickHex(page, 3, 3, { button: 'right' });
    expect(await level(page, 3, 3)).toBe(0);
    expect((await historyState(page)).count).toBe(before.count);
    // The hover readout follows the hex under the pointer.
    await expect(page.getByTestId('status-hover')).toHaveText('Hover: (3, 3) · level 0');
  });

  test('@smoke a drag raises every hex it crosses as one undo step', async ({ page }) => {
    await openApp(page);
    await needView(page);
    const cells: [number, number][] = [[1, 4], [2, 4], [3, 4], [4, 4], [5, 4]];
    await dragThrough(page, cells);
    for (const [c, r] of cells) expect(await level(page, c, r), `(${c}, ${r})`).toBe(1);
    expect(await historyState(page)).toMatchObject({ count: 1, position: 1 });
    await expect(page.getByTestId('undo')).toHaveAttribute('title', /^Undo Raise \((Ctrl|⌘)\+Z\)$/);
    await page.getByTestId('undo').click();
    for (const [c, r] of cells) expect(await level(page, c, r)).toBe(0);
    await expect(page.getByTestId('status-dirty')).toHaveText('Saved');
  });

  test('@smoke undo and redo by button and by keyboard', async ({ page }) => {
    await openApp(page);
    await needView(page);
    await clickHex(page, 2, 2);
    await clickHex(page, 2, 2);
    expect(await level(page, 2, 2)).toBe(2);
    await page.getByTestId('undo').click();
    expect(await level(page, 2, 2)).toBe(1);
    await page.getByTestId('redo').click();
    expect(await level(page, 2, 2)).toBe(2);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    expect(await level(page, 2, 2)).toBe(0);
    await expect(page.getByTestId('undo')).toBeDisabled();
    await page.keyboard.press('Control+y');
    expect(await level(page, 2, 2)).toBe(1);
    await page.keyboard.press('Control+Shift+z');
    expect(await level(page, 2, 2)).toBe(2);
    await expect(page.getByTestId('redo')).toBeDisabled();
  });

  test('@smoke keys 1, 2, 3 pick the tools and W toggles paint walls', async ({ page }) => {
    await openApp(page);
    await page.keyboard.press('2');
    await expect(page.getByTestId('tool-paint')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('3');
    await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('selection-panel')).toBeVisible();
    await page.keyboard.press('1');
    await expect(page.getByTestId('tool-raise')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('selection-panel')).toBeHidden();
    await expect(page.getByTestId('paint-walls')).not.toBeChecked();
    await page.keyboard.press('w');
    await expect(page.getByTestId('paint-walls')).toBeChecked();
  });

  test('@smoke the light theme persists across a reload', async ({ page }) => {
    await openApp(page);
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'light');
    await page.getByTestId('theme').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.reload();
    await page.waitForFunction(() => '__hdc' in window);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByTestId('theme').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });
});
