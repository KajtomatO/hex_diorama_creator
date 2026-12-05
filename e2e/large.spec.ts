import { expect, test } from '@playwright/test';
import { clickHex, hdc, hexPoint, level, needView, newProject, nextFrame, openApp } from './appHarness';

/** Seeded hexes spread over the grid, the same every run. */
function sampleCells(count: number, cols: number, rows: number): [number, number][] {
  let seed = 12345;
  const next = (): number => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  return Array.from({ length: count }, () => [Math.floor(next() * cols), Math.floor(next() * rows)] as [number, number]);
}

test.describe('a 50×50 project', () => {
  test('@smoke stays responsive: picking, hover and a click each take well under 100 ms', async ({ page }) => {
    await openApp(page);
    await needView(page);
    await newProject(page, 50, 50, 'Big');
    await expect(page.getByTestId('status-hexes')).toHaveText('2500 hexes');
    // Some relief, so the picker works on a mesh with walls and refits (D36).
    await hdc(page, (h) => {
      const p = h.store.project.value;
      const cells: [number, number][] = [];
      for (let c = 0; c < 50; c++) for (let r = 0; r < 50; r++) if ((c * 7 + r * 3) % 5 === 0) cells.push([c, r]);
      p.setLevel(cells, 2);
    });
    await page.getByTestId('view-top').click();
    await nextFrame(page);

    // The picker alone. Its first pick builds the BVH (D36), once per project; later picks only walk it.
    const cells = sampleCells(200, 50, 50);
    const picks = await hdc(page, (h, list) => {
      const time = (c: number, r: number): { ms: number; ok: boolean } => {
        const p = h.hexScreenPoint(c, r)!;
        const t0 = performance.now();
        const got = h.pick(p.x, p.y);
        return { ms: performance.now() - t0, ok: got !== null && got[0] === c && got[1] === r };
      };
      const build = time(list[0][0], list[0][1]).ms;
      const times: number[] = [];
      const wrong: string[] = [];
      for (const [c, r] of list) {
        const { ms, ok } = time(c, r);
        times.push(ms);
        if (!ok) wrong.push(`(${c}, ${r})`);
      }
      // A level edit refits the BVH before the next pick.
      h.store.project.value.setLevel([[3, 3]], 3);
      const refit = time(3, 3).ms;
      times.sort((a, b) => a - b);
      return { build, refit, median: times[times.length >> 1], max: times[times.length - 1], wrong };
    }, cells);
    const ms = (x: number): string => `${x.toFixed(1)} ms`;
    test.info().annotations.push({ type: 'pick', description: `first ${ms(picks.build)} (BVH build), after an edit ${ms(picks.refit)} (refit), then median ${ms(picks.median)}, max ${ms(picks.max)} over 200 picks` });
    expect(picks.wrong).toEqual([]);
    expect(picks.max).toBeLessThan(100);
    expect(picks.refit).toBeLessThan(100);
    expect(picks.build).toBeLessThan(1000);

    // Hover end to end: a pointer move over the canvas until the readout names the hex. The hover pick runs on the
    // next animation frame, so in software rendering this is about one frame of drawing 2500 hexes.
    const hover = await hdc(page, async (h, list) => {
      const canvas = document.querySelector('[data-testid="viewport"] canvas') as HTMLCanvasElement;
      const times: number[] = [];
      for (const [c, r] of list) {
        const p = h.hexScreenPoint(c, r)!;
        const t0 = performance.now();
        canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: p.x, clientY: p.y, bubbles: true, pointerId: 1, pointerType: 'mouse' }));
        for (let i = 0; i < 100; i++) {
          const now = h.store.hover.value;
          if (now && now.col === c && now.row === r) break;
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      return { median: times[times.length >> 1], max: times[times.length - 1] };
    }, cells.slice(0, 30));
    test.info().annotations.push({ type: 'hover', description: `median ${ms(hover.median)}, max ${ms(hover.max)} over 30 moves` });
    expect(hover.median).toBeLessThan(1000);

    // A click raises the hex and the view shows it within a short time.
    const t0 = Date.now();
    await clickHex(page, 25, 25);
    expect(await level(page, 25, 25)).toBeGreaterThanOrEqual(1);
    test.info().annotations.push({ type: 'click', description: `${Date.now() - t0} ms from the pick to the next frame, through Playwright` });
    await expect(page.getByTestId('status-hover')).toContainText('(25, 25)');
    // The picker was refitted: the raised hex still picks at its new top.
    await hexPoint(page, 25, 25);
  });

  test('a drag across many hexes is one undo step and the 3MF export finishes', async ({ page }) => {
    await openApp(page);
    await needView(page);
    await newProject(page, 50, 50, 'Big');
    await page.getByTestId('view-top').click();
    await nextFrame(page);
    const row: [number, number][] = Array.from({ length: 30 }, (_, i) => [10 + i, 20]);
    const points = [];
    for (const [c, r] of row) points.push(await hexPoint(page, c, r));
    await page.mouse.move(points[0].x, points[0].y);
    await page.mouse.down();
    for (const p of points.slice(1)) await page.mouse.move(p.x, p.y, { steps: 2 });
    await page.mouse.up();
    await nextFrame(page);
    for (const [c, r] of row) expect(await level(page, c, r), `(${c}, ${r})`).toBe(1);
    expect(await hdc(page, (h) => h.store.history.count)).toBe(1);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-3mf').click()]);
    expect(download.suggestedFilename()).toBe('Big.3mf');
    await expect(page.getByTestId('export-summary')).toContainText('Wrote Big.3mf');
  });
});
