import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { PROJECT_FIXTURES, clickHex, hdc, hexPoint, historyState, level, needView, nextFrame, openApp } from './appHarness';

test.describe('the viewport and keyboard', () => {
  test('@smoke Shift+drag orbits and the wheel zooms, and neither edits nor scrolls the page', async ({ page }) => {
    await openApp(page);
    await needView(page);
    const start = await hdc(page, (h) => h.scene!.pose());
    const p = await hexPoint(page, 4, 4);
    await page.keyboard.down('Shift');
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x + 120, p.y + 40, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await nextFrame(page);
    const orbited = await hdc(page, (h) => h.scene!.pose());
    expect(orbited.position).not.toEqual(start.position);
    expect(await historyState(page)).toMatchObject({ count: 0 });
    expect(await level(page, 4, 4)).toBe(0);

    const distance = (pose: typeof start): number => Math.hypot(...pose.position.map((x, i) => x - pose.target[i]));
    const box = (await page.getByTestId('viewport').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -300);
    await expect.poll(async () => distance(await hdc(page, (h) => h.scene!.pose()))).toBeLessThan(distance(orbited) * 0.9);
    expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);

    // The browser's context menu stays away from the viewport, so the right button is the tool's.
    const cancelled = await page.evaluate(() => {
      const canvas = document.querySelector('[data-testid="viewport"] canvas')!;
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
      canvas.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(cancelled).toBe(true);
  });

  test('@smoke undo is ignored while a stroke is held (D35), and Ctrl+Z in a text field is the field\'s own (D33)', async ({ page }) => {
    await openApp(page);
    await needView(page);
    await clickHex(page, 1, 1);
    const a = await hexPoint(page, 3, 3);
    const b = await hexPoint(page, 4, 3);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.keyboard.press('Control+z');
    await page.mouse.move(b.x, b.y, { steps: 5 });
    await page.mouse.up();
    await nextFrame(page);
    expect([await level(page, 1, 1), await level(page, 3, 3), await level(page, 4, 3)]).toEqual([1, 1, 1]);
    expect(await historyState(page)).toMatchObject({ count: 2, position: 2 });

    const name = page.getByTestId('project-name');
    await name.click();
    await name.press('End');
    await name.pressSequentially('X');
    await name.press('Control+z');
    expect(await historyState(page)).toMatchObject({ count: 2, position: 2 });
    // Digits typed in the field are text, not tool keys.
    await name.pressSequentially('2');
    await expect(page.getByTestId('tool-raise')).toHaveAttribute('aria-pressed', 'true');
  });

  test('@smoke a .hexdio dropped on the window opens it (D38)', async ({ page }) => {
    await openApp(page);
    const text = readFileSync(join(PROJECT_FIXTURES, 'v2_rich.hexdio'), 'utf8');
    const cancelled = await page.evaluate((json) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([json], 'rich.hexdio', { type: 'application/json' }));
      let all = true;
      for (const type of ['dragenter', 'dragover', 'drop']) {
        const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer });
        document.querySelector('[data-testid="viewport"]')!.dispatchEvent(event);
        if (type !== 'dragenter') all &&= event.defaultPrevented;
      }
      return all;
    }, text);
    expect(cancelled).toBe(true);
    const expected = JSON.parse(text) as { name: string; grid: { cols: number; rows: number } };
    await expect.poll(() => hdc(page, (h) => h.store.fileName.value)).toBe('rich.hexdio');
    const p = await hdc(page, (h) => h.project());
    expect([p.name, p.cols, p.rows]).toEqual([expected.name, expected.grid.cols, expected.grid.rows]);
  });

  test('Ctrl+O opens the file chooser', async ({ page }) => {
    await openApp(page);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+o')]);
    expect(chooser.isMultiple()).toBe(false);
  });
});
