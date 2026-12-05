// The session (DESIGN.md §6, §8; PLAN.md D7, D10, D13, D15, D20, D21, D22, D25, D26, D28, D30, D31, D35).
// Ports tests/ui/test_file_actions.py, test_tool_palette.py, test_palette_panel.py, test_settings_panel.py and
// test_export_3mf.py to the store, which is everything those Qt widgets did minus the widgets.
import type { ManifoldToplevel } from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { AUTOSAVE_DELAY_MS, LAUNCH_GRID, Store, buildProject } from '../../../src/app/store';
import { AUTOSAVE_KEY, MemoryStorage, RECENT_KEY, THEME_KEY, LAYOUT_KEY } from '../../../src/app/storage';
import { AdjustLevels } from '../../../src/core/editing';
import { loadProject, saveProject } from '../../../src/core/io/projectFile';
import { listZip } from '../../../src/core/io/zip';
import { readThreeMfColors } from '../../../src/core/io/threemfRead';
import { writeThreeMf } from '../../../src/core/io/threemfWrite';
import { DEFAULT_PARAMETERS, DEFAULT_REF, Project, hexId } from '../../../src/core/model';
import { exportStl } from '../../../src/workers/exportJob';
import { loadManifold } from '../../fixtures/geometry/helpers';
import { makeZip } from '../../fixtures/threemf/helpers';
import { FakeExporter, fileOf, makeStore, testFile } from './helpers';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** The Python tests' fixture project: 3×4 named "Test" with (1, 1) at level 2. */
function makeProject(): Project {
  const p = Project.create({ name: 'Test', cols: 3, rows: 4 });
  p.setLevel([1, 1], 2);
  return p;
}

/** One undoable edit, so the session is dirty (test_file_actions._edit). */
function edit(store: Store): void {
  store.history.push(new AdjustLevels(store.project.value, [0, 0], 1));
}

describe('launch defaults', () => {
  it('8×8 default project, Raise/Lower tool (D10), clean, no file, no template', () => {
    const { store } = makeStore();
    expect(store.project.value.cols).toBe(LAUNCH_GRID);
    expect(store.project.value.rows).toBe(LAUNCH_GRID);
    expect(store.project.value.params).toEqual(DEFAULT_PARAMETERS);
    expect(store.tool.value).toBe('raise');
    expect(store.dirty.value).toBe(false);
    expect(store.fileName.value).toBeNull();
    expect(store.template.value).toBeNull();
    expect(store.activeRef.value).toBe(DEFAULT_REF);
    expect(store.windowTitle.value).toBe('Untitled — Hex Diorama Creator');
    expect(store.hexCountText.value).toBe('64 hexes');
    expect(store.maxHeightText.value).toBe('Max height: 2.0 mm');
    expect(store.hoverText.value).toBe('Hover: —');
    expect(store.dirtyText.value).toBe('Saved');
    expect(store.gridText.value).toBe('8 × 8 (fixed)');
  });

  it('D30: with no autosave the New Project dialog is offered, and the default project is not autosaved', () => {
    const { store, timers, storage } = makeStore();
    expect(store.start()).toBe(false);
    expect(store.newProjectDialog.value).toBe(true);
    timers.advance(AUTOSAVE_DELAY_MS * 2);
    expect(storage.getItem(AUTOSAVE_KEY)).toBeNull();
    store.cancelNewProjectDialog();
    expect(store.newProjectDialog.value).toBe(false);
    expect(store.project.value.cols).toBe(8);
  });

  it('start can skip the offer (the test page does)', () => {
    const { store } = makeStore();
    store.start({ offerNewProject: false });
    expect(store.newProjectDialog.value).toBe(false);
  });
});

describe('dirty state and title (D13, §8.7, test_file_actions.py)', () => {
  it('editing sets dirty; undo back to the saved point is clean again', () => {
    const { store } = makeStore();
    edit(store);
    expect(store.dirty.value).toBe(true);
    expect(store.windowTitle.value).toBe('Untitled * — Hex Diorama Creator');
    expect(store.dirtyText.value).toBe('Modified *');
    store.undo();
    expect(store.dirty.value).toBe(false);
    store.redo();
    expect(store.dirty.value).toBe(true);
  });

  it('editing sets dirty, save clears it, and the title gains the file name', async () => {
    const { store, downloads } = makeStore();
    edit(store);
    expect((store.windowTitle.value.match(/\*/g) ?? []).length).toBe(1);
    expect(await store.saveProjectAs('p')).toBe(true);
    expect(downloads.map((d) => d.fileName)).toEqual(['p.hexdio']);
    expect(store.dirty.value).toBe(false);
    expect(store.windowTitle.value).toBe('Untitled — p.hexdio — Hex Diorama Creator');
  });

  it('D15: an edit that changes nothing leaves the project clean', () => {
    const { store } = makeStore();
    store.history.push(new AdjustLevels(store.project.value, [0, 0], -1));
    expect(store.dirty.value).toBe(false);
    expect(store.canUndo.value).toBe(false);
  });

  it('undo/redo labels follow the stack', () => {
    const { store } = makeStore();
    expect(store.undoLabel.value).toBeNull();
    edit(store);
    expect(store.undoLabel.value).toBe('Raise 1 hex');
    store.undo();
    expect(store.redoLabel.value).toBe('Raise 1 hex');
  });

  it('a rename is an undo step that changes the title (D5); blank becomes Untitled', () => {
    const { store } = makeStore();
    expect(store.renameProject('Castle')).toBeNull();
    expect(store.windowTitle.value).toBe('Castle * — Hex Diorama Creator');
    store.renameProject('   ');
    expect(store.projectName.value).toBe('Untitled');
    store.undo();
    expect(store.projectName.value).toBe('Castle');
  });
});

describe('unsaved-changes guard (§8.8, test_file_actions.py maybe_save)', () => {
  it('clean proceeds without a prompt', async () => {
    const { store } = makeStore();
    expect(await store.confirmLeave()).toBe(true);
    expect(store.dialog.value).toBeNull();
  });

  it('discard proceeds', async () => {
    const { store } = makeStore();
    edit(store);
    const answer = store.confirmLeave();
    expect(store.dialog.value).toEqual({ kind: 'unsaved', projectName: 'Untitled' });
    store.answerUnsaved('discard');
    expect(await answer).toBe(true);
    expect(store.dialog.value).toBeNull();
  });

  it('cancel blocks', async () => {
    const { store } = makeStore();
    edit(store);
    const answer = store.confirmLeave();
    store.answerUnsaved('cancel');
    expect(await answer).toBe(false);
  });

  it('save writes and proceeds (Save As asked, as there is no file yet)', async () => {
    const { store, downloads } = makeStore();
    edit(store);
    const answer = store.confirmLeave();
    store.answerUnsaved('save');
    await flush();
    expect(store.dialog.value).toEqual({ kind: 'saveAs', suggestedName: 'Untitled.hexdio' });
    store.answerSaveAs('saved');
    expect(await answer).toBe(true);
    expect(downloads.map((d) => d.fileName)).toEqual(['saved.hexdio']);
    expect(store.dirty.value).toBe(false);
  });

  it('choosing Save and then cancelling the save dialog cancels the whole action', async () => {
    const { store, downloads } = makeStore();
    edit(store);
    const answer = store.confirmLeave();
    store.answerUnsaved('save');
    await flush();
    store.answerSaveAs(null);
    expect(await answer).toBe(false);
    expect(downloads).toEqual([]);
    expect(store.dirty.value).toBe(true);
  });

  it('save with a file name already saves without asking', async () => {
    const { store, downloads } = makeStore();
    await store.saveProjectAs('a.hexdio');
    edit(store);
    const answer = store.confirmLeave();
    store.answerUnsaved('save');
    expect(await answer).toBe(true);
    expect(downloads.map((d) => d.fileName)).toEqual(['a.hexdio', 'a.hexdio']);
  });

  it('a second question answers the first one "cancel"', async () => {
    const { store } = makeStore();
    edit(store);
    const first = store.confirmLeave();
    const second = store.confirmLeave();
    expect(await first).toBe(false);
    store.answerUnsaved('discard');
    expect(await second).toBe(true);
  });

  it('answers of the wrong kind are ignored', async () => {
    const { store } = makeStore();
    edit(store);
    const answer = store.confirmLeave();
    store.answerSaveAs('x');
    expect(store.dialog.value?.kind).toBe('unsaved');
    store.answerUnsaved('discard');
    expect(await answer).toBe(true);
  });
});

describe('New Project (§8.3)', () => {
  it('new then save reloads equal (test_new_then_save_reloads_equal)', async () => {
    const { store, text } = makeStore();
    expect(await store.openNewProjectDialog()).toBe(true);
    expect(store.newProjectDialog.value).toBe(true);
    expect(store.submitNewProject({ name: 'Test', cols: 3, rows: 4 })).toBeNull();
    expect(store.newProjectDialog.value).toBe(false);
    expect(store.project.value.name).toBe('Test');
    store.history.push(new AdjustLevels(store.project.value, [1, 1], 2));
    const saving = store.saveProject();
    store.answerSaveAs('proj.hexdio');
    expect(await saving).toBe(true);
    const reloaded = loadProject(text()).project;
    expect([reloaded.cols, reloaded.rows]).toEqual([3, 4]);
    expect(reloaded.levelAt(1, 1)).toBe(2);
    expect(reloaded.params).toEqual(DEFAULT_PARAMETERS);
  });

  it('validation errors keep the dialog open and change nothing', () => {
    const { store } = makeStore();
    store.newProjectDialog.value = true;
    const before = store.project.value;
    expect(store.submitNewProject({ cols: 0, rows: 4 })).toMatch(/cols/);
    expect(store.submitNewProject({ cols: 51, rows: 4 })).toMatch(/cols/);
    expect(store.submitNewProject({ cols: 4, rows: 4, params: { groove_width_mm: 9 } })).toMatch(/groove_width_mm must be < hex_width_mm/);
    expect(store.newProjectDialog.value).toBe(true);
    expect(store.project.value).toBe(before);
  });

  it('a blank name becomes "Untitled"; parameters are taken', () => {
    expect(buildProject({ name: '  ', cols: 2, rows: 2 }).name).toBe('Untitled');
    expect(buildProject({ cols: 2, rows: 2, params: { hex_width_mm: 12 } }).params.hex_width_mm).toBe(12);
  });

  it('File → New asks first when dirty; cancelling keeps the dialog closed', async () => {
    const { store } = makeStore();
    edit(store);
    const opened = store.openNewProjectDialog();
    store.answerUnsaved('cancel');
    expect(await opened).toBe(false);
    expect(store.newProjectDialog.value).toBe(false);
  });

  it('a new project replaces the project and its undo stack, selection, template and hover (§6.1, D7)', async () => {
    const { store } = makeStore();
    store.setTool('select');
    store.selection.add([1, 2]);
    store.setHover(3);
    store.importColorBytes('mini_test.3mf', testFile('mini_test.3mf'));
    expect(store.template.value).not.toBeNull();
    expect(store.dirty.value).toBe(true);
    const ok = store.newProject({ cols: 2, rows: 3 });
    expect(store.dialog.value).not.toBeNull();
    store.answerUnsaved('discard');
    expect(await ok).toBe(true);
    expect(store.project.value.hexCount).toBe(6);
    expect(store.history.count).toBe(0);
    expect(store.selectionCount.value).toBe(0);
    expect(store.template.value).toBeNull();
    expect(store.hover.value).toBeNull();
    expect(store.dirty.value).toBe(false);
    expect(store.fileName.value).toBeNull();
  });
});

describe('open (§8.8, D38)', () => {
  it('open loads and adds the project to Recent projects (test_open_loads_and_adds_recent)', async () => {
    const { store } = makeStore();
    edit(store);
    const opened = store.openFile(fileOf('open_me.hexdio', saveProject(makeProject())));
    store.answerUnsaved('discard');
    expect(await opened).toBe(true);
    expect(store.project.value.levelAt(1, 1)).toBe(2);
    expect(store.fileName.value).toBe('open_me.hexdio');
    expect(store.recent.value.map((r) => r.fileName)).toEqual(['open_me.hexdio']);
    expect(store.dirty.value).toBe(false);
    expect(store.windowTitle.value).toBe('Test — open_me.hexdio — Hex Diorama Creator');
  });

  it('cancelling the guard opens nothing', async () => {
    const { store } = makeStore();
    edit(store);
    const before = store.project.value;
    const opened = store.openFile(fileOf('x.hexdio', saveProject(makeProject())));
    store.answerUnsaved('cancel');
    expect(await opened).toBe(false);
    expect(store.project.value).toBe(before);
  });

  it('a refused file shows the reason and leaves the project as it was', async () => {
    const { store } = makeStore();
    const before = store.project.value;
    expect(await store.openFile(fileOf('bad.hexdio', '{"format_version": 2, "grid": '))).toBe(false);
    expect(store.project.value).toBe(before);
    const m = store.messages.value.at(-1)!;
    expect(m.kind).toBe('error');
    expect(m.title).toBe('Open failed');
    expect(m.lines[0]).toMatch(/^bad\.hexdio could not be opened: not valid JSON/);
    expect(store.recent.value).toEqual([]);
  });

  it('a repaired file opens and lists the warnings (§8.8)', async () => {
    const { store } = makeStore();
    const json = JSON.parse(saveProject(makeProject())) as { levels: number[][] };
    json.levels[0][0] = -3;
    expect(await store.openFile(fileOf('rep.hexdio', JSON.stringify(json)))).toBe(true);
    const m = store.messages.value.at(-1)!;
    expect(m.kind).toBe('warning');
    expect(m.title).toBe('Project loaded with repairs');
    expect(m.lines).toContain('clamped 1 negative level(s) to 0');
  });

  it('other file types are refused with a message', async () => {
    const { store } = makeStore();
    expect(await store.openFile(fileOf('model.stl', 'solid'))).toBe(false);
    expect(store.messages.value.at(-1)!.lines[0]).toMatch(/neither a project/);
  });

  it('a .3mf opened as a file imports its colors instead, without the guard', async () => {
    const { store } = makeStore();
    edit(store);
    expect(await store.openFile(fileOf('hex_zestaw_kolorow.3mf', testFile('hex_zestaw_kolorow.3mf')))).toBe(true);
    expect(store.dialog.value).toBeNull();
    expect(store.paletteColors.value.some((c) => c.source === 'imported')).toBe(true);
  });
});

describe('save and Save As (§8.8)', () => {
  it('Save with no file yet behaves as Save As, suggesting the project name', async () => {
    const { store, downloads, text } = makeStore();
    store.renameProject('Castle Hill');
    const saved = store.saveProject();
    expect(store.dialog.value).toEqual({ kind: 'saveAs', suggestedName: 'Castle Hill.hexdio' });
    store.answerSaveAs('castle');
    expect(await saved).toBe(true);
    expect(downloads[0].fileName).toBe('castle.hexdio');
    expect(downloads[0].mime).toBe('application/json');
    // The file is the Python-compatible pretty format, not the compact autosave form.
    expect(text()).toBe(saveProject(store.project.value));
    expect(store.fileName.value).toBe('castle.hexdio');
    expect(store.statusNote.value).toBe('Saved castle.hexdio');
  });

  it('Save As suggests the current file name', async () => {
    const { store } = makeStore();
    await store.saveProjectAs('one.hexdio');
    const again = store.saveProjectAs();
    expect(store.dialog.value).toEqual({ kind: 'saveAs', suggestedName: 'one.hexdio' });
    store.answerSaveAs('   ');
    expect(await again).toBe(false);
  });

  it('saving changes nothing on the project, and adds it to Recent projects (D31)', async () => {
    const { store } = makeStore();
    const before = saveProject(store.project.value);
    await store.saveProjectAs('a');
    expect(saveProject(store.project.value)).toBe(before);
    expect(store.recent.value[0]).toMatchObject({ fileName: 'a.hexdio', projectName: 'Untitled', savedAt: '2026-12-05T12:00:00.000Z' });
    expect(loadProject(store.recent.value[0].json).project.hexCount).toBe(64);
  });

  it('a failing download is reported and the project stays dirty', async () => {
    const { store } = makeStore({
      save: () => {
        throw new Error('blocked');
      },
    });
    edit(store);
    expect(await store.saveProjectAs('x')).toBe(false);
    expect(store.dirty.value).toBe(true);
    expect(store.messages.value.at(-1)).toMatchObject({ kind: 'error', title: 'Save failed' });
  });

  it('D13: saving while a stroke is held closes it first, so the clean position is the state saved', async () => {
    const { store, text } = makeStore();
    const raise = { tool: 'raise', button: 'primary', paintWalls: false, activeRef: DEFAULT_REF } as const;
    store.strokes.begin(raise, 5);
    expect(await store.saveProjectAs('x')).toBe(true);
    expect(store.strokes.active).toBe(false);
    expect(loadProject(text()).project.level(5)).toBe(1);
    expect(store.dirty.value).toBe(false);
    // The rest of the drag edits nothing, and its release is a no-op.
    store.strokes.enter(6);
    expect(store.strokes.end()).toBe(false);
    expect(store.project.value.level(6)).toBe(0);
    expect(store.dirty.value).toBe(false);
    // Undo leaves the saved state, so the project is modified again (it was clean at a state it is not in).
    store.undo();
    expect(store.project.value.level(5)).toBe(0);
    expect(store.dirty.value).toBe(true);
    store.redo();
    expect(store.dirty.value).toBe(false);
  });

  it('a Select gesture held during a save is left alone: it has nothing to save', async () => {
    const { store } = makeStore();
    store.setTool('select');
    store.strokes.begin({ tool: 'select', button: 'primary', paintWalls: false, activeRef: DEFAULT_REF }, 5);
    expect(await store.saveProjectAs('x')).toBe(true);
    expect(store.selection.size).toBe(0);
    expect(store.strokes.end()).toBe(true);
    expect(store.selection.values()).toEqual([5]);
  });

  it('§8.7: the note after a save sits next to the hover readout, which keeps following the pointer', async () => {
    const { store } = makeStore();
    await store.saveProjectAs('a');
    store.setHover(6);
    expect(store.statusNote.value).toBe('Saved a.hexdio');
    expect(store.hoverText.value).toBe('Hover: (0, 6) · level 0');
  });
});

describe('recent projects (D31)', () => {
  it('reopening loads the snapshot; most recent first; de-duplicated by file name', async () => {
    const { store } = makeStore();
    await store.openFile(fileOf('a.hexdio', saveProject(makeProject())));
    await store.openFile(fileOf('b.hexdio', saveProject(Project.create({ cols: 2, rows: 2 }))));
    expect(store.recent.value.map((r) => r.fileName)).toEqual(['b.hexdio', 'a.hexdio']);
    expect(await store.openRecent('a.hexdio')).toBe(true);
    expect(store.project.value.levelAt(1, 1)).toBe(2);
    expect(store.fileName.value).toBe('a.hexdio');
    expect(store.recent.value.map((r) => r.fileName)).toEqual(['a.hexdio', 'b.hexdio']);
  });

  it('is guarded, survives a reload of the page, and drops a snapshot that no longer loads', async () => {
    const storage = new MemoryStorage();
    const first = makeStore({}, storage).store;
    await first.openFile(fileOf('a.hexdio', saveProject(makeProject())));
    const { store } = makeStore({}, storage);
    expect(store.recent.value.map((r) => r.fileName)).toEqual(['a.hexdio']);
    edit(store);
    const reopened = store.openRecent('a.hexdio');
    expect(store.dialog.value?.kind).toBe('unsaved');
    store.answerUnsaved('discard');
    expect(await reopened).toBe(true);

    storage.setItem(RECENT_KEY, JSON.stringify([{ fileName: 'broken.hexdio', projectName: 'x', savedAt: '', json: '{' }]));
    const third = makeStore({}, storage).store;
    expect(await third.openRecent('broken.hexdio')).toBe(false);
    expect(third.recent.value).toEqual([]);
    expect(third.messages.value.at(-1)!.title).toBe('Open failed');
    expect(await third.openRecent('missing.hexdio')).toBe(false);
  });

  it('with storage blocked the list still grows for the session (page memory), and launch says nothing is kept', async () => {
    const { store } = makeStore({ storage: null });
    for (const name of ['a', 'b', 'c']) await store.openFile(fileOf(`${name}.hexdio`, saveProject(makeProject())));
    expect(store.recent.value.map((r) => r.fileName)).toEqual(['c.hexdio', 'b.hexdio', 'a.hexdio']);
    store.forgetRecent('b.hexdio');
    expect(store.recent.value.map((r) => r.fileName)).toEqual(['c.hexdio', 'a.hexdio']);
    expect(await store.openRecent('a.hexdio')).toBe(true);
    expect(store.storageAvailable).toBe(false);
    expect(store.start({ offerNewProject: false })).toBe(false);
    expect(store.messages.value.at(-1)).toMatchObject({ kind: 'info', title: 'Browser storage is blocked' });
  });

  it('launch with working storage queues no such message', () => {
    const { store } = makeStore();
    store.start({ offerNewProject: false });
    expect(store.messages.value).toEqual([]);
  });
});

describe('tools (§6.2, D10, test_tool_palette.py)', () => {
  it('selecting a tool updates the state; tools are exclusive', () => {
    const { store } = makeStore();
    store.setTool('paint');
    expect(store.tool.value).toBe('paint');
    store.setTool('select');
    expect(store.tool.value).toBe('select');
  });

  it('leaving Select clears the selection; entering it does not', () => {
    const { store } = makeStore();
    store.selection.add([1, 2, 3]);
    store.setTool('select');
    expect(store.selectionCount.value).toBe(3);
    store.setTool('raise');
    expect(store.selectionCount.value).toBe(0);
  });

  it('clicking a palette row switches to Paint, except in Select (D10)', () => {
    const { store } = makeStore();
    const id = store.paletteColors.value[1].id;
    store.clickPaletteRow(id);
    expect(store.tool.value).toBe('paint');
    expect(store.activeRef.value).toBe(id);
    store.setTool('select');
    store.selection.add(5);
    store.clickPaletteRow(store.paletteColors.value[2].id);
    expect(store.tool.value).toBe('select');
    expect(store.selectionCount.value).toBe(1);
  });

  it('D10: color events never switch the tool (the Python app jumped to Paint on undoing a paint stroke)', () => {
    const { store } = makeStore();
    store.history.push(new AdjustLevels(store.project.value, [0, 0], 1));
    store.addColor([1, 2, 3]);
    store.undo();
    store.setColorRgb(store.paletteColors.value[0].id, [9, 9, 9]);
    store.undo();
    expect(store.tool.value).toBe('raise');
  });

  it('Paint walls toggles the paint target', () => {
    const { store } = makeStore();
    store.togglePaintWalls();
    expect(store.paintWalls.value).toBe(true);
    store.setPaintWalls(false);
    expect(store.paintWalls.value).toBe(false);
  });
});

describe('palette (§8.5, test_palette_panel.py)', () => {
  it('the first row paints DEFAULT, another row its id', () => {
    const { store } = makeStore();
    store.clickPaletteRow(store.paletteColors.value[0].id);
    expect(store.activeRef.value).toBe(DEFAULT_REF);
    expect(store.tool.value).toBe('paint');
    const second = store.paletteColors.value[1].id;
    store.clickPaletteRow(second);
    expect(store.activeRef.value).toBe(second);
  });

  it('add appends, selects and is undoable; the default name is the hex code', () => {
    const { store } = makeStore();
    const before = store.paletteColors.value.length;
    expect(store.addColor([10, 20, 30])).toBeNull();
    const added = store.paletteColors.value.at(-1)!;
    expect(store.paletteColors.value).toHaveLength(before + 1);
    expect(added.name).toBe('#0A141E');
    expect(store.activeColorId.value).toBe(added.id);
    expect(store.tool.value).toBe('raise');
    store.undo();
    expect(store.paletteColors.value).toHaveLength(before);
    expect(store.addColor([1, 1, 1], ' New ')).toBeNull();
    expect(store.paletteColors.value.at(-1)!.name).toBe('New');
  });

  it('remove is refused for the last color', () => {
    const { store } = makeStore();
    while (store.paletteColors.value.length > 1) expect(store.removeColor(store.paletteColors.value.at(-1)!.id)).toBeNull();
    expect(store.removeColor(store.paletteColors.value[0].id)).toBe('cannot remove the last palette color');
    expect(store.paletteColors.value).toHaveLength(1);
  });

  it('move reorders and keeps the selection; ↑ at the top and ↓ at the bottom do nothing', () => {
    const { store } = makeStore();
    const target = store.paletteColors.value[2].id;
    store.clickPaletteRow(target);
    store.moveColorUp();
    expect(store.project.value.palette.indexOf(target)).toBe(1);
    expect(store.activeColorId.value).toBe(target);
    store.moveColorUp();
    store.moveColorUp();
    expect(store.project.value.palette.indexOf(target)).toBe(0);
    // Two real moves; ↑ at the top recorded nothing.
    expect(store.history.count).toBe(2);
    store.moveColorDown(store.paletteColors.value.at(-1)!.id);
    expect(store.history.count).toBe(2);
  });

  it('moving the active color to position 0 makes it paint DEFAULT (selection kept by id)', () => {
    const { store } = makeStore();
    const target = store.paletteColors.value[3].id;
    store.clickPaletteRow(target);
    store.moveColor(target, 0);
    expect(store.activeColorId.value).toBe(target);
    expect(store.activeRef.value).toBe(DEFAULT_REF);
  });

  it('§6.2: removing the active color falls back to DEFAULT; its undo does not bring the selection back', () => {
    const { store } = makeStore();
    const id = store.paletteColors.value[4].id;
    store.clickPaletteRow(id);
    expect(store.removeColor()).toBeNull();
    expect(store.activeRef.value).toBe(DEFAULT_REF);
    expect(store.activeColorId.value).toBe(store.paletteColors.value[0].id);
    store.undo();
    expect(store.project.value.palette.contains(id)).toBe(true);
    expect(store.activeRef.value).toBe(DEFAULT_REF);
  });

  it('undoing an add of the active color falls back too', () => {
    const { store } = makeStore();
    store.addColor([5, 5, 5], 'X');
    store.undo();
    expect(store.activeRef.value).toBe(DEFAULT_REF);
  });

  it('edit and rename, with consecutive RGB edits of one color merged into one step', () => {
    const { store } = makeStore();
    const id = store.paletteColors.value[1].id;
    store.setColorRgb(id, [1, 2, 3]);
    store.setColorRgb(id, [4, 5, 6]);
    expect(store.history.count).toBe(1);
    store.renameColor(id, 'Moss');
    expect(store.project.value.palette.byId(id)).toMatchObject({ rgb: [4, 5, 6], name: 'Moss' });
    expect(store.setColorRgb(999, [0, 0, 0])).toMatch(/999/);
  });

  it('Groove → selected stores DEFAULT for position 0 and the id otherwise', () => {
    const { store } = makeStore();
    store.addColor([9, 9, 9], 'Groove');
    const id = store.activeColorId.value;
    expect(store.grooveToSelected()).toBeNull();
    expect(store.project.value.grooveRef).toBe(id);
    store.clickPaletteRow(store.paletteColors.value[0].id);
    store.grooveToSelected();
    expect(store.grooveRef.value).toBe(DEFAULT_REF);
  });

  it('palette signals follow undo', () => {
    const { store } = makeStore();
    const n = store.paletteColors.value.length;
    store.addColor([5, 5, 5], 'X');
    store.undo();
    expect(store.paletteColors.value).toHaveLength(n);
  });
});

describe('project settings (§8.6, D4, test_settings_panel.py)', () => {
  it('a change pushes a command and undo restores it', () => {
    const { store } = makeStore();
    expect(store.setParameter('hex_width_mm', 10)).toBeNull();
    expect(store.history.count).toBe(1);
    expect(store.params.value.hex_width_mm).toBe(10);
    store.undo();
    expect(store.params.value.hex_width_mm).toBe(8);
  });

  it('an invalid value is refused with the message and changes nothing', () => {
    const { store } = makeStore();
    expect(store.setParameter('groove_width_mm', 9)).toBe('groove_width_mm must be < hex_width_mm (9 >= 8)');
    expect(store.history.count).toBe(0);
    expect(store.params.value.groove_width_mm).toBe(0.5);
    expect(store.setParameter('hex_height_mm', Number.NaN)).toMatch(/finite/);
  });

  it('spinning a field is one undo step; spinning back to the start is none (D15)', () => {
    const { store } = makeStore();
    store.setParameter('hex_height_mm', 6);
    store.setParameter('hex_height_mm', 6.5);
    expect(store.history.count).toBe(1);
    store.setParameter('hex_height_mm', 5.5);
    expect(store.history.count).toBe(0);
    expect(store.dirty.value).toBe(false);
  });

  it('max height follows levels and parameters', () => {
    const { store } = makeStore();
    edit(store);
    expect(store.maxHeightText.value).toBe('Max height: 7.5 mm');
    store.setParameter('hex_height_mm', 10);
    expect(store.maxHeightMm.value).toBe(12);
  });

  it('groove color switch and depth (D4)', () => {
    const { store } = makeStore();
    expect(store.setGrooveColorEnabled(false)).toBeNull();
    expect(store.grooveColorEnabled.value).toBe(false);
    expect(store.setGrooveColorDepth(1.5)).toBeNull();
    store.setGrooveColorDepth(2);
    expect(store.history.count).toBe(2);
    expect(store.grooveColorDepthMm.value).toBe(2);
    expect(store.setGrooveColorDepth(-1)).toMatch(/>= 0/);
  });
});

describe('selection operations (§6.3)', () => {
  it('raise, lower, set level and paint over the selection, each one step', () => {
    const { store } = makeStore();
    const rows = store.project.value.rows;
    store.setTool('select');
    store.selection.add([hexId(0, 0, rows), hexId(1, 0, rows)]);
    expect(store.raiseSelection()).toBe(true);
    expect(store.setSelectionLevel(7)).toBeNull();
    expect(store.project.value.levelAt(1, 0)).toBe(7);
    expect(store.setSelectionLevel(10000)).toMatch(/0\.\.9999/);
    expect(store.lowerSelection()).toBe(true);
    store.clickPaletteRow(store.paletteColors.value[2].id);
    expect(store.paintSelection()).toBe(true);
    expect(store.project.value.faceRefAt(0, 0)).toBe(store.paletteColors.value[2].id);
    store.setPaintWalls(true);
    store.paintSelection();
    expect(store.project.value.wallRefAt(0, 0)).toBe(store.paletteColors.value[2].id);
    expect(store.history.count).toBe(5);
    expect(store.clearSelection()).toBe(true);
    expect(store.raiseSelection()).toBe(false);
  });
});

describe('hover readout (D20)', () => {
  it('shows the hex and refreshes when its level changes, not only when the pointer moves', () => {
    const { store } = makeStore();
    const rows = store.project.value.rows;
    store.setHover(hexId(2, 5, rows));
    expect(store.hoverText.value).toBe('Hover: (2, 5) · level 0');
    store.history.push(new AdjustLevels(store.project.value, [2, 5], 3));
    expect(store.hoverText.value).toBe('Hover: (2, 5) · level 3');
    store.undo();
    expect(store.hoverText.value).toBe('Hover: (2, 5) · level 0');
    store.setHover(null);
    expect(store.hoverText.value).toBe('Hover: —');
  });
});

describe('import colors (§11.3, D7, D21, D22, D25)', () => {
  it('imports the PrusaSlicer test file as one undo step and keeps it as the template', () => {
    const { store } = makeStore();
    expect(store.importColorBytes('hex_zestaw_kolorow.3mf', testFile('hex_zestaw_kolorow.3mf'))).toBe(true);
    expect(store.history.count).toBe(1);
    expect(store.undoLabel.value).toBe('Import colors');
    expect(store.template.value?.fileName).toBe('hex_zestaw_kolorow.3mf');
    const m = store.messages.value.at(-1)!;
    expect(m.title).toBe('Colors imported');
    expect(m.lines[0]).toMatch(/^Imported 21 color\(s\) from hex_zestaw_kolorow\.3mf \(\d+ new, \d+ unused removed\)\.$/);
    expect(m.lines.at(-1)).toMatch(/reuse hex_zestaw_kolorow\.3mf/);
  });

  it('a slicer config with new colors adds imported swatches (test_import_colors_adds_imported_swatches)', async () => {
    const { store } = makeStore();
    const src = makeZip({ 'Metadata/Slic3r_PE.config': 'filament_colour = #112233;#445566\n' });
    expect(await store.importColors(fileOf('src.3mf', src))).toBe(true);
    const rgbs = store.paletteColors.value.map((c) => c.rgb.join(','));
    expect(rgbs).toContain('17,34,51');
    expect(rgbs).toContain('68,85,102');
    expect(store.messages.value.at(-1)!.lines[0]).toMatch(/Imported/);
  });

  it('D21: a file without colors changes nothing, says so, and sets no template', () => {
    const { store } = makeStore();
    const empty = makeZip({ '3D/3dmodel.model': '<?xml version="1.0"?><model xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources/><build/></model>' });
    expect(store.importColorBytes('empty.3mf', empty)).toBe(false);
    expect(store.template.value).toBeNull();
    expect(store.history.count).toBe(0);
    expect(store.messages.value.at(-1)!.lines).toEqual(['No colors found in empty.3mf.']);
  });

  it('D22: a read failure is reported and changes nothing', () => {
    const { store } = makeStore();
    expect(store.importColorBytes('junk.3mf', new TextEncoder().encode('not a zip'))).toBe(false);
    const m = store.messages.value.at(-1)!;
    expect(m).toMatchObject({ kind: 'error', title: 'Import failed' });
    expect(m.lines[0]).toBe('junk.3mf is not a 3MF file: it is not a ZIP archive.');
    expect(store.template.value).toBeNull();
  });

  it('D15: importing the same file twice records one step', () => {
    const { store } = makeStore();
    store.importColorBytes('mini_test.3mf', testFile('mini_test.3mf'));
    expect(store.importColorBytes('mini_test.3mf', testFile('mini_test.3mf'))).toBe(false);
    expect(store.history.count).toBe(1);
    expect(store.messages.value.at(-1)!.lines[0]).toMatch(/nothing changed/);
  });

  it('§13.2: undoing a second import brings back the first file as the template, so its pins export on its extruders', () => {
    const { store } = makeStore();
    const a = makeZip({ 'Metadata/Slic3r_PE.config': 'extruder_colour = #FF0000;#0000FF\n' });
    const b = makeZip({ 'Metadata/Slic3r_PE.config': 'extruder_colour = #0000FF;#00FF00\n' });
    expect(store.importColorBytes('a.3mf', a)).toBe(true);
    const red = store.paletteColors.value.find((c) => c.rgb.join(',') === '255,0,0')!;
    store.clickPaletteRow(red.id);
    store.strokes.begin({ tool: 'paint', button: 'primary', paintWalls: false, activeRef: store.activeRef.value }, 0);
    store.strokes.end();
    expect(store.importColorBytes('b.3mf', b)).toBe(true);
    expect(store.template.value?.fileName).toBe('b.3mf');
    expect(store.undoLabel.value).toBe('Import colors');

    store.undo();
    expect(store.template.value?.fileName).toBe('a.3mf');
    const pinned = store.paletteColors.value.filter((c) => c.importIndex !== undefined).map((c) => [c.rgb.join(','), c.importIndex]);
    expect(pinned).toEqual([
      ['255,0,0', 0],
      ['0,0,255', 1],
    ]);
    // The export puts red on extruder 1 of a.3mf, which is red there.
    const { summary } = writeThreeMf(store.project.value, { template: store.template.value });
    expect(summary.mode).toBe('template');
    expect(summary.mapping.find((m) => m.rgb.join(',') === '255,0,0')?.extruder).toBe(1);

    store.redo();
    expect(store.template.value?.fileName).toBe('b.3mf');
    // Undoing the first import too goes back to no template.
    store.undo();
    store.undo();
    store.undo();
    expect(store.template.value).toBeNull();
  });

  it('an import that changes nothing still makes its file the template (its pins match it already)', () => {
    const { store } = makeStore();
    const a = makeZip({ 'Metadata/Slic3r_PE.config': 'extruder_colour = #FF0000;#0000FF\n' });
    store.importColorBytes('a.3mf', a);
    expect(store.importColorBytes('a2.3mf', a)).toBe(false);
    expect(store.history.count).toBe(1);
    expect(store.template.value?.fileName).toBe('a2.3mf');
  });

  it('an import ends an open stroke first, so it is a step of its own', () => {
    const { store } = makeStore();
    store.strokes.begin({ tool: 'raise', button: 'primary', paintWalls: false, activeRef: DEFAULT_REF }, 0);
    store.importColorBytes('mini_test.3mf', testFile('mini_test.3mf'));
    expect(store.strokes.active).toBe(false);
    expect(store.history.count).toBe(2);
  });
});

describe('STL export (§10, D37)', () => {
  let wasm: ManifoldToplevel;
  beforeAll(async () => {
    wasm = await loadManifold();
  });

  it('runs the export, downloads <name>.stl and shows the summary', async () => {
    const exporter = new FakeExporter((src) => exportStl(wasm, src));
    const { store, downloads } = makeStore({ exporter });
    store.renameProject('Castle');
    edit(store);
    expect(await store.exportStl()).toBe(true);
    expect(exporter.calls).toHaveLength(1);
    expect(downloads.map((d) => [d.fileName, d.mime])).toEqual([['Castle.stl', 'model/stl']]);
    expect(downloads[0].bytes.length).toBe(84 + 50 * Number(/(\d+) triangles/.exec(store.messages.value.at(-1)!.lines[1])![1]));
    const m = store.messages.value.at(-1)!;
    expect(m.title).toBe('Export complete');
    expect(m.lines[0]).toBe('Wrote Castle.stl');
    expect(store.busy.value).toBeNull();
    // Exporting does not touch the saved state.
    expect(store.dirty.value).toBe(true);
  });

  it('a failed export shows the diagnostics and writes nothing (D37)', async () => {
    const exporter = new FakeExporter(() => ({ ok: false, error: 'The fused mesh failed the check.', diagnostics: 'watertight=false, winding_consistent=true, open_edges=3, bodies=1, euler_number=1' }));
    const { store, downloads } = makeStore({ exporter });
    expect(await store.exportStl()).toBe(false);
    expect(downloads).toEqual([]);
    expect(store.messages.value.at(-1)).toMatchObject({ kind: 'error', title: 'Export failed' });
    expect(store.messages.value.at(-1)!.lines.at(-1)).toMatch(/open_edges=3/);
  });

  it('is busy while running, and a second export meanwhile is ignored', async () => {
    let release: (() => void) | null = null;
    const exporter = new FakeExporter(
      (src) =>
        new Promise((resolve) => {
          release = () => resolve(exportStl(wasm, src));
        }),
    );
    const { store } = makeStore({ exporter });
    const first = store.exportStl();
    expect(store.busy.value).toBe('Exporting STL…');
    expect(await store.exportStl()).toBe(false);
    await flush();
    release!();
    expect(await first).toBe(true);
    expect(store.busy.value).toBeNull();
    expect(exporter.calls).toHaveLength(1);
  });

  it('the export sees the project as it was when asked', async () => {
    let release: (() => void) | null = null;
    const exporter = new FakeExporter(() => new Promise((resolve) => (release = () => resolve({ ok: false, error: 'x', diagnostics: '' }))));
    const { store } = makeStore({ exporter });
    const running = store.exportStl();
    edit(store);
    await flush();
    release!();
    await running;
    expect(exporter.calls[0].levels[0]).toBe(0);
  });

  it('without an exporter it says so', async () => {
    const { store } = makeStore();
    expect(await store.exportStl()).toBe(false);
    expect(store.messages.value.at(-1)!.lines[0]).toMatch(/not available/);
  });
});

describe('3MF export (§11, D7, D25, D26, D28)', () => {
  it('standalone: writes a 3MF and reports the colors (test_export_3mf_writes_file_and_reports)', async () => {
    const { store, downloads } = makeStore();
    expect(await store.export3mf()).toBe(true);
    expect(downloads[0].fileName).toBe('Untitled.3mf');
    expect(downloads[0].mime).toBe('model/3mf');
    expect(listZip(downloads[0].bytes).map((e) => e.name)).toContain('3D/3dmodel.model');
    const m = store.messages.value.at(-1)!;
    expect(m.kind).toBe('info');
    expect(m.lines[1]).toMatch(/^\d+ triangles · 2 colors · /);
    expect(m.lines[2]).toBe('Standalone file: each color prints on its own extruder.');
    expect(store.busy.value).toBeNull();
  });

  it('with an imported template, the export reuses it and lists each color\'s extruder (D26, D28)', async () => {
    const { store, downloads } = makeStore();
    store.importColorBytes('mini_test.3mf', testFile('mini_test.3mf'));
    const imported = store.paletteColors.value.find((c) => c.source === 'imported' && store.project.value.palette.indexOf(c.id) > 0)!;
    store.clickPaletteRow(imported.id);
    store.strokes.begin({ tool: 'paint', button: 'primary', paintWalls: false, activeRef: store.activeRef.value }, 0);
    store.strokes.end();
    expect(await store.export3mf()).toBe(true);
    const m = store.messages.value.at(-1)!;
    expect(m.lines[2]).toBe('Reused mini_test.3mf as the printer/extruder template.');
    expect(m.lines).toContain(`${imported.name} (${'#' + imported.rgb.map((v) => v.toString(16).padStart(2, '0').toUpperCase()).join('')}) → extruder ${imported.importIndex! + 1}`);
    // The written file still reads back the template's colors.
    expect(readThreeMfColors(downloads[0].bytes).length).toBeGreaterThan(0);
  });

  it('D7: imported colors without a template (a reopened project) export standalone with a warning', async () => {
    const { store } = makeStore();
    store.importColorBytes('mini_test.3mf', testFile('mini_test.3mf'));
    const text = saveProject(store.project.value);
    // Reopening the saved project starts a session without the template.
    expect(store.openText('reopened.hexdio', text)).toBe(true);
    expect(store.template.value).toBeNull();
    expect(store.paletteColors.value.some((c) => c.source === 'imported')).toBe(true);
    await store.export3mf();
    const m = store.messages.value.at(-1)!;
    expect(m.kind).toBe('warning');
    expect(m.lines.some((l) => l.includes('no template is loaded'))).toBe(true);
  });

  it('D25: after undoing the import the template is not used', async () => {
    const { store } = makeStore();
    store.importColorBytes('mini_test.3mf', testFile('mini_test.3mf'));
    store.undo();
    await store.export3mf();
    expect(store.messages.value.at(-1)!.lines[2]).toBe('Standalone file: each color prints on its own extruder.');
  });
});

describe('autosave and restore (D30)', () => {
  it('writes compact JSON about 1 s after the last change, debounced', () => {
    const { store, storage, timers } = makeStore();
    edit(store);
    timers.advance(AUTOSAVE_DELAY_MS - 1);
    expect(storage.getItem(AUTOSAVE_KEY)).toBeNull();
    edit(store);
    timers.advance(AUTOSAVE_DELAY_MS - 1);
    expect(storage.getItem(AUTOSAVE_KEY)).toBeNull();
    timers.advance(1);
    const saved = JSON.parse(storage.getItem(AUTOSAVE_KEY)!) as { json: string; fileName: string | null; dirty: boolean; savedAt: string };
    expect(saved.json).toBe(saveProject(store.project.value, { compact: true }));
    expect(saved.json).not.toContain('\n');
    expect(saved).toMatchObject({ fileName: null, dirty: true, savedAt: '2026-12-05T12:00:00.000Z' });
    expect(store.autosavePending).toBe(false);
  });

  it('restores silently on launch, with the file name and the modified state', async () => {
    const storage = new MemoryStorage();
    const first = makeStore({}, storage);
    await first.store.saveProjectAs('castle');
    edit(first.store);
    first.store.flushAutosave();

    const { store } = makeStore({}, storage);
    expect(store.start()).toBe(true);
    expect(store.newProjectDialog.value).toBe(false);
    expect(store.statusNote.value).toBe('Restored from autosave');
    expect(store.fileName.value).toBe('castle.hexdio');
    expect(store.project.value.levelAt(0, 0)).toBe(1);
    expect(store.dirty.value).toBe(true);
    expect(store.windowTitle.value).toBe('Untitled * — castle.hexdio — Hex Diorama Creator');
    // Nothing to undo: the stack starts empty, yet the project still differs from the file until it is saved.
    expect(store.canUndo.value).toBe(false);
    await store.saveProject();
    expect(store.dirty.value).toBe(false);
  });

  it('a clean project restores clean; the next edit clears the status note', () => {
    const storage = new MemoryStorage();
    const first = makeStore({}, storage);
    first.store.replaceProject(makeProject(), 'a.hexdio');
    first.timers.advance(AUTOSAVE_DELAY_MS);
    const { store } = makeStore({}, storage);
    store.start();
    expect(store.dirty.value).toBe(false);
    expect(store.project.value.name).toBe('Test');
    edit(store);
    expect(store.statusNote.value).toBeNull();
  });

  it('a damaged autosave is dropped and the New Project dialog is offered', () => {
    const storage = new MemoryStorage();
    storage.setItem(AUTOSAVE_KEY, JSON.stringify({ json: '{"format_version": 99}', fileName: null, dirty: false, savedAt: '' }));
    const { store } = makeStore({}, storage);
    expect(store.start()).toBe(false);
    expect(storage.getItem(AUTOSAVE_KEY)).toBeNull();
    expect(store.newProjectDialog.value).toBe(true);
  });

  it('opening, saving and New write the autosave too', async () => {
    const { store, storage, timers } = makeStore();
    await store.openFile(fileOf('a.hexdio', saveProject(makeProject())));
    timers.advance(AUTOSAVE_DELAY_MS);
    expect(JSON.parse(storage.getItem(AUTOSAVE_KEY)!).fileName).toBe('a.hexdio');
    store.submitNewProject({ cols: 2, rows: 2 });
    timers.advance(AUTOSAVE_DELAY_MS);
    expect(loadProject(JSON.parse(storage.getItem(AUTOSAVE_KEY)!).json).project.hexCount).toBe(4);
  });

  it('a full quota is reported in the status bar, not thrown', () => {
    const storage = new MemoryStorage();
    const { store, timers } = makeStore({}, storage);
    storage.quota = 10;
    edit(store);
    timers.advance(AUTOSAVE_DELAY_MS);
    expect(store.statusNote.value).toMatch(/Autosave failed/);
  });

  it('an autosave that does not fit takes the room of Recent snapshots, oldest first', async () => {
    const storage = new MemoryStorage();
    const { store, timers } = makeStore({}, storage);
    for (const name of ['a', 'b', 'c']) await store.openFile(fileOf(`${name}.hexdio`, saveProject(makeProject())));
    timers.advance(AUTOSAVE_DELAY_MS);
    const used = [AUTOSAVE_KEY, RECENT_KEY, THEME_KEY, LAYOUT_KEY].reduce((n, k) => n + (storage.getItem(k)?.length ?? 0), 0);
    // The same autosave again no longer fits by one character: the oldest snapshot gives up its room.
    storage.quota = used - 1;
    expect(store.writeAutosave()).toBe(true);
    expect(store.statusNote.value).toBeNull();
    expect(store.recent.value.map((r) => r.fileName)).toEqual(['c.hexdio', 'b.hexdio']);
    expect(JSON.parse(storage.getItem(RECENT_KEY)!).map((r: { fileName: string }) => r.fileName)).toEqual(['c.hexdio', 'b.hexdio']);
    expect(JSON.parse(storage.getItem(AUTOSAVE_KEY)!).fileName).toBe('c.hexdio');
  });

  it('an autosave that still does not fit removes the old one, so an older project is never restored as current', async () => {
    const storage = new MemoryStorage();
    const first = makeStore({}, storage);
    await first.store.openFile(fileOf('small.hexdio', saveProject(makeProject())));
    first.timers.advance(AUTOSAVE_DELAY_MS);
    expect(storage.getItem(AUTOSAVE_KEY)).not.toBeNull();
    storage.quota = 200;
    await first.store.openFile(fileOf('big.hexdio', saveProject(Project.create({ name: 'Big', cols: 20, rows: 20 }))));
    first.timers.advance(AUTOSAVE_DELAY_MS);
    expect(first.store.statusNote.value).toMatch(/Autosave failed/);
    expect(storage.getItem(AUTOSAVE_KEY)).toBeNull();

    const { store } = makeStore({}, storage);
    expect(store.start({ offerNewProject: false })).toBe(false);
    expect(store.project.value.name).not.toBe('Test');
  });

  it('with storage blocked nothing is scheduled', () => {
    const { store, timers } = makeStore({ storage: null });
    edit(store);
    expect(timers.size).toBe(0);
    expect(store.storageAvailable).toBe(false);
    expect(store.start()).toBe(false);
  });
});

describe('look and layout', () => {
  it('theme and panel layout persist', () => {
    const storage = new MemoryStorage();
    const { store } = makeStore({}, storage);
    expect(store.theme.value).toBe('dark');
    store.toggleTheme();
    expect(storage.getItem(THEME_KEY)).toBe('light');
    store.setPanelVisible('colors', false);
    store.setSidebarCollapsed(true);
    expect(JSON.parse(storage.getItem(LAYOUT_KEY)!)).toEqual({ panels: { tools: true, colors: false, settings: true }, sidebarCollapsed: true });
    const again = makeStore({}, storage).store;
    expect(again.theme.value).toBe('light');
    expect(again.layout.value.panels.colors).toBe(false);
  });

  it('messages queue and dismiss', () => {
    const { store } = makeStore();
    const a = store.notify({ kind: 'info', title: 'A', lines: [] });
    const b = store.notify({ kind: 'error', title: 'B', lines: ['x'] });
    expect(store.messages.value.map((m) => m.title)).toEqual(['A', 'B']);
    store.dismissMessage(a);
    expect(store.messages.value.map((m) => m.id)).toEqual([b]);
  });
});

describe('revision counters', () => {
  it('events of a replaced project no longer reach the store', () => {
    const { store } = makeStore();
    const old = store.project.value;
    store.replaceProject(Project.create({ cols: 2, rows: 2 }), null);
    const before = store.revision.value;
    old.setLevel([0, 0], 4);
    expect(store.revision.value).toBe(before);
  });

  it('each event kind bumps its own counter and the overall one', () => {
    const { store } = makeStore();
    const r = () => [store.revision.value, store.levelsRevision.value, store.colorsRevision.value, store.paramsRevision.value, store.metaRevision.value];
    edit(store);
    expect(r()).toEqual([1, 1, 0, 0, 0]);
    store.addColor([1, 1, 1]);
    expect(r()).toEqual([2, 1, 1, 0, 0]);
    store.setParameter('hex_width_mm', 9);
    expect(r()).toEqual([3, 1, 1, 1, 0]);
    store.renameProject('N');
    expect(r()).toEqual([4, 1, 1, 1, 1]);
    const p = store.projectRevision.value;
    store.replaceProject(Project.create({ cols: 1, rows: 1 }), null);
    expect(store.projectRevision.value).toBe(p + 1);
    expect(store.hexCount.value).toBe(1);
  });
});
