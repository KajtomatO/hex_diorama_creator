import { expect, test } from '@playwright/test';
import { clickHex, hdc, needView, openApp } from './appHarness';

const at = (col: number, row: number): number => col * 8 + row;

test.describe('the palette', () => {
  test('@smoke add, rename, paint with, remove and undo a color', async ({ page }) => {
    await openApp(page);
    await needView(page);
    await page.getByTestId('color-add-input').fill('#ff0000');
    const rows = page.locator('[data-testid^="palette-row-"]');
    await expect(rows).toHaveCount(11);
    const added = page.getByTestId('palette-row-10');
    await expect(added).toContainText('#FF0000');
    await expect(added).toHaveAttribute('aria-selected', 'true');

    await page.getByTestId('color-rename').click();
    await page.getByTestId('rename-color-input').fill('Lava');
    await page.getByTestId('rename-color-ok').click();
    await expect(added).toContainText('Lava');

    const id = Number(await added.getAttribute('data-color-id'));
    await added.click();
    await clickHex(page, 2, 2);
    expect((await hdc(page, (h) => h.project())).faceRef[at(2, 2)]).toBe(id);

    // Removing it sends its hexes back to the default color; undo brings the color and its hexes back (§6.1).
    await page.getByTestId('color-remove').click();
    await expect(rows).toHaveCount(10);
    expect((await hdc(page, (h) => h.project())).faceRef[at(2, 2)]).toBe(0);
    await page.getByTestId('undo').click();
    await expect(rows).toHaveCount(11);
    expect((await hdc(page, (h) => h.project())).faceRef[at(2, 2)]).toBe(id);
    await expect(page.getByTestId('palette-row-10')).toContainText('Lava');

    // Moving it to the top makes it the default (★) color.
    await page.getByTestId('palette-row-10').click();
    for (let i = 0; i < 10; i++) await page.getByTestId('color-up').click();
    await expect(page.getByTestId('palette-row-0')).toContainText('Lava');
    await expect(page.getByTestId('color-up')).toBeDisabled();
  });

  test('@smoke the groove color: Groove → selected, the on/off switch and the spill depth', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('palette-row-6').click();
    await page.getByTestId('groove-to-selected').click();
    const water = await hdc(page, (h) => h.project().palette[6].id);
    expect(await hdc(page, (h) => h.project().grooveRef)).toBe(water);
    await expect(page.getByTestId('palette-row-6')).toContainText('groove');
    await expect(page.getByTestId('groove-to-selected')).toBeDisabled();

    const depth = page.getByTestId('groove-color-depth');
    await depth.fill('1.5');
    await depth.press('Enter');
    await expect.poll(() => hdc(page, (h) => h.project().grooveColorDepthMm)).toBe(1.5);

    await page.getByTestId('groove-color-enabled').uncheck();
    expect(await hdc(page, (h) => h.project().grooveColorEnabled)).toBe(false);
    await expect(depth).toBeDisabled();
    await expect(page.getByTestId('palette-row-6')).not.toContainText('groove');
    // Three steps, each undone on its own.
    expect(await hdc(page, (h) => h.store.history.count)).toBe(3);
    await page.keyboard.press('Control+z');
    expect(await hdc(page, (h) => h.project().grooveColorEnabled)).toBe(true);
  });

  test('the keyboard moves through the palette, and Alt+arrows move a color', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('palette-row-2').click();
    await page.getByTestId('palette').focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('palette-row-3')).toHaveAttribute('aria-selected', 'true');
    const id = Number(await page.getByTestId('palette-row-3').getAttribute('data-color-id'));
    await page.keyboard.press('Alt+ArrowUp');
    await expect(page.getByTestId('palette-row-2')).toHaveAttribute('data-color-id', String(id));
    await expect(page.getByTestId('palette-row-2')).toHaveAttribute('aria-selected', 'true');
  });
});
