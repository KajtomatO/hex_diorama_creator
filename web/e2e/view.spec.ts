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

  test('@smoke a press in the viewport takes the focus from a sidebar field: its typing commits first, and the keys are shortcuts again (§8.6, D33)', async ({ page }) => {
    await openApp(page);
    await needView(page);
    const focused = (): Promise<string | null> => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);
    const name = page.getByTestId('project-name');
    await name.fill('Castle');
    await name.press('Enter');
    await clickHex(page, 2, 2);
    expect(await focused()).toBeNull();
    expect(await hdc(page, (h) => h.store.undoLabel.value)).toBe('Raise');
    // Ctrl+Z is the app's undo again, not the field's.
    await page.keyboard.press('Control+z');
    expect(await level(page, 2, 2)).toBe(0);
    await expect(name).toHaveValue('Castle');
    await page.keyboard.press('2');
    await expect(page.getByTestId('tool-paint')).toHaveAttribute('aria-pressed', 'true');
    await expect(name).toHaveValue('Castle');

    // Typing left in a parameter field commits at the press, before the gesture: the stroke never comes first.
    await page.keyboard.press('1');
    const width = page.getByTestId('param-hex_width_mm');
    await width.fill('9');
    const p = await hexPoint(page, 4, 4);
    await page.mouse.click(p.x, p.y);
    await nextFrame(page);
    expect(await focused()).toBeNull();
    expect(await hdc(page, (h) => h.project().params.hex_width_mm)).toBe(9);
    await page.keyboard.press('3');
    await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');
    await expect(width).toHaveValue('9');
  });

  test('@smoke a drag past the canvas edge edits only hexes on the canvas, and a box stops at the edge', async ({ page }) => {
    await openApp(page);
    await needView(page);
    // Top view, zoomed in until a row has a hex on the canvas and one under the sidebar.
    const plan = await hdc(page, (h) => {
      const scene = h.scene!;
      const r = scene.renderer.domElement.getBoundingClientRect();
      const p = h.store.project.value;
      scene.viewTop();
      for (let i = 0; i < 60; i++) {
        for (let row = 0; row < p.rows; row++) {
          let inside: { col: number; x: number; y: number } | null = null;
          let outside: { col: number; x: number; y: number } | null = null;
          for (let col = 1; col < p.cols; col++) {
            const q = h.hexScreenPoint(col, row)!;
            if (q.y < r.top + 30 || q.y > r.bottom - 30) continue;
            const clear = document.elementFromPoint(q.x, q.y) === scene.renderer.domElement;
            if (q.visible && clear && q.x < r.right - 60 && q.x > r.left + 30) inside = { col, x: q.x, y: q.y };
            // Wholly off the canvas: the column before it is past the edge too.
            const before = h.hexScreenPoint(col - 1, row)!;
            if (outside === null && before.x > r.right + 2 && q.x < window.innerWidth - 10) outside = { col, x: q.x, y: q.y };
          }
          if (inside !== null && outside !== null) return { row, inside, outside, right: r.right };
        }
        scene.zoomAt((r.left + r.right) / 2, (r.top + r.bottom) / 2, 0.9);
      }
      return null;
    });
    expect(plan, 'a row runs past the canvas edge').not.toBeNull();
    const { row, inside, outside, right } = plan!;
    await nextFrame(page);
    // The scene itself would pick the hidden hex there; the gesture must not.
    expect(await hdc(page, (h, q) => h.pick(q.x, q.y), outside)).toEqual([outside.col, row]);

    await page.mouse.move(inside.x, inside.y);
    await page.mouse.down();
    await page.mouse.move(outside.x, outside.y, { steps: 12 });
    await page.mouse.up();
    await nextFrame(page);
    expect(await level(page, inside.col, row)).toBe(1);
    expect(await level(page, outside.col, row)).toBe(0);
    // Nothing wholly under the sidebar was raised.
    const levels = await hdc(page, (h) => h.project());
    for (let col = outside.col; col < levels.cols; col++) expect(levels.levels[col * levels.rows + row], `(${col}, ${row})`).toBe(0);
    expect(await historyState(page)).toMatchObject({ count: 1 });

    // A box from the canvas to past its edge selects only centres on the canvas.
    await page.keyboard.press('3');
    await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');
    const c = await hdc(page, (h, id) => h.scene!.projectCentroids()[id], inside.col * 8 + row);
    await page.mouse.move(c.x, c.y - 20);
    await page.mouse.down();
    await page.mouse.move(outside.x + 5, c.y + 20, { steps: 12 });
    await page.mouse.up();
    await nextFrame(page);
    const picked = await hdc(page, (h, edge) => {
      const centres = h.scene!.projectCentroids();
      return h.store.selection.values().map((id) => ({ id, x: centres[id].x, onCanvas: centres[id].x <= edge }));
    }, right);
    expect(picked.length).toBeGreaterThan(0);
    expect(picked.filter((p) => !p.onCanvas)).toEqual([]);
  });

  test('@smoke pressing 1 while a Select click is held leaves no selection behind (§6.2)', async ({ page }) => {
    await openApp(page);
    await needView(page);
    await page.getByTestId('tool-select').click();
    const p = await hexPoint(page, 3, 3);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.keyboard.press('1');
    await page.mouse.up();
    await nextFrame(page);
    await expect(page.getByTestId('tool-raise')).toHaveAttribute('aria-pressed', 'true');
    expect(await hdc(page, (h) => h.selection())).toEqual([]);
    expect(await level(page, 3, 3)).toBe(0);
  });

  test('@smoke a file dropped while a dialog is open is ignored, and the dialog stays (D38)', async ({ page }) => {
    await openApp(page);
    const text = readFileSync(join(PROJECT_FIXTURES, 'v2_rich.hexdio'), 'utf8');
    const drop = (): Promise<boolean> =>
      page.evaluate((json) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([json], 'rich.hexdio', { type: 'application/json' }));
        const target = document.querySelector('dialog[open]') ?? document.querySelector('[data-testid="viewport"]')!;
        let cancelled = true;
        for (const type of ['dragenter', 'dragover', 'drop']) {
          const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer });
          target.dispatchEvent(event);
          if (type !== 'dragenter') cancelled &&= event.defaultPrevented;
        }
        return cancelled;
      }, text);
    await hdc(page, (h) => void h.store.openNewProjectDialog());
    await expect(page.getByTestId('new-project-dialog')).toBeVisible();
    // Cancelled all the same, so the browser does not navigate to the file.
    expect(await drop()).toBe(true);
    await page.waitForTimeout(300);
    expect(await hdc(page, (h) => h.store.fileName.value)).toBeNull();
    await expect(page.getByTestId('new-project-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('new-project-dialog')).toBeHidden();
    // With the dialog gone the same drop opens the file.
    expect(await drop()).toBe(true);
    await expect.poll(() => hdc(page, (h) => h.store.fileName.value)).toBe('rich.hexdio');
  });

  test('@smoke the first view at launch fits the whole model in a portrait window (§7.1, D19)', async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 1000 });
    await openApp(page);
    await needView(page);
    await nextFrame(page);
    const corners = await hdc(page, (h) => {
      const { min, max } = h.scene!.bounds();
      const out = [];
      for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) out.push(h.scene!.clientPoint([x, y, z]).visible);
      return out;
    });
    expect(corners).toEqual(new Array(8).fill(true));
    // The user's own move is kept when the window changes size afterwards.
    await page.getByTestId('view-top').click();
    const top = await hdc(page, (h) => h.scene!.pose());
    await page.setViewportSize({ width: 900, height: 1000 });
    await nextFrame(page);
    expect(await hdc(page, (h) => h.scene!.pose())).toEqual(top);
  });

  test('@smoke the renderer follows a change of the device pixel ratio (browser zoom, another monitor)', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'the device pixel ratio is changed through the Chrome DevTools Protocol');
    await openApp(page);
    await needView(page);
    const ratio = (): Promise<{ renderer: number; canvas: number }> =>
      hdc(page, (h) => {
        const canvas = h.scene!.renderer.domElement;
        return { renderer: h.scene!.renderer.getPixelRatio(), canvas: canvas.width / canvas.clientWidth };
      });
    expect((await ratio()).renderer).toBe(1);
    const size = page.viewportSize()!;
    const cdp = await page.context().newCDPSession(page);
    // The emulated ratio fires neither a resize nor the media query's change event, so the test sends each.
    // A window resized on a HiDPI screen.
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: size.width - 100, height: size.height, deviceScaleFactor: 2, mobile: false });
    await expect.poll(ratio).toEqual({ renderer: 2, canvas: 2 });
    // Without a resize: the scene's own (private) resolution query tells it, as browser zoom does in a real window.
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: size.width - 100, height: size.height, deviceScaleFactor: 1, mobile: false });
    await hdc(page, (h) => void (h.scene as unknown as { pixelRatioQuery: MediaQueryList }).pixelRatioQuery.dispatchEvent(new Event('change')));
    await expect.poll(ratio).toEqual({ renderer: 1, canvas: 1 });
  });

  test('@smoke toasts stay below the navigation panel, however many there are', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await openApp(page);
    await needView(page);
    await hdc(page, (h) => {
      for (let i = 0; i < 6; i++) h.store.notify({ kind: 'info', title: `Note ${i}`, lines: ['One line', 'Another line', 'A third line', 'And a fourth'] });
    });
    await expect(page.getByTestId('toast')).toHaveCount(6);
    const nav = (await page.getByTestId('nav-panel').boundingBox())!;
    const column = (await page.locator('.toasts').boundingBox())!;
    // The column's top padding (14 px) is clear space; the toasts start below it.
    const first = (await page.getByTestId('toast').first().boundingBox())!;
    expect(column.y).toBeGreaterThanOrEqual(nav.y + nav.height - 1);
    expect(first.y).toBeGreaterThan(nav.y + nav.height);
    // Every nav control stays clickable: nothing covers the panel's bottom edge.
    const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-testid="nav-panel"]') !== null, [nav.x + nav.width / 2, nav.y + nav.height - 4]);
    expect(hit).toBe(true);
  });
});
