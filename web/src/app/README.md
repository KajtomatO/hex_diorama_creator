# `src/app` — the application layer (and how the UI uses it)

The UI (`src/ui`) renders against this API only. It never edits the project or the undo stack itself and never
words a status line itself: every action is a `Store` method, every text comes from a signal or from `format.ts`.
Decisions referred to as Dn are in `docs/PLAN.md`; sections as §n in `DESIGN.md`.

## Booting (`boot.ts`)

```ts
import { bootApp } from '../app/boot';
const runtime = bootApp({ test: new URLSearchParams(location.search).get('test') === '1' });
// runtime.store      — the Store (below)
// runtime.view       — ViewHandle | null (null when WebGL could not start)
// runtime.viewError  — string | null: show it in the viewport's place (§8.1)
```

`bootApp` creates the store (with the STL worker client and localStorage), the `ViewScene` and its bindings,
copies `store.windowTitle` to `document.title` and `store.theme` to `<html data-theme>`, installs the
`beforeunload` guard and the autosave flush (D30), and calls `store.start()`
(restores the autosave or opens the New Project dialog; not under `?test=1`). Under `?test=1` it installs
`window.__hdc` (`testHooks.ts`) and records every download.

The viewport host: render a `<div>` with `position: relative` sized by the layout and call
`runtime.view.mount(hostDiv)` once (e.g. in a `useEffect`); it returns the unmount function. It appends the
canvas, the rubber band and wires the mouse scheme (D3) and the strokes. Overlays (selection panel,
navigation panel) can be absolutely positioned children of the same host.

Keyboard shortcuts and drag-and-drop opening (D38) are the UI's to install, because Ctrl+O needs the UI's file
chooser and both must pause under the UI's own modals:

```ts
import { installShortcuts } from '../app/shortcuts';
import { installFileDrop, openFromDisk } from '../app/files';
installShortcuts(window, store, { openFile: () => void openFromDisk(store) }, () => uiModalOpen);
installFileDrop(window, store, () => uiModalOpen);
```

Both ignore keys and drops while `store.dialog` or `store.newProjectDialog` is open, or while the last argument
says so (a drop is still cancelled, so the browser does not navigate to the file).

## `Store` (`store.ts`)

All state is Preact signals: read `.value` in a component and it re-renders on change.

### Session state

| Signal | Type | Notes |
|---|---|---|
| `project` | `Signal<Project>` | replaced by New / Open / Recent / restore; mutable object, use the revision counters below |
| `tool` | `'raise' \| 'paint' \| 'select'` | default `'raise'` (D10); change with `setTool` |
| `paintWalls` | `boolean` | "Paint walls" checkbox |
| `activeColorId` | `number` | the selected palette row (by color id); falls back to position 0 when that color is removed |
| `activeRef` | `number` (computed) | what painting uses: `DEFAULT_REF` (0) for the color at position 0, else the id |
| `template` | `{bytes, fileName} \| null` | the 3MF colors were imported from (D7), cleared by New/Open |
| `hover` | `HoverInfo \| null` | `{hexId, col, row, level}`; refreshed when that hex's level changes (D20) |
| `fileName` | `string \| null` | e.g. `castle.hexdio` |
| `selection` | `Selection` (core) | read through `selectionRevision` / `selectionCount`; `selection.values()` gives hex ids |
| `history` | `UndoStack` (core) | read through the computed signals below |

### Derived (computed) signals

`dirty`, `canUndo`, `canRedo`, `undoLabel`, `redoLabel` (e.g. `'Raise'`, `'Change hex_width_mm'`),
`selectionCount`, `projectName`, `params` (`Parameters`), `paletteColors` (`readonly PaletteColor[]`, in palette
order), `grooveRef`, `grooveColorEnabled`, `grooveColorDepthMm`, `hexCount`, `maxHeightMm`.

Ready-made texts (§8.6, §8.7): `hoverText` (`Hover: (c, r) · level N` / `Hover: —`), `maxHeightText`
(`Max height: X.X mm`), `hexCountText` (`N hexes`), `dirtyText` (`Modified *` / `Saved`), `gridText`
(`8 × 8 (fixed)`), `windowTitle`. `statusNote` (`string | null`) is a transient status line ("Restored from
autosave", "Saved castle.hexdio", autosave failures); show it next to the hover text while set, never in its
place (§8.7 asks for the hover readout at all times).

### Revision counters

`revision` (any project event), `levelsRevision`, `colorsRevision` (palette, paint, groove), `paramsRevision`,
`metaRevision` (rename), `projectRevision` (project replaced), `historyRevision`, `selectionRevision`. A component
that reads the project directly (e.g. a palette row) should read the matching counter first.

### UI-only state

| Signal | Notes |
|---|---|
| `messages` | `readonly AppMessage[]` = `{id, kind: 'info'\|'warning'\|'error', title, lines: string[]}`; show each (toast or dialog), then `dismissMessage(id)` |
| `dialog` | `DialogRequest \| null`: `{kind: 'unsaved', projectName}` → buttons Save / Discard / Cancel → `answerUnsaved('save'\|'discard'\|'cancel')`; `{kind: 'saveAs', suggestedName}` → a file-name prompt → `answerSaveAs(name \| null)` |
| `newProjectDialog` | `boolean`: render the §8.3 dialog; OK → `submitNewProject(opts)` returns the inline error or null (closes it); Cancel → `cancelNewProjectDialog()` |
| `busy` | `string \| null`, e.g. `'Exporting STL…'`: disable the export buttons and show it |
| `lastExport` | `AppMessage \| null`: the last export's summary or failure (also queued in `messages`), for the Export panel's card; cleared when the project is replaced, and not set by an export that finishes after a New or Open (its message is still queued) |
| `theme` | `'dark' \| 'light'` (persisted as `hdc-theme`) — `setTheme`, `toggleTheme` |
| `layout` | `{panels: {tools, colors, settings}, sidebarCollapsed}` (persisted) — `setPanelVisible(name, bool)`, `setSidebarCollapsed(bool)` |
| `recent` | `readonly RecentProject[]` = `{fileName, projectName, savedAt, json}`, most recent first (D31) |

### Actions

Methods returning `string | null` return a validation message to show (in red, the field snaps back) or null on
success; they never throw for user input.

File (§8.8, D30, D31, D38):
- `openNewProjectDialog(): Promise<boolean>` — File → New: guard, then sets `newProjectDialog`.
- `submitNewProject({name?, cols, rows, params?}): string | null`, `cancelNewProjectDialog()`.
- `openFile(file: File): Promise<boolean>` — `.hexdio` → guard + load (+ repair warnings message), `.3mf` →
  import colors. Use `files.ts` `openFromDisk(store)` for File → Open (`OPEN_ACCEPT`).
- `importColors(file: File): Promise<boolean>` — File → Import colors from 3MF (`importFromDisk(store)`).
- `saveProject(): Promise<boolean>` (Ctrl+S; asks Save As without a file name), `saveProjectAs(name?)`.
- `openRecent(fileName): Promise<boolean>` (guarded), `forgetRecent(fileName)`.
- `exportStl(): Promise<boolean>` — runs the worker, downloads `<name>.stl`, queues the summary or failure.
- `export3mf(): Promise<boolean>` — downloads `<name>.3mf`, queues the summary (mode, extruder mapping, warnings).
- `confirmLeave(): Promise<boolean>` — the guard on its own.

Edit: `undo()`, `redo()` (ignored mid-stroke, D35), `raiseSelection()`, `lowerSelection()`,
`setSelectionLevel(n): string | null` (integer 0–9999), `paintSelection()` (honours `paintWalls`, D6),
`clearSelection()`.

Tools: `setTool(tool)` (leaving Select clears the selection), `setPaintWalls(bool)`, `togglePaintWalls()`.

Palette (§8.5): `clickPaletteRow(id)` (a user click: selects and switches to Paint unless Select is active — call
it only from a click, never when the list re-renders), `addColor(rgb, name?)` (default name `#RRGGBB`, selects the
new row), `removeColor(id = active)` (refused for the last color: disable Remove when
`paletteColors.value.length === 1`), `setColorRgb(id, rgb)` (consecutive edits merge, so a live color picker is one
undo step), `renameColor(id, name)`, `moveColor(id, pos)`, `moveColorUp(id = active)`, `moveColorDown(id = active)`,
`grooveToSelected()`. Row text: `format.ts` `paletteLabel(color, position)` (★ / [3MF]); swatch: `rgbToHex(rgb)`.

Project settings (§8.6, D4, D5): `setParameter(name, value): string | null` (consecutive changes of one field
merge), `setGrooveColorEnabled(bool)`, `setGrooveColorDepth(mm)`, `renameProject(name)` (blank → Untitled).
Scale note under hex width: `format.ts` `scaleNote(params.hex_width_mm)`.

## The viewport (`src/view`)

`runtime.view.scene` is the `ViewScene`. View commands for the toolbar, View menu and navigation panel:
`viewTop()`, `viewIso()`, `viewFront()`, `zoomToFit()`, `rotateLeft()`, `rotateRight()`, `tiltUp()`, `tiltDown()`.
Also `rendererName()` (to warn about software rendering), `onCameraChange(cb)`, `pose()` / `setPose()`.
Overlay colors for a legend: `OVERLAY_CSS.hover` / `.selection`. The mouse legend for the navigation panel is in
the doc comment of `view/controls.ts` (left/right = tool, Alt+left = secondary, Shift+drag orbit, Ctrl/Cmd+drag
or middle-drag pan, Ctrl/Cmd+Shift+drag spin, wheel zoom to cursor).

## Other modules

- `format.ts` — every user-facing string (summaries, labels, status texts).
- `buildInfo.ts` / `version.ts` — `APP_NAME`, `APP_BLURB`, `BUILD` (`version`, `channel`, `commit`, `date`),
  `buildTitle(BUILD)` for the version tooltip / About box.
- `download.ts` — `saveBytes`, `downloadName`.
- `storage.ts` — keys `hdc-theme` (read by `index.html` before the first paint), `hdc-layout`, `hdc-autosave`,
  `hdc-recent`. Where localStorage is blocked the store runs on a `MemoryStorage` (Recent projects still work for
  the page's life), `storageAvailable` is false, no autosave is written and `start()` queues an info message
  saying so. An autosave that does not fit drops Recent snapshots oldest first; if it still fails, the old
  autosave is removed so a stale project is never restored as current.
- `strokes.ts` — `StrokeInput`, the bridge from viewport gestures to the store's `StrokeController`.
- `testHooks.ts` — `window.__hdc` for Playwright: `hexScreenPoint(col, row)` (client coords of a hex's top
  centre), `pick(x, y)`, `level(col, row)`, `project()`, `selection()`, `dirty()`, `title()`, `status()`,
  `messages()`, `downloads()`, `lastDownloadText()`, `frames()`, `nextFrame()`, plus `store` and `scene`.
