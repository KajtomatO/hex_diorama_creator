import { batch, computed, signal, type ReadonlySignal, type Signal } from '@preact/signals';
import {
  type Command,
  type EditContext,
  type ImportMergeResult,
  AddColor,
  ChangeParameter,
  MoveColor,
  RemoveColor,
  RenameColor,
  RenameProject,
  SetColorRgb,
  SetGrooveColorDepth,
  SetGrooveColorEnabled,
  SetGrooveRef,
  Selection,
  StrokeController,
  type StrokeTool,
  UndoStack,
  grooveRefForPaletteClick,
  lowerSelection,
  mergeImportedColors,
  paintSelection,
  raiseSelection,
  refForPaletteClick,
  setSelectionLevel,
} from '../core/editing';
import type { GeometrySource } from '../core/geometry';
import { HEXDIO_EXTENSION, ProjectFileError, loadProject, saveProject } from '../core/io/projectFile';
import { ThreeMfReadError, isPrusaLayout, readThreeMfColors } from '../core/io/threemfRead';
import { type ThreeMfTemplate, writeThreeMf } from '../core/io/threemfWrite';
import {
  type ChangeEvent,
  DEFAULT_PROJECT_NAME,
  type PaletteColor,
  type ParamName,
  type Parameters,
  Project,
  type RGB,
  ValidationError,
  cellOf,
  makeParameters,
  rgbToHex,
} from '../core/model';
import type { ExportStlResult } from '../workers/protocol';
import { type SaveBytes, downloadName, fileStem, saveBytes } from './download';
import {
  type HoverInfo,
  type MessageText,
  dirtyText,
  gridText,
  hexCountText,
  hoverText,
  importSummary,
  loadWarnings,
  maxHeightText,
  noColorsFound,
  stlFailure,
  stlSummary,
  threeMfSummaryText,
  windowTitle,
} from './format';
import { AppStorage, type KeyValueStorage, type Layout, MemoryStorage, type RecentProject, type Theme, browserStorage } from './storage';

/** What the store runs the STL export with: the real worker client (workers/exportClient.ts) or a test double. */
export interface StlExporter {
  export(source: GeometrySource): Promise<ExportStlResult>;
}

/** The part of a `File` the store reads, so Node tests can pass their own. */
export interface FileLike {
  readonly name: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface Timers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export const realTimers: Timers = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** Everything the store needs from outside; each has a browser default, and the tests pass their own. */
export interface StoreDeps {
  /** Browser storage; default localStorage. Null where it is blocked: the session then keeps its state in memory. */
  readonly storage?: KeyValueStorage | null;
  /** Default: none, so exportStl reports that the export cannot run. main.tsx passes the worker client. */
  readonly exporter?: StlExporter | null;
  /** Hands a file to the user; default a download link. */
  readonly save?: SaveBytes;
  readonly timers?: Timers;
  readonly now?: () => Date;
  /** Delay between the last change and the autosave (D30). */
  readonly autosaveDelayMs?: number;
}

/** Defaults of the New Project dialog (§8.3). */
export interface NewProjectOptions {
  readonly name?: string;
  readonly cols: number;
  readonly rows: number;
  readonly params?: Partial<Parameters>;
}

/** A question the UI must render and answer through the matching `answer…` method. */
export type DialogRequest =
  /** §8.8 unsaved-changes guard: answer with {@link Store.answerUnsaved}. */
  | { readonly kind: 'unsaved'; readonly projectName: string }
  /** The file name for Save As: answer with {@link Store.answerSaveAs} (null = cancel). */
  | { readonly kind: 'saveAs'; readonly suggestedName: string };

export type UnsavedChoice = 'save' | 'discard' | 'cancel';

/** One entry of the message queue the UI shows (toasts or a dialog). */
export interface AppMessage extends MessageText {
  readonly id: number;
}

export type PanelName = keyof Layout['panels'];

/** Autosave delay after the last change (PLAN.md D30). */
export const AUTOSAVE_DELAY_MS = 1000;

/** Grid of the project shown on launch when nothing is restored (PLAN.md D1). */
export const LAUNCH_GRID = 8;

/**
 * The session (DESIGN.md §3, §6, §8; PLAN.md D7, D10, D13, D20, D30, D31, D33–D35): the project on screen, its
 * undo stack and selection, the active tool and color, the export template, and every action the UI offers. The
 * state is in Preact signals, so components re-render on what they read. The project itself is a mutable object;
 * the revision counters change on each of its events, so a component that reads e.g. `colorsRevision.value`
 * re-renders after every palette change and then reads the project directly.
 *
 * Nothing here touches the DOM, so the tests run it in Node. The viewport binds to it in viewBinding.ts.
 */
export class Store {
  // --- the session ------------------------------------------------------------------------------------------

  /** The project on screen. Replaced (not mutated) by New, Open, Open Recent and the autosave restore. */
  readonly project: Signal<Project>;
  /** One undo stack for the session: New/Open clear it (§6.1). */
  readonly history = new UndoStack();
  /** The selected hexes (§6.3), by hex id. */
  readonly selection = new Selection();
  /** Turns pointer gestures into edits; app/strokes.ts feeds it from the viewport. */
  readonly strokes: StrokeController;

  /** The active tool (§6.2); Raise/Lower by default (D10). Change it with {@link setTool}. */
  readonly tool = signal<StrokeTool>('raise');
  /** Paint target: walls instead of faces (§8.5 "Paint walls"). */
  readonly paintWalls = signal(false);
  /** The palette row that is selected, by color id: the active color. Falls back to position 0 when removed. */
  readonly activeColorId: Signal<number>;
  /**
   * The 3MF colors were last imported from, for the colored export (D7: this session only; D25). Switching it is
   * part of the import's undo step, so undoing an import brings back the template in effect before it.
   */
  readonly template = signal<ThreeMfTemplate | null>(null);
  /** The hex under the pointer, refreshed when its level changes (D20). */
  readonly hover = signal<HoverInfo | null>(null);
  /** The file the project was opened from or last saved as, e.g. "castle.hexdio"; null for a new project. */
  readonly fileName = signal<string | null>(null);

  // --- what the UI renders ----------------------------------------------------------------------------------

  /** Messages waiting to be shown, oldest first; the UI removes each with {@link dismissMessage}. */
  readonly messages = signal<readonly AppMessage[]>([]);
  /** The question the UI must ask now, or null. */
  readonly dialog = signal<DialogRequest | null>(null);
  /** Whether the New Project dialog (§8.3) is open; offered on launch (D30) and by File → New. */
  readonly newProjectDialog = signal(false);
  /** What runs, e.g. "Exporting STL…", or null; the UI disables the export buttons meanwhile. */
  readonly busy = signal<string | null>(null);
  /**
   * A short note for the status bar, e.g. "Restored from autosave", shown next to the hover readout (never in
   * its place, §8.7); cleared by the next edit.
   */
  readonly statusNote = signal<string | null>(null);
  /**
   * The outcome of the last STL or 3MF export of the project on screen (summary or failure), for the Export
   * panel's card. The same message is also queued in {@link messages}. Cleared when the project is replaced.
   */
  readonly lastExport = signal<AppMessage | null>(null);
  readonly theme: Signal<Theme>;
  readonly layout: Signal<Layout>;
  readonly recent: Signal<readonly RecentProject[]>;

  // --- revision counters ------------------------------------------------------------------------------------

  /** Bumped by every project event. */
  readonly revision = signal(0);
  readonly levelsRevision = signal(0);
  readonly colorsRevision = signal(0);
  readonly paramsRevision = signal(0);
  readonly metaRevision = signal(0);
  /** Bumped whenever the project is replaced. */
  readonly projectRevision = signal(0);
  /** Bumped by every change of the undo stack (push, undo, redo, clean, macro). */
  readonly historyRevision = signal(0);
  readonly selectionRevision = signal(0);

  // --- derived ----------------------------------------------------------------------------------------------

  /** The paint reference of the active color: `DEFAULT_REF` for the color at position 0 (§6.2). */
  readonly activeRef: ReadonlySignal<number>;
  /** Changes not saved: the undo stack is off its clean index (D13), or a restored autosave was already modified. */
  readonly dirty: ReadonlySignal<boolean>;
  readonly canUndo: ReadonlySignal<boolean>;
  readonly canRedo: ReadonlySignal<boolean>;
  readonly undoLabel: ReadonlySignal<string | null>;
  readonly redoLabel: ReadonlySignal<string | null>;
  readonly selectionCount: ReadonlySignal<number>;
  readonly projectName: ReadonlySignal<string>;
  readonly params: ReadonlySignal<Parameters>;
  readonly paletteColors: ReadonlySignal<readonly PaletteColor[]>;
  readonly grooveRef: ReadonlySignal<number>;
  readonly grooveColorEnabled: ReadonlySignal<boolean>;
  readonly grooveColorDepthMm: ReadonlySignal<number>;
  readonly hexCount: ReadonlySignal<number>;
  /** `cols × rows (fixed)` for the settings panel (§8.6). */
  readonly gridText: ReadonlySignal<string>;
  readonly maxHeightMm: ReadonlySignal<number>;
  /** Status-bar texts (§8.7). */
  readonly hoverText: ReadonlySignal<string>;
  readonly maxHeightText: ReadonlySignal<string>;
  readonly hexCountText: ReadonlySignal<string>;
  readonly dirtyText: ReadonlySignal<string>;
  /** `{name}{ *}{ — file} — Hex Diorama Creator`; the boot code copies it to document.title. */
  readonly windowTitle: ReadonlySignal<string>;

  private readonly storage: AppStorage;
  /** Whether the storage outlives the page; where it is blocked the store runs on a {@link MemoryStorage}. */
  private readonly persistent: boolean;
  private readonly exporter: StlExporter | null;
  private readonly save: SaveBytes;
  private readonly timers: Timers;
  private readonly now: () => Date;
  private readonly autosaveDelayMs: number;
  private unsubscribeProject: (() => void) | null = null;
  /** A restored autosave that was modified counts as dirty until the next save, new or open. */
  private readonly restoredDirty = signal(false);
  private autosaveTimer: unknown = null;
  /** False while replaceProject clears the stack, so that clear schedules no autosave of its own. */
  private autosaveArmed = true;
  private pendingDialog: { request: DialogRequest; resolve: (answer: unknown) => void } | null = null;
  private nextMessageId = 1;
  /** Bumped by every open, so a file read after a newer one was asked for is dropped. */
  private opens = 0;

  constructor(deps: StoreDeps = {}) {
    const backing = deps.storage === undefined ? browserStorage() : deps.storage;
    this.persistent = backing !== null;
    // Blocked storage falls back to page memory, so Recent projects and the rest still work for the session.
    this.storage = new AppStorage(backing ?? new MemoryStorage());
    this.exporter = deps.exporter ?? null;
    this.save = deps.save ?? saveBytes;
    this.timers = deps.timers ?? realTimers;
    this.now = deps.now ?? (() => new Date());
    this.autosaveDelayMs = deps.autosaveDelayMs ?? AUTOSAVE_DELAY_MS;
    this.theme = signal(this.storage.readTheme());
    this.layout = signal(this.storage.readLayout());
    this.recent = signal(this.storage.readRecent());

    const first = Project.create({ cols: LAUNCH_GRID, rows: LAUNCH_GRID });
    this.project = signal(first);
    this.activeColorId = signal(first.palette.colors[0].id);
    this.unsubscribeProject = first.subscribe(this.onProjectEvent);
    this.strokes = new StrokeController(() => this.editContext);
    this.history.subscribe(this.onHistoryChange);
    this.selection.subscribe(() => this.selectionRevision.value++);

    // Reading a revision makes a computed re-run after every change of that kind.
    const proj = (): Project => (void this.projectRevision.value, this.project.value);
    this.activeRef = computed(() => {
      void this.colorsRevision.value;
      const project = proj();
      const id = this.activeColorId.value;
      return project.palette.contains(id) ? refForPaletteClick(project, id) : 0;
    });
    this.dirty = computed(() => (void this.historyRevision.value, this.restoredDirty.value || !this.history.isClean()));
    this.canUndo = computed(() => (void this.historyRevision.value, this.history.canUndo));
    this.canRedo = computed(() => (void this.historyRevision.value, this.history.canRedo));
    this.undoLabel = computed(() => (void this.historyRevision.value, this.history.undoLabel));
    this.redoLabel = computed(() => (void this.historyRevision.value, this.history.redoLabel));
    this.selectionCount = computed(() => (void this.selectionRevision.value, this.selection.size));
    this.projectName = computed(() => (void this.metaRevision.value, proj().name));
    this.params = computed(() => (void this.paramsRevision.value, proj().params));
    this.paletteColors = computed(() => (void this.colorsRevision.value, proj().palette.colors));
    this.grooveRef = computed(() => (void this.colorsRevision.value, proj().grooveRef));
    this.grooveColorEnabled = computed(() => (void this.colorsRevision.value, proj().grooveColorEnabled));
    this.grooveColorDepthMm = computed(() => (void this.colorsRevision.value, proj().grooveColorDepthMm));
    this.hexCount = computed(() => proj().hexCount);
    this.gridText = computed(() => gridText(proj().cols, proj().rows));
    this.maxHeightMm = computed(() => (void this.levelsRevision.value, void this.paramsRevision.value, proj().maxHeightMm()));
    this.hoverText = computed(() => hoverText(this.hover.value));
    this.maxHeightText = computed(() => maxHeightText(this.maxHeightMm.value));
    this.hexCountText = computed(() => hexCountText(this.hexCount.value));
    this.dirtyText = computed(() => dirtyText(this.dirty.value));
    this.windowTitle = computed(() => windowTitle(this.projectName.value, this.dirty.value, this.fileName.value));
  }

  /** What the editing engine works on: the project on screen, the stack and the selection. */
  get editContext(): EditContext {
    return { project: this.project.value, history: this.history, selection: this.selection };
  }

  /** False when the browser keeps nothing between visits (storage blocked). */
  get storageAvailable(): boolean {
    return this.persistent;
  }

  // --- launch (D30) -----------------------------------------------------------------------------------------

  /**
   * Launch: restores the autosave silently if there is one (the status says so), else keeps the default 8×8
   * project and, with `offerNewProject`, opens the New Project dialog (§8.3, D30). Returns whether it restored.
   */
  start(options: { offerNewProject?: boolean } = {}): boolean {
    if (!this.persistent) {
      this.notify({
        kind: 'info',
        title: 'Browser storage is blocked',
        lines: ['Autosave is off, and Recent projects last only while this page stays open.'],
      });
    }
    if (this.restoreAutosave()) return true;
    if (options.offerNewProject ?? true) this.newProjectDialog.value = true;
    return false;
  }

  /** Loads the autosave, if any; a damaged one is dropped. */
  restoreAutosave(): boolean {
    const autosave = this.storage.readAutosave();
    if (autosave === null) return false;
    let project: Project;
    try {
      project = loadProject(autosave.json).project;
    } catch {
      this.storage.clearAutosave();
      return false;
    }
    this.replaceProject(project, autosave.fileName, { restoredDirty: autosave.dirty, autosave: false });
    this.statusNote.value = 'Restored from autosave';
    return true;
  }

  // --- project replacement ----------------------------------------------------------------------------------

  /**
   * Puts `project` on screen with an empty undo stack and selection (§6.1), no template (D7), the active color on
   * position 0 and no hover. Any open stroke is ended first.
   */
  replaceProject(project: Project, fileName: string | null, options: { restoredDirty?: boolean; autosave?: boolean } = {}): void {
    if (this.strokes.active) this.strokes.end();
    batch(() => {
      this.unsubscribeProject?.();
      this.autosaveArmed = false;
      this.history.clear();
      this.autosaveArmed = true;
      this.selection.clear();
      this.project.value = project;
      this.unsubscribeProject = project.subscribe(this.onProjectEvent);
      this.fileName.value = fileName;
      this.template.value = null;
      this.hover.value = null;
      this.activeColorId.value = project.palette.colors[0].id;
      this.restoredDirty.value = options.restoredDirty ?? false;
      this.statusNote.value = null;
      this.lastExport.value = null;
      this.projectRevision.value++;
      this.revision.value++;
    });
    if (options.autosave ?? true) this.scheduleAutosave();
  }

  // --- the unsaved-changes guard (§8.8) ---------------------------------------------------------------------

  /**
   * Asks before the project on screen is replaced: true to go on. A clean project goes on at once; otherwise the
   * UI shows Save / Discard / Cancel, and Save goes on only once the file is saved (cancelling Save As cancels
   * the whole action).
   */
  async confirmLeave(): Promise<boolean> {
    if (!this.dirty.value) return true;
    const choice = (await this.ask({ kind: 'unsaved', projectName: this.project.value.name })) as UnsavedChoice;
    if (choice === 'save') return this.saveProject();
    return choice === 'discard';
  }

  answerUnsaved(choice: UnsavedChoice): void {
    this.answer('unsaved', choice);
  }

  /** The Save As file name, or null to cancel. */
  answerSaveAs(fileName: string | null): void {
    this.answer('saveAs', fileName);
  }

  // --- New Project (§8.3) -----------------------------------------------------------------------------------

  /** File → New: the guard, then the dialog. Returns whether the dialog opened. */
  async openNewProjectDialog(): Promise<boolean> {
    if (!(await this.confirmLeave())) return false;
    this.newProjectDialog.value = true;
    return true;
  }

  /**
   * The dialog's OK: builds the project (blank name → "Untitled") and puts it on screen, without asking again.
   * Returns the validation message to show inline (the dialog stays open), or null once done.
   */
  submitNewProject(options: NewProjectOptions): string | null {
    let project: Project;
    try {
      project = buildProject(options);
    } catch (error) {
      if (error instanceof ValidationError) return error.message;
      throw error;
    }
    this.newProjectDialog.value = false;
    this.replaceProject(project, null);
    return null;
  }

  cancelNewProjectDialog(): void {
    this.newProjectDialog.value = false;
  }

  /** New without the dialog, guarded; throws ValidationError for invalid options. Returns false when cancelled. */
  async newProject(options: NewProjectOptions): Promise<boolean> {
    const project = buildProject(options);
    if (!(await this.confirmLeave())) return false;
    this.replaceProject(project, null);
    return true;
  }

  // --- open, save, recent (§8.8, D30, D31, D38) -------------------------------------------------------------

  /**
   * Opens a chosen or dropped file: a `.hexdio` project (after the guard) or a `.3mf` whose colors are imported
   * into the project on screen. Returns true when something changed.
   */
  async openFile(file: FileLike): Promise<boolean> {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.3mf')) return this.importColors(file);
    if (!lower.endsWith(HEXDIO_EXTENSION)) {
      this.notify({ kind: 'error', title: 'Open failed', lines: [`${file.name} is neither a project (${HEXDIO_EXTENSION}) nor a 3MF to import colors from.`] });
      return false;
    }
    const ticket = ++this.opens;
    if (!(await this.confirmLeave())) return false;
    let text: string;
    try {
      text = new TextDecoder().decode(await file.arrayBuffer());
    } catch (error) {
      this.notify({ kind: 'error', title: 'Open failed', lines: [`${file.name} could not be read: ${messageOf(error)}`] });
      return false;
    }
    // A newer open, asked for while this one read, wins.
    if (ticket !== this.opens) return false;
    return this.openText(file.name, text);
  }

  /**
   * Loads `.hexdio` text without the guard (the caller has asked) and records it in Recent projects. Warnings of a
   * repaired file are shown (§8.8); a refused file leaves the project on screen as it was.
   */
  openText(fileName: string, text: string): boolean {
    let result: ReturnType<typeof loadProject>;
    try {
      result = loadProject(text);
    } catch (error) {
      const why = error instanceof ProjectFileError ? error.message : messageOf(error);
      this.notify({ kind: 'error', title: 'Open failed', lines: [`${fileName} could not be opened: ${why}`] });
      return false;
    }
    this.replaceProject(result.project, fileName);
    this.rememberRecent(fileName);
    if (result.warnings.length > 0) this.notify(loadWarnings(fileName, result.warnings));
    return true;
  }

  /** Reopens a Recent projects snapshot (D31), after the guard. A snapshot that no longer loads is dropped. */
  async openRecent(fileName: string): Promise<boolean> {
    const entry = this.recent.value.find((e) => e.fileName === fileName);
    if (!entry) return false;
    ++this.opens;
    if (!(await this.confirmLeave())) return false;
    if (this.openText(entry.fileName, entry.json)) return true;
    this.recent.value = this.storage.removeRecent(fileName);
    return false;
  }

  /** Forgets one Recent projects entry. */
  forgetRecent(fileName: string): void {
    this.recent.value = this.storage.removeRecent(fileName);
  }

  /** Save (Ctrl+S): to the file name it has, or Save As with none yet (§8.8). Returns whether it saved. */
  async saveProject(): Promise<boolean> {
    const name = this.fileName.value;
    return name === null ? this.saveProjectAs() : this.writeProject(name);
  }

  /**
   * Save As (Ctrl+Shift+S): `fileName` if given, else the UI asks with a suggestion. The project downloads as
   * `<name>.hexdio`; the session then counts as saved to that name.
   */
  async saveProjectAs(fileName?: string): Promise<boolean> {
    let name: string | null = fileName ?? null;
    if (name === null) {
      const current = this.fileName.value;
      const suggestedName = downloadName(current ? fileStem(current) : this.project.value.name, HEXDIO_EXTENSION);
      name = (await this.ask({ kind: 'saveAs', suggestedName })) as string | null;
      if (name === null || name.trim() === '') return false;
    }
    return this.writeProject(downloadName(name, HEXDIO_EXTENSION));
  }

  private writeProject(fileName: string): boolean {
    // A Raise / Paint stroke still held is closed first, so the file and the clean position (D13) both hold the
    // stroke so far as one step; the rest of the drag then edits nothing. A Select gesture has nothing to save.
    if (this.strokes.active && this.strokes.options?.tool !== 'select') this.strokes.end();
    const project = this.project.value;
    try {
      this.save(fileName, new TextEncoder().encode(saveProject(project)), 'application/json');
    } catch (error) {
      this.notify({ kind: 'error', title: 'Save failed', lines: [`${fileName} could not be saved: ${messageOf(error)}`] });
      return false;
    }
    batch(() => {
      this.history.setClean();
      this.restoredDirty.value = false;
      this.fileName.value = fileName;
    });
    this.statusNote.value = `Saved ${fileName}`;
    this.rememberRecent(fileName);
    this.writeAutosave();
    return true;
  }

  private rememberRecent(fileName: string): void {
    const project = this.project.value;
    this.recent.value = this.storage.addRecent({
      fileName,
      projectName: project.name,
      savedAt: this.now().toISOString(),
      json: saveProject(project, { compact: true }),
    });
  }

  // --- export and import (§10, §11, D7, D21–D28, D37) -------------------------------------------------------

  /** Exports the fused STL in the worker and downloads `<name>.stl`; shows the summary or the failure. */
  async exportStl(): Promise<boolean> {
    if (this.busy.value !== null) return false;
    const project = this.project.value;
    const fileName = downloadName(project.name, '.stl');
    if (this.exporter === null) {
      this.reportExport({ kind: 'error', title: 'Export failed', lines: ['The STL export is not available in this page.'] });
      return false;
    }
    this.busy.value = 'Exporting STL…';
    const revision = this.projectRevision.value;
    try {
      // The request copies the levels now, so edits made while the worker runs do not reach this export.
      const result = await this.exporter.export(project);
      if (!result.ok) {
        this.reportExport(stlFailure(result), revision);
        return false;
      }
      this.save(fileName, new Uint8Array(result.stl), 'model/stl');
      this.reportExport(stlSummary(fileName, result), revision);
      return true;
    } catch (error) {
      this.reportExport({ kind: 'error', title: 'Export failed', lines: [messageOf(error), 'No STL was written.'] }, revision);
      return false;
    } finally {
      this.busy.value = null;
    }
  }

  /**
   * Exports the colored 3MF and downloads `<name>.3mf`, reusing the session's template when D25/D27 allow; the
   * summary reports the mode used, the color → extruder mapping and the writer's warnings (D26, D28).
   */
  async export3mf(): Promise<boolean> {
    if (this.busy.value !== null) return false;
    const project = this.project.value;
    const fileName = downloadName(project.name, '.3mf');
    this.busy.value = 'Exporting 3MF…';
    const revision = this.projectRevision.value;
    // The template in effect when the export was asked for, even if a New or Open comes during the pause.
    const template = this.template.value;
    try {
      // Let the UI paint the busy state: the writer runs on this thread (about 1 s for 50×50).
      await this.pause();
      const { bytes, summary } = writeThreeMf(project, { template });
      this.save(fileName, bytes, 'model/3mf');
      this.reportExport(threeMfSummaryText(fileName, summary, project.hexCount), revision);
      return true;
    } catch (error) {
      this.reportExport({ kind: 'error', title: 'Export failed', lines: [messageOf(error), 'No 3MF was written.'] }, revision);
      return false;
    } finally {
      this.busy.value = null;
    }
  }

  /**
   * File → Import colors from 3MF (§11.3): reads the file, merges its colors as one undo step, and keeps it as the
   * export template for this session (D7, D21: only when it held colors). Failures are reported (D22).
   */
  async importColors(file: FileLike): Promise<boolean> {
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch (error) {
      this.notify({ kind: 'error', title: 'Import failed', lines: [`${file.name} could not be read: ${messageOf(error)}`] });
      return false;
    }
    return this.importColorBytes(file.name, bytes);
  }

  /** {@link importColors} on bytes already read. */
  importColorBytes(fileName: string, bytes: Uint8Array): boolean {
    let colors: ReturnType<typeof readThreeMfColors>;
    try {
      colors = readThreeMfColors(bytes, fileName);
    } catch (error) {
      const why = error instanceof ThreeMfReadError ? error.message : `${fileName} could not be read: ${messageOf(error)}`;
      this.notify({ kind: 'error', title: 'Import failed', lines: [why] });
      return false;
    }
    if (colors.length === 0) {
      this.notify(noColorsFound(fileName));
      return false;
    }
    // The merge is its own macro: a stroke still open would swallow it.
    if (this.strokes.active) this.strokes.end();
    const next: ThreeMfTemplate = { bytes, fileName };
    let result: ImportMergeResult;
    this.history.beginMacro('Import colors');
    try {
      result = mergeImportedColors(this.project.value, this.history, colors);
      // The template switch is part of the step (§13.2, D25): undo brings back the file the restored pins
      // come from, so they never export onto another file's extruders.
      if (result.changed) this.history.push(new SetTemplate(this.template, next));
    } finally {
      this.history.endMacro();
    }
    // Nothing to undo: every pin already matches the new file's slots.
    if (!result.changed) this.template.value = next;
    this.notify(importSummary(fileName, result, isPrusaLayout(bytes)));
    return result.changed;
  }

  // --- undo (§6.1, D35) -------------------------------------------------------------------------------------

  /** Ignored while a stroke's macro is open (D35). */
  undo(): void {
    this.history.undo();
  }

  redo(): void {
    this.history.redo();
  }

  // --- tools (§6.2, D10) ------------------------------------------------------------------------------------

  /**
   * Switches the tool; leaving Select clears the selection (§6.2), and drops a Select click or box drag still
   * held, so its release adds nothing. A Raise / Paint stroke under way keeps its tool to the release (D34).
   */
  setTool(tool: StrokeTool): void {
    if (tool === this.tool.value) return;
    batch(() => {
      if (this.strokes.options?.tool === 'select') this.strokes.cancel();
      if (this.tool.value === 'select') this.selection.clear();
      this.tool.value = tool;
    });
  }

  setPaintWalls(on: boolean): void {
    this.paintWalls.value = on;
  }

  togglePaintWalls(): void {
    this.paintWalls.value = !this.paintWalls.value;
  }

  /** The hex under the pointer, from the viewport (null = none). */
  setHover(hexId: number | null): void {
    if (hexId === null) {
      this.hover.value = null;
      return;
    }
    const current = this.hover.value;
    const project = this.project.value;
    const level = project.level(hexId);
    if (current?.hexId === hexId && current.level === level) return;
    const [col, row] = cellOf(hexId, project.rows);
    this.hover.value = { hexId, col, row, level };
  }

  // --- selection (§6.3) -------------------------------------------------------------------------------------

  raiseSelection(): boolean {
    return raiseSelection(this.editContext);
  }

  lowerSelection(): boolean {
    return lowerSelection(this.editContext);
  }

  /** Set Level… (integer 0–9999, D32): returns the message to show, or null once done. */
  setSelectionLevel(level: number): string | null {
    return this.attempt(() => setSelectionLevel(this.editContext, level));
  }

  /** Paint Selection with the active color, on faces or walls per "Paint walls" (D6). */
  paintSelection(): boolean {
    return paintSelection(this.editContext, this.activeRef.value, this.paintWalls.value);
  }

  clearSelection(): boolean {
    return this.selection.clear();
  }

  // --- palette (§8.5) ---------------------------------------------------------------------------------------

  /**
   * A click on a palette row: it becomes the active color, and the tool switches to Paint unless Select is
   * active, so Paint Selection stays usable (§6.2, D10). Rebuilding the list never calls this.
   */
  clickPaletteRow(colorId: number): void {
    if (!this.project.value.palette.contains(colorId)) return;
    batch(() => {
      this.activeColorId.value = colorId;
      if (this.tool.value !== 'select') this.setTool('paint');
    });
  }

  /** Add: appends a color (default name: its `#RRGGBB`) and selects its row without changing the tool. */
  addColor(rgb: RGB, name?: string): string | null {
    let added: AddColor | null = null;
    const error = this.attempt(() => {
      added = new AddColor(this.project.value, rgb, name?.trim() ? name.trim() : rgbToHex(rgb));
      this.history.push(added);
    });
    const id = (added as AddColor | null)?.colorId ?? null;
    if (error === null && id !== null) this.activeColorId.value = id;
    return error;
  }

  /** Remove (refused for the last color); the hexes that used it fall back to the default (§4.4). */
  removeColor(colorId: number = this.activeColorId.value): string | null {
    return this.attempt(() => this.history.push(new RemoveColor(this.project.value, colorId)));
  }

  /** Edit…: a new RGB for a color (consecutive edits of one color merge, §6.1). */
  setColorRgb(colorId: number, rgb: RGB): string | null {
    return this.attempt(() => this.history.push(new SetColorRgb(this.project.value, colorId, rgb)));
  }

  renameColor(colorId: number, name: string): string | null {
    return this.attempt(() => this.history.push(new RenameColor(this.project.value, colorId, name)));
  }

  moveColor(colorId: number, position: number): string | null {
    return this.attempt(() => this.history.push(new MoveColor(this.project.value, colorId, position)));
  }

  /** ↑: one row up; nothing at the top. */
  moveColorUp(colorId: number = this.activeColorId.value): string | null {
    const at = this.positionOf(colorId);
    return at > 0 ? this.moveColor(colorId, at - 1) : null;
  }

  /** ↓: one row down; nothing at the bottom. */
  moveColorDown(colorId: number = this.activeColorId.value): string | null {
    const at = this.positionOf(colorId);
    return at >= 0 && at < this.project.value.palette.size - 1 ? this.moveColor(colorId, at + 1) : null;
  }

  /** "Groove → selected": the active color becomes the groove color, stored as painting stores it (§8.5). */
  grooveToSelected(): string | null {
    return this.attempt(() => {
      const project = this.project.value;
      this.history.push(new SetGrooveRef(project, grooveRefForPaletteClick(project, this.activeColorId.value)));
    });
  }

  // --- project settings (§8.6, D4, D5) ----------------------------------------------------------------------

  /** One parameter: returns the validation message to show in red (the field snaps back), or null once applied. */
  setParameter(name: ParamName, value: number): string | null {
    return this.attempt(() => this.history.push(new ChangeParameter(this.project.value, name, value)));
  }

  setGrooveColorEnabled(on: boolean): string | null {
    return this.attempt(() => this.history.push(new SetGrooveColorEnabled(this.project.value, on)));
  }

  setGrooveColorDepth(mm: number): string | null {
    return this.attempt(() => this.history.push(new SetGrooveColorDepth(this.project.value, mm)));
  }

  /** Renames the project (an undo step, D5); a blank name becomes "Untitled". */
  renameProject(name: string): string | null {
    const trimmed = name.trim() || DEFAULT_PROJECT_NAME;
    return this.attempt(() => this.history.push(new RenameProject(this.project.value, trimmed)));
  }

  // --- look and layout --------------------------------------------------------------------------------------

  setTheme(theme: Theme): void {
    this.theme.value = theme;
    this.storage.writeTheme(theme);
  }

  toggleTheme(): void {
    this.setTheme(this.theme.value === 'dark' ? 'light' : 'dark');
  }

  setPanelVisible(panel: PanelName, visible: boolean): void {
    const layout = this.layout.value;
    this.setLayout({ ...layout, panels: { ...layout.panels, [panel]: visible } });
  }

  setSidebarCollapsed(collapsed: boolean): void {
    this.setLayout({ ...this.layout.value, sidebarCollapsed: collapsed });
  }

  private setLayout(layout: Layout): void {
    this.layout.value = layout;
    this.storage.writeLayout(layout);
  }

  // --- messages ---------------------------------------------------------------------------------------------

  /** Queues a message for the UI; returns its id. */
  notify(message: MessageText): number {
    const id = this.nextMessageId++;
    this.messages.value = [...this.messages.value, { ...message, id }];
    return id;
  }

  /**
   * Queues an export's summary or failure and keeps it as {@link lastExport}, unless the project was replaced while
   * the export ran (`revision` is {@link projectRevision} when it started): the card belongs to the project on screen.
   */
  private reportExport(message: MessageText, revision: number = this.projectRevision.value): number {
    const id = this.notify(message);
    if (revision === this.projectRevision.value) this.lastExport.value = { ...message, id };
    return id;
  }

  dismissMessage(id: number): void {
    this.messages.value = this.messages.value.filter((m) => m.id !== id);
  }

  // --- autosave (D30) ---------------------------------------------------------------------------------------

  /** Writes a pending autosave now (on pagehide / beforeunload). */
  flushAutosave(): void {
    if (this.autosaveTimer === null) return;
    this.timers.clear(this.autosaveTimer);
    this.autosaveTimer = null;
    this.writeAutosave();
  }

  /** Writes the autosave now; returns false when storage refused it. */
  writeAutosave(): boolean {
    if (this.autosaveTimer !== null) {
      this.timers.clear(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    if (!this.persistent) return false;
    const autosave = {
      json: saveProject(this.project.value, { compact: true }),
      fileName: this.fileName.value,
      dirty: this.dirty.value,
      savedAt: this.now().toISOString(),
    };
    let ok = this.storage.writeAutosave(autosave);
    // The project on screen matters more than old snapshots: Recent projects gives up room, oldest first.
    while (!ok && this.recent.value.length > 0) {
      this.recent.value = this.storage.setRecent(this.recent.value.slice(0, -1));
      ok = this.storage.writeAutosave(autosave);
    }
    if (!ok) {
      // An older autosave left in place would be restored on the next launch as if it were this project.
      this.storage.clearAutosave();
      this.statusNote.value = 'Autosave failed: browser storage is full or blocked';
    }
    return ok;
  }

  private scheduleAutosave(): void {
    if (!this.persistent) return;
    if (this.autosaveTimer !== null) this.timers.clear(this.autosaveTimer);
    this.autosaveTimer = this.timers.set(() => {
      this.autosaveTimer = null;
      this.writeAutosave();
    }, this.autosaveDelayMs);
  }

  /** Whether an autosave is waiting for its delay. */
  get autosavePending(): boolean {
    return this.autosaveTimer !== null;
  }

  // --- internals --------------------------------------------------------------------------------------------

  private readonly onProjectEvent = (event: ChangeEvent): void => {
    batch(() => {
      this.revision.value++;
      switch (event.kind) {
        case 'LEVELS': {
          this.levelsRevision.value++;
          // D20: the readout follows the level of the hex under the pointer.
          const hover = this.hover.value;
          if (hover !== null) this.setHover(hover.hexId);
          break;
        }
        case 'COLORS':
          this.colorsRevision.value++;
          // §6.2: a removed active color falls back to the default.
          if (!this.project.value.palette.contains(this.activeColorId.value)) this.activeColorId.value = this.project.value.palette.colors[0].id;
          break;
        case 'PARAMETERS':
          this.paramsRevision.value++;
          break;
        case 'METADATA':
          this.metaRevision.value++;
          break;
      }
    });
  };

  private readonly onHistoryChange = (): void => {
    this.historyRevision.value++;
    if (!this.autosaveArmed) return;
    if (this.statusNote.value !== null && !this.history.isClean()) this.statusNote.value = null;
    this.scheduleAutosave();
  };

  /** Runs an edit; a ValidationError becomes the returned message instead of escaping to the UI. */
  private attempt(run: () => unknown): string | null {
    try {
      run();
      return null;
    } catch (error) {
      if (error instanceof ValidationError) return error.message;
      throw error;
    }
  }

  private positionOf(colorId: number): number {
    const palette = this.project.value.palette;
    return palette.contains(colorId) ? palette.indexOf(colorId) : -1;
  }

  private ask(request: DialogRequest): Promise<unknown> {
    // A question still open is answered "cancel" by the new one.
    const previous = this.pendingDialog;
    if (previous !== null) previous.resolve(previous.request.kind === 'unsaved' ? 'cancel' : null);
    return new Promise((resolve) => {
      this.pendingDialog = { request, resolve };
      this.dialog.value = request;
    });
  }

  private answer(kind: DialogRequest['kind'], value: unknown): void {
    const pending = this.pendingDialog;
    if (pending === null || pending.request.kind !== kind) return;
    this.pendingDialog = null;
    this.dialog.value = null;
    pending.resolve(value);
  }

  /** One macrotask, so the UI can paint before a long synchronous job. */
  private pause(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/** Switches the session's export template, as a step of an import (§13.2, D25); undo restores the previous one. */
class SetTemplate implements Command {
  readonly label = 'Import colors';
  private readonly previous: ThreeMfTemplate | null;

  constructor(
    private readonly target: Signal<ThreeMfTemplate | null>,
    private readonly next: ThreeMfTemplate,
  ) {
    this.previous = target.value;
  }

  redo(): void {
    this.target.value = this.next;
  }

  undo(): void {
    this.target.value = this.previous;
  }

  isNoop(): boolean {
    return this.previous === this.next;
  }
}

/** The project New builds (§8.3): blank name → "Untitled"; grid and parameters validated by the model. */
export function buildProject(options: NewProjectOptions): Project {
  const name = options.name?.trim() || DEFAULT_PROJECT_NAME;
  return Project.create({ name, cols: options.cols, rows: options.rows, params: makeParameters(options.params ?? {}) });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
