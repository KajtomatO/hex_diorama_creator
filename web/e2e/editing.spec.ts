import { expect, test } from '@playwright/test';
import { clickHex, hdc, hexPoint, historyState, level, needView, nextFrame, openApp } from './appHarness';

const cellIndex = (col: number, row: number, rows = 8): number => col * rows + row;

test.describe('editing', () => {
  test('@smoke the Select tool box-selects hexes, and Set Level sets them all as one step', async ({ page }) => {
    await openApp(page);
    await needView(page);
    await page.getByTestId('tool-select').click();
    await expect(page.getByTestId('selection-count')).toHaveText('none');
    // A box round the projected centres of hexes (1, 1) and (3, 3), which the box test uses (§6.3).
    const centres = await hdc(page, (h) => h.scene!.projectCentroids());
    const [a, b] = [centres[cellIndex(1, 1)], centres[cellIndex(3, 3)]];
    const box = { x0: Math.min(a.x, b.x) - 3, y0: Math.min(a.y, b.y) - 3, x1: Math.max(a.x, b.x) + 3, y1: Math.max(a.y, b.y) + 3 };
    await page.mouse.move(box.x0, box.y0);
    await page.mouse.down();
    await page.mouse.move(box.x1, box.y1, { steps: 8 });
    await page.mouse.up();
    await nextFrame(page);
    const selected = await hdc(page, (h) => h.selection());
    const inside = centres.filter((p) => p.x >= box.x0 && p.x <= box.x1 && p.y >= box.y0 && p.y <= box.y1).map((p) => [Math.floor(p.hexId / 8), p.hexId % 8]);
    expect(selected).toEqual(inside);
    for (const cell of [[1, 1], [3, 3]]) expect(selected).toContainEqual(cell);
    await expect(page.getByTestId('selection-count')).toHaveText(`${selected.length} hexes`);
    // Selecting changes nothing in the project.
    expect(await historyState(page)).toMatchObject({ count: 0 });

    // A right-click removes one hex from the selection, a left click adds one.
    await clickHex(page, 2, 2, { button: 'right' });
    expect(await hdc(page, (h) => h.selection())).not.toContainEqual([2, 2]);
    await clickHex(page, 2, 2);
    expect(await hdc(page, (h) => h.selection())).toContainEqual([2, 2]);

    await page.getByTestId('sel-set-level').click();
    await expect(page.getByTestId('set-level-dialog')).toBeVisible();
    await page.getByTestId('set-level-input').fill('10000');
    await page.getByTestId('set-level-ok').click();
    await expect(page.getByTestId('set-level-error')).toBeVisible();
    await page.getByTestId('set-level-input').fill('4');
    await page.getByTestId('set-level-ok').click();
    await expect(page.getByTestId('set-level-dialog')).toBeHidden();
    for (const [c, r] of selected) expect(await level(page, c, r), `(${c}, ${r})`).toBe(4);
    expect(await level(page, 0, 0)).toBe(0);
    expect(await historyState(page)).toMatchObject({ count: 1, position: 1 });
    await expect(page.getByTestId('status-max-height')).toHaveText(`Max height: ${(4 * 5.5 + 2).toFixed(1)} mm`);

    // Raise and Lower act on the whole selection; Esc clears it.
    await page.getByTestId('sel-raise').click();
    for (const [c, r] of selected) expect(await level(page, c, r)).toBe(5);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('selection-count')).toHaveText('none');
  });

  test('@smoke a palette color paints tops, and with Paint walls the walls', async ({ page }) => {
    await openApp(page);
    await needView(page);
    // Raise the hexes first, so they have walls to see.
    await clickHex(page, 2, 5);
    await clickHex(page, 4, 5);
    const blue = await hdc(page, (h) => h.store.paletteColors.value[6]);
    expect(blue.name).toBe('Water Blue');
    await page.getByTestId('palette-row-6').click();
    // D10: a palette click switches to Paint.
    await expect(page.getByTestId('tool-paint')).toHaveAttribute('aria-pressed', 'true');
    await clickHex(page, 2, 5);
    let p = await hdc(page, (h) => h.project());
    expect(p.faceRef[cellIndex(2, 5)]).toBe(blue.id);
    expect(p.wallRef[cellIndex(2, 5)]).toBe(-1);
    // Painting changes no level.
    expect(await level(page, 2, 5)).toBe(1);

    await page.getByTestId('paint-walls').check();
    await clickHex(page, 4, 5);
    p = await hdc(page, (h) => h.project());
    expect(p.wallRef[cellIndex(4, 5)]).toBe(blue.id);
    expect(p.faceRef[cellIndex(4, 5)]).toBe(0);

    // The secondary button clears: walls back to inherit, then (walls off) tops back to the default.
    await clickHex(page, 4, 5, { button: 'right' });
    expect((await hdc(page, (h) => h.project())).wallRef[cellIndex(4, 5)]).toBe(-1);
    await page.getByTestId('paint-walls').uncheck();
    await clickHex(page, 2, 5, { button: 'right' });
    expect((await hdc(page, (h) => h.project())).faceRef[cellIndex(2, 5)]).toBe(0);

    // Paint Selection uses the active color too (D6).
    await page.getByTestId('tool-select').click();
    await clickHex(page, 0, 0);
    await clickHex(page, 1, 0);
    await page.getByTestId('sel-paint').click();
    p = await hdc(page, (h) => h.project());
    expect([p.faceRef[cellIndex(0, 0)], p.faceRef[cellIndex(1, 0)]]).toEqual([blue.id, blue.id]);
  });

  test('@smoke a parameter change keeps the camera where it was (D11)', async ({ page }) => {
    await openApp(page);
    await needView(page);
    await clickHex(page, 3, 3);
    await page.getByTestId('rotate-left').click();
    await page.getByTestId('tilt-up').click();
    await nextFrame(page);
    const before = await hdc(page, (h) => h.scene!.pose());
    const width = page.getByTestId('param-hex_width_mm');
    await width.fill('10');
    await width.press('Enter');
    await expect.poll(() => hdc(page, (h) => h.project().params.hex_width_mm)).toBe(10);
    await expect(page.getByTestId('scale-note')).toContainText('10 mm');
    await nextFrame(page);
    expect(await hdc(page, (h) => h.scene!.pose())).toEqual(before);
    // The hex is still where the picker finds it on the rebuilt mesh.
    expect(await level(page, 3, 3)).toBe(1);
    await hexPoint(page, 3, 3);

    // A value the model refuses shows red and snaps back.
    const groove = page.getByTestId('param-groove_width_mm');
    await groove.fill('20');
    await groove.press('Enter');
    await expect(page.getByTestId('param-groove_width_mm-error')).toBeVisible();
    expect(await hdc(page, (h) => h.project().params.groove_width_mm)).toBe(0.5);
    await expect(groove).toHaveValue('0.5');
  });

  test('@smoke a red parameter message goes when the project is replaced or another field\'s change applies (§8.6)', async ({ page }) => {
    await openApp(page);
    const width = page.getByTestId('param-hex_width_mm');
    const error = page.getByTestId('param-hex_width_mm-error');
    await width.fill('0.3');
    await width.press('Enter');
    await expect(error).toContainText('Groove width must be < Hex width');
    await expect(width).toHaveValue('8');
    // A change applied in another field clears it, as the Python panel does.
    const height = page.getByTestId('param-hex_height_mm');
    await height.fill('6');
    await height.press('Enter');
    await expect(error).toBeHidden();

    await width.fill('0.3');
    await width.press('Enter');
    await expect(error).toBeVisible();
    await hdc(page, (h) => void h.store.submitNewProject({ name: 'Fresh', cols: 3, rows: 3 }));
    await expect.poll(() => hdc(page, (h) => h.project().name)).toBe('Fresh');
    await expect(error).toBeHidden();
  });

  test('@smoke a step on an emptied number field shows the value again, as Qt does, instead of stepping from the minimum', async ({ page }) => {
    await openApp(page);
    const width = page.getByTestId('param-hex_width_mm');
    const shown = await width.inputValue();
    await width.click();
    await width.press('Control+a');
    await width.press('Backspace');
    await expect(width).toHaveValue('');
    await width.press('ArrowUp');
    await expect(width).toHaveValue(shown);
    expect(await hdc(page, (h) => h.project().params.hex_width_mm)).toBe(8);
    expect(await historyState(page)).toMatchObject({ count: 0 });
    // A typed value steps from what is typed.
    await width.fill('9');
    await width.press('ArrowUp');
    await expect.poll(() => hdc(page, (h) => h.project().params.hex_width_mm)).toBe(9.5);
  });

  test('view presets and Fit keep the whole model on screen', async ({ page }) => {
    await openApp(page);
    await needView(page);
    for (const preset of ['view-top', 'view-front', 'view-iso', 'zoom-fit']) {
      await page.getByTestId(preset).click();
      await nextFrame(page);
      for (const [c, r] of [[0, 0], [7, 7], [0, 7], [7, 0]] as [number, number][]) {
        const p = await hdc(page, (h, [col, row]) => h.hexScreenPoint(col, row), [c, r] as [number, number]);
        const box = (await page.getByTestId('viewport').boundingBox())!;
        expect(p!.x, `${preset} (${c}, ${r})`).toBeGreaterThan(box.x);
        expect(p!.x).toBeLessThan(box.x + box.width);
        expect(p!.y).toBeGreaterThan(box.y);
        expect(p!.y).toBeLessThan(box.y + box.height);
      }
    }
  });
});
