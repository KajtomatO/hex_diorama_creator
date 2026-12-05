import { BUILD, buildTitle } from '../app/buildInfo';
import { importFromDisk, openFromDisk } from '../app/files';
import { APP_NAME } from '../app/version';
import { useStore } from './context';
import { Clock, Disk, Download, Folder, Info, Logo, MenuBars, Moon, NewFile, Palette, Redo, Sun, Undo } from './icons';
import { ageText } from './logic';
import { ButtonGroup, Menu, type MenuEntry } from './Menu';
import { MOD } from './platform';

/**
 * The header, as the sibling project's: the app's mark, name and version (its tooltip says which build), then the
 * project's name with its modified mark and file; on the right the File menu (§8.2), New / Open / Save, Undo / Redo
 * (each naming its step) and the theme toggle.
 */
export function Header({ onAbout }: { onAbout: () => void }) {
  const store = useStore();
  const light = store.theme.value === 'light';
  const dirty = store.dirty.value;
  const fileName = store.fileName.value;
  const undo = store.undoLabel.value, redo = store.redoLabel.value;
  const undoTitle = undo ? `Undo ${undo} (${MOD}+Z)` : 'Nothing to undo';
  const redoTitle = redo ? `Redo ${redo} (${MOD}+Y)` : 'Nothing to redo';
  const busy = store.busy.value !== null;
  const recent = store.recent.value;
  const beta = BUILD.channel === 'beta';
  const build = buildTitle(BUILD);
  const now = new Date();

  const recentEntries: MenuEntry[] =
    recent.length === 0
      ? [{ label: 'No recent projects', onSelect: () => undefined, disabled: true }]
      : [
          ...recent.map(
            (entry, i): MenuEntry => ({
              label: entry.projectName,
              detail: `${entry.fileName} · ${ageText(entry.savedAt, now)}`,
              title: `Reopen the copy of ${entry.fileName} saved in this browser`,
              testid: `recent-${i}`,
              onSelect: () => void store.openRecent(entry.fileName),
            }),
          ),
          { kind: 'separator' },
          {
            label: 'Clear recent projects',
            testid: 'recent-clear',
            onSelect: () => {
              for (const entry of store.recent.value) store.forgetRecent(entry.fileName);
            },
          },
        ];

  const fileMenu: MenuEntry[] = [
    { label: 'New Project…', icon: <NewFile />, testid: 'menu-new', onSelect: () => void store.openNewProjectDialog() },
    { label: 'Open…', icon: <Folder />, shortcut: `${MOD}+O`, testid: 'menu-open', onSelect: () => void openFromDisk(store) },
    { kind: 'submenu', label: 'Open Recent', icon: <Clock />, testid: 'menu-recent', entries: recentEntries },
    { kind: 'separator' },
    { label: 'Save', icon: <Disk />, shortcut: `${MOD}+S`, testid: 'menu-save', onSelect: () => void store.saveProject() },
    { label: 'Save As…', shortcut: `${MOD}+Shift+S`, testid: 'menu-save-as', onSelect: () => void store.saveProjectAs() },
    { kind: 'separator' },
    { label: 'Export STL', icon: <Download />, testid: 'menu-export-stl', disabled: busy, onSelect: () => void store.exportStl() },
    { label: 'Export 3MF (color)', testid: 'menu-export-3mf', disabled: busy, onSelect: () => void store.export3mf() },
    { label: 'Import colors from 3MF…', icon: <Palette />, testid: 'menu-import', onSelect: () => void importFromDisk(store) },
    { kind: 'separator' },
    { label: 'About', icon: <Info />, testid: 'menu-about', onSelect: onAbout },
  ];

  return (
    <header class="header">
      <div class="brand">
        <Logo />
        <span>{APP_NAME}</span>
        {beta && (
          <span class="beta-chip" data-testid="beta-chip" title={build}>
            BETA
          </span>
        )}
        <span class="app-version" data-testid="app-version" title={build}>
          v{BUILD.version}
        </span>
      </div>
      <div class="project-chip" data-testid="header-project" title={fileName ? `${store.projectName.value} — ${fileName}${dirty ? ' (modified)' : ''}` : `${store.projectName.value}${dirty ? ' (modified)' : ''}, not saved to a file yet`}>
        <span class="project-name" data-testid="header-project-name">
          {store.projectName.value}
        </span>
        {dirty ? (
          <span class="modified" data-testid="header-modified" aria-label="modified">
            *
          </span>
        ) : null}
        {fileName ? <span class="file-name">{fileName}</span> : null}
      </div>
      <div class="spacer" />
      <Menu label="File" title="File: new, open, save, export, import colors" testid="file-menu" icon={<MenuBars />} entries={fileMenu} />
      <ButtonGroup label="Project">
        <button type="button" class="icon-btn" data-testid="new" aria-label="New Project…" title="New Project…" onClick={() => void store.openNewProjectDialog()}>
          <NewFile />
        </button>
        <button type="button" class="icon-btn" data-testid="open" aria-label={`Open… (${MOD}+O)`} title={`Open a project, or a 3MF to import its colors (${MOD}+O)`} onClick={() => void openFromDisk(store)}>
          <Folder />
        </button>
        <button type="button" class="icon-btn" data-testid="save" aria-label={`Save (${MOD}+S)`} title={`Save (${MOD}+S): downloads ${fileName ?? 'the project as a .hexdio file'}`} onClick={() => void store.saveProject()}>
          <Disk />
        </button>
      </ButtonGroup>
      <ButtonGroup label="History">
        <button type="button" class="icon-btn" data-testid="undo" aria-label={undoTitle} title={undoTitle} disabled={!store.canUndo.value} onClick={() => store.undo()}>
          <Undo />
        </button>
        <button type="button" class="icon-btn" data-testid="redo" aria-label={redoTitle} title={redoTitle} disabled={!store.canRedo.value} onClick={() => store.redo()}>
          <Redo />
        </button>
      </ButtonGroup>
      <button
        type="button"
        class="icon-btn"
        data-testid="theme"
        aria-label={light ? 'Use the dark theme' : 'Use the light theme'}
        title={light ? 'Use the dark theme' : 'Use the light theme'}
        onClick={() => store.toggleTheme()}
      >
        {light ? <Moon /> : <Sun />}
      </button>
    </header>
  );
}
