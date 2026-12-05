import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { expect, test, type Page } from '@playwright/test';
import { checkMesh } from '../src/core/geometry/meshCheck';
import { loadProject } from '../src/core/io/projectFile';
import { readBinaryStl } from '../src/core/io/stl';
import { readThreeMfColors } from '../src/core/io/threemfRead';
import type { ProjectSnapshotData } from '../src/app/testHooks';
import { PRUSA_FILES, PROJECT_FIXTURES, chooseFile, clickHex, closeToasts, downloadBytes, downloadFrom, fileMenu, hdc, hexPoint, level, needView, nextFrame, openApp, waitForApp } from './appHarness';

/** A project as testHooks.project() gives it, from a Project loaded in Node. */
function snapshotOf(text: string): ProjectSnapshotData {
  const { project: p, warnings } = loadProject(text);
  expect(warnings).toEqual([]);
  return {
    name: p.name,
    cols: p.cols,
    rows: p.rows,
    levels: Array.from(p.levels),
    faceRef: Array.from(p.faceRef),
    wallRef: Array.from(p.wallRef),
    grooveRef: p.grooveRef,
    grooveColorEnabled: p.grooveColorEnabled,
    grooveColorDepthMm: p.grooveColorDepthMm,
    params: { ...p.params },
    palette: p.palette.colors.map((c) => ({ id: c.id, rgb: [c.rgb[0], c.rgb[1], c.rgb[2]], name: c.name, source: c.source, ...(c.importIndex !== undefined ? { importIndex: c.importIndex } : {}) })),
  };
}

/** Raises and paints a few hexes so a saved or exported project has something in it. */
async function buildSomething(page: Page): Promise<void> {
  await clickHex(page, 1, 1);
  await clickHex(page, 1, 1);
  await clickHex(page, 2, 1);
  await clickHex(page, 5, 6);
  await page.getByTestId('palette-row-4').click();
  await clickHex(page, 2, 1);
  await page.getByTestId('tool-raise').click();
}

/** The palette's colors as testHooks lists them. */
async function palette(page: Page): Promise<ProjectSnapshotData['palette']> {
  return hdc(page, (h) => h.project().palette);
}

/** Clicks the palette row that holds the color `rgb`, and returns that color. */
async function pickColor(page: Page, rgb: [number, number, number]): Promise<ProjectSnapshotData['palette'][number]> {
  const colors = await palette(page);
  const position = colors.findIndex((c) => c.rgb.join() === rgb.join());
  expect(position, rgb.join()).toBeGreaterThanOrEqual(0);
  await page.getByTestId(`palette-row-${position}`).click();
  return colors[position];
}

test.describe('files', () => {
  test('@smoke Save downloads a .hexdio that the loader accepts, and opening it restores the project', async ({ page }, info) => {
    await openApp(page);
    await needView(page);
    await buildSomething(page);
    const name = page.getByTestId('project-name');
    await name.fill('Fortress');
    await name.press('Enter');
    await expect(page).toHaveTitle('Fortress * — Hex Diorama Creator');

    await page.keyboard.press('Control+s');
    await expect(page.getByTestId('save-as-dialog')).toBeVisible();
    await expect(page.getByTestId('save-as-input')).toHaveValue(/^Fortress(\.hexdio)?$/);
    await page.getByTestId('save-as-input').fill('fortress');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('save-as-ok').click()]);
    expect(download.suggestedFilename()).toBe('fortress.hexdio');
    await expect(page).toHaveTitle('Fortress — fortress.hexdio — Hex Diorama Creator');
    await expect(page.getByTestId('status-dirty')).toHaveText('Saved');

    const text = new TextDecoder().decode(await downloadBytes(download));
    const saved = await hdc(page, (h) => h.project());
    expect(snapshotOf(text)).toEqual(saved);
    expect(JSON.parse(text).format_version).toBe(2);

    // Something else on screen, then the file opened again from disk.
    await hdc(page, (h) => h.store.submitNewProject({ cols: 3, rows: 3 }));
    expect((await hdc(page, (h) => h.project())).cols).toBe(3);
    const path = info.outputPath('fortress.hexdio');
    await download.saveAs(path);
    await chooseFile(page, () => page.getByTestId('open').click(), path);
    await expect.poll(() => hdc(page, (h) => h.project())).toEqual(saved);
    await expect(page).toHaveTitle('Fortress — fortress.hexdio — Hex Diorama Creator');
    expect(await level(page, 1, 1)).toBe(2);
    // It is in Open Recent now.
    await page.getByTestId('file-menu').click();
    await page.getByTestId('menu-recent').click();
    await expect(page.getByTestId('recent-0')).toContainText('Fortress');
    await page.keyboard.press('Escape');
  });

  test('@smoke opening a v1 project migrates it and says so', async ({ page }) => {
    await openApp(page);
    await chooseFile(page, () => fileMenu(page, 'menu-open'), join(PROJECT_FIXTURES, 'v1_basic.hexdio'));
    const dialog = page.getByTestId('message-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('v1_basic.hexdio was repaired while loading');
    await expect(dialog).toContainText('migrated v1 project to palette format (4 colors)');
    await page.getByTestId('message-ok').click();
    await expect(dialog).toBeHidden();
    const p = await hdc(page, (h) => h.project());
    expect([p.name, p.cols, p.rows, p.levels]).toEqual(['Old', 3, 2, [0, 1, 0, 0, 2, 0]]);
    expect(p.palette.map((c) => c.rgb)).toEqual([[200, 200, 200], [48, 80, 200], [128, 64, 32], [32, 32, 32]]);
    // Migration counts as a load, not an edit: nothing to save yet.
    await expect(page.getByTestId('status-dirty')).toHaveText('Saved');
  });

  test('@smoke a damaged project is refused and the project on screen stays', async ({ page }, info) => {
    await openApp(page);
    const path = info.outputPath('broken.hexdio');
    const { writeFileSync } = await import('node:fs');
    writeFileSync(path, '{"format_version": 2, "grid": ');
    await chooseFile(page, () => page.getByTestId('open').click(), path);
    await expect(page.getByTestId('message-dialog')).toContainText('broken.hexdio could not be opened: not valid JSON');
    await page.getByTestId('message-ok').click();
    expect((await hdc(page, (h) => h.project())).cols).toBe(8);
  });

  test('@smoke a core 3MF (not a PrusaSlicer project) gives colors, but the Export panel says its template is unused (D27, D28)', async ({ page }) => {
    await openApp(page);
    const model =
      '<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">' +
      '<resources><basematerials id="1"><base name="Red" displaycolor="#FF0000"/><base name="Blue" displaycolor="#0000FF"/></basematerials></resources><build/></model>';
    const bytes = zipSync({ '3D/3dmodel.model': strToU8(model) });
    expect(await hdc(page, (h, data) => h.store.importColorBytes('core.3mf', new Uint8Array(data)), Array.from(bytes))).toBe(true);
    const status = page.getByTestId('template-status');
    await expect(status).toContainText('Template: core.3mf (unused: not a PrusaSlicer project)');
    await expect(status).toHaveAttribute('title', /runs standalone/);
    await page.getByTestId('export-3mf').click();
    await expect(page.getByTestId('export-summary')).toContainText('is not a PrusaSlicer project');
  });

  test('@smoke importing colors from both PrusaSlicer projects, then Export 3MF in template mode maps the extruders', async ({ page }) => {
    await openApp(page);
    await needView(page);
    await buildSomething(page);

    // The counts the unit tests and the Python app found: 13 and 21 colors.
    for (const [file, found] of [['mini_test.3mf', 13], ['hex_zestaw_kolorow.3mf', 21]] as const) {
      const path = join(PRUSA_FILES, file);
      const expected = readThreeMfColors(readFileSync(path), file);
      expect(expected).toHaveLength(found);
      await chooseFile(page, () => page.getByTestId('import-colors').click(), path);
      await expect(page.getByTestId('template-status')).toContainText(file);
      await expect(page.getByTestId('toast').filter({ hasText: `Imported ${found} color(s) from ${file}` })).toBeVisible();
      const colors = await palette(page);
      // Every color of the file is in the palette, pinned to its slot (D23, D24), and every imported color is one of the file's.
      for (const c of expected) {
        expect(colors.find((p) => p.rgb.join() === c.rgb.join()), `${file} ${c.name}`).toMatchObject({ source: 'imported', importIndex: c.slot });
      }
      const imported = colors.filter((c) => c.source === 'imported');
      expect(imported).toHaveLength(expected.length);
    }
    // The second file re-pinned the colors the first had brought in (D24): this one was mini_test's slot 5.
    await expect(page.getByTestId('toast').filter({ hasText: "8 palette color(s) now follow the file's extruder slots." })).toBeVisible();

    await closeToasts(page);
    // Paint a top with (17, 224, 114), slot 8 in hex_zestaw_kolorow.3mf, and a wall with Extruder 3 (slot 2).
    const green = await pickColor(page, [17, 224, 114]);
    expect(green.importIndex).toBe(8);
    await clickHex(page, 1, 1);
    await page.getByTestId('paint-walls').check();
    const blue = await pickColor(page, [0, 43, 215]);
    await clickHex(page, 5, 6);
    await page.getByTestId('paint-walls').uncheck();
    const p = await hdc(page, (h) => h.project());
    expect(p.faceRef[1 * 8 + 1]).toBe(green.id);
    expect(p.wallRef[5 * 8 + 6]).toBe(blue.id);

    const download = await downloadFrom(page, 'export-3mf');
    expect(download.suggestedFilename()).toBe('Untitled.3mf');
    await expect(page.getByTestId('export-summary')).toContainText('Reused hex_zestaw_kolorow.3mf as the printer/extruder template.');
    const zip = unzipSync(await downloadBytes(download));
    const template = unzipSync(readFileSync(join(PRUSA_FILES, 'hex_zestaw_kolorow.3mf')));
    // D27: the printer profile is the template's, byte for byte; the model and its config are new.
    expect(Buffer.from(zip['Metadata/Slic3r_PE.config']).equals(Buffer.from(template['Metadata/Slic3r_PE.config']))).toBe(true);
    expect(Object.keys(zip).filter((n) => n.startsWith('Metadata/thumbnail'))).toEqual([]);
    const config = strFromU8(zip['Metadata/Slic3r_PE_model.config']);
    const volumes = [...config.matchAll(/<volume firstid="(\d+)" lastid="(\d+)">\s*<metadata type="volume" key="name" value="([^"]*)"\/>[\s\S]*?key="extruder" value="(\d+)"/g)].map((m) => ({ first: +m[1], last: +m[2], name: m[3], extruder: +m[4] }));
    expect(volumes.length).toBeGreaterThanOrEqual(3);
    expect(volumes).toContainEqual(expect.objectContaining({ name: green.name, extruder: 9 }));
    expect(volumes).toContainEqual(expect.objectContaining({ name: 'Extruder 3', extruder: 3 }));
    // An imported color prints on its slot's extruder; any other on the nearest imported color's (§11.2). Names
    // can repeat (kept colors keep the first file's names), so a volume may be any color of its name.
    const imported = p.palette.filter((c) => c.source === 'imported');
    const extruderOf = (color: (typeof p.palette)[number]): number => {
      if (color.source === 'imported') return color.importIndex! + 1;
      const d = (c: { rgb: number[] }): number => c.rgb.reduce((s, x, i) => s + (x - color.rgb[i]) ** 2, 0);
      return imported.reduce((best, c) => (d(c) < d(best) ? c : best)).importIndex! + 1;
    };
    for (const v of volumes) {
      const named = p.palette.filter((c) => c.name === v.name);
      expect(named.map(extruderOf), v.name).toContain(v.extruder);
    }
    // The volumes are contiguous and cover every triangle of the model.
    const model = strFromU8(zip['3D/3dmodel.model']);
    const triangles = (model.match(/<triangle /g) ?? []).length;
    expect(volumes[0].first).toBe(0);
    for (let i = 1; i < volumes.length; i++) expect(volumes[i].first).toBe(volumes[i - 1].last + 1);
    expect(volumes.at(-1)!.last).toBe(triangles - 1);
  });

  test('@smoke Export STL downloads a watertight binary STL', async ({ page }) => {
    await openApp(page);
    await needView(page);
    await buildSomething(page);
    const download = await downloadFrom(page, 'export-stl');
    expect(download.suggestedFilename()).toBe('Untitled.stl');
    const stl = readBinaryStl(await downloadBytes(download));
    const report = checkMesh(stl.positions, stl.triangles);
    expect(report).toMatchObject({ watertight: true, windingConsistent: true, bodies: 1, openEdges: 0 });
    expect(report.volume).toBeGreaterThan(0);
    await expect(page.getByTestId('export-summary')).toContainText(`Wrote Untitled.stl`);
    await expect(page.getByTestId('export-summary')).toContainText(`${stl.triangleCount} triangles`);
    // The model is 8×8 hexes, 2 levels at its highest: 2 × 5.5 + 2 mm tall.
    expect(report.bounds.max[2] - report.bounds.min[2]).toBeCloseTo(13, 4);
  });

  test('@smoke New asks before discarding unsaved changes', async ({ page }) => {
    await openApp(page);
    await needView(page);
    await clickHex(page, 4, 4);
    await page.getByTestId('new').click();
    const guard = page.getByTestId('unsaved-dialog');
    await expect(guard).toBeVisible();
    await page.getByTestId('unsaved-cancel').click();
    await expect(guard).toBeHidden();
    await expect(page.getByTestId('new-project-dialog')).toBeHidden();
    expect(await level(page, 4, 4)).toBe(1);

    await page.getByTestId('new').click();
    await page.getByTestId('unsaved-discard').click();
    await expect(page.getByTestId('new-project-dialog')).toBeVisible();
    await page.getByTestId('new-cols').fill('4');
    await page.getByTestId('new-rows').fill('3');
    await page.getByTestId('new-project-ok').click();
    await expect(page.getByTestId('status-hexes')).toHaveText('12 hexes');
    await expect(page.getByTestId('status-dirty')).toHaveText('Saved');

    // A clean project is replaced without asking.
    await page.getByTestId('new').click();
    await expect(page.getByTestId('new-project-dialog')).toBeVisible();
    await expect(guard).toBeHidden();
  });

  test('@smoke the autosave restores the project after a reload', async ({ page }) => {
    await openApp(page);
    await needView(page);
    await clickHex(page, 6, 2);
    await clickHex(page, 6, 2);
    await page.getByTestId('palette-row-8').click();
    await clickHex(page, 6, 2);
    const before = await hdc(page, (h) => h.project());
    // The page asks before it is left with unsaved changes.
    const asked: string[] = [];
    page.on('dialog', (d) => {
      asked.push(d.type());
      void d.accept();
    });
    await page.reload();
    await waitForApp(page);
    await expect(page.getByTestId('status-note')).toHaveText('Restored from autosave');
    expect(await hdc(page, (h) => h.project())).toEqual(before);
    // The restored changes are still unsaved.
    await expect(page.getByTestId('status-dirty')).toHaveText('Modified *');
    expect(asked).toEqual(['beforeunload']);
    await nextFrame(page);
    // The note sits next to the hover readout, which still follows the pointer (§8.7).
    const p = await hexPoint(page, 3, 3);
    await page.mouse.move(p.x, p.y);
    await expect(page.getByTestId('status-hover')).toHaveText('Hover: (3, 3) · level 0');
    await expect(page.getByTestId('status-note')).toHaveText('Restored from autosave');
  });

  test('@smoke after a save the hover readout still shows, next to the "Saved" note (§8.7)', async ({ page }) => {
    await openApp(page);
    await needView(page);
    await clickHex(page, 5, 5);
    await hdc(page, (h) => h.store.saveProjectAs('castle'));
    await expect(page.getByTestId('status-note')).toHaveText('Saved castle.hexdio');
    const p = await hexPoint(page, 5, 5);
    await page.mouse.move(p.x, p.y);
    await expect(page.getByTestId('status-hover')).toHaveText('Hover: (5, 5) · level 1');
    await expect(page.getByTestId('status-note')).toHaveText('Saved castle.hexdio');
  });
});
