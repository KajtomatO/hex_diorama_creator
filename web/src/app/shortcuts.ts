import type { Store } from './store';

/**
 * Keyboard shortcuts (PLAN.md D33). New has none: the browser owns Ctrl+N. Inside a text field the field keeps
 * its own undo/redo and typing (digits, W, Esc); open and save still work there.
 */
export type ShortcutAction = 'open' | 'save' | 'saveAs' | 'undo' | 'redo' | 'clearSelection' | 'toolRaise' | 'toolPaint' | 'toolSelect' | 'togglePaintWalls';

/** The part of a KeyboardEvent the mapping reads. */
export interface KeyLike {
  readonly key: string;
  /** The physical key, so Ctrl+Z works on layouts where that key types another letter. */
  readonly code?: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/** The letter a key event stands for: its `code` for letter keys (KeyZ → z), else its `key`, lower-cased. */
function letter(e: KeyLike): string {
  if (e.code && /^Key[A-Z]$/.test(e.code)) return e.code.slice(3).toLowerCase();
  return e.key.toLowerCase();
}

/** D33's action for a key press, or null. `inTextField`: the focus is in an input, textarea or editable element. */
export function shortcutFor(e: KeyLike, inTextField: boolean): ShortcutAction | null {
  const command = e.ctrlKey || e.metaKey;
  const k = letter(e);
  if (command && !e.altKey) {
    if (k === 'o' && !e.shiftKey) return 'open';
    if (k === 's') return e.shiftKey ? 'saveAs' : 'save';
    if (inTextField) return null;
    if (k === 'z') return e.shiftKey ? 'redo' : 'undo';
    if (k === 'y' && !e.shiftKey) return 'redo';
    return null;
  }
  if (inTextField || command || e.altKey) return null;
  if (e.key === 'Escape') return 'clearSelection';
  if (e.shiftKey) return null;
  if (e.key === '1' || e.code === 'Digit1' || e.code === 'Numpad1') return 'toolRaise';
  if (e.key === '2' || e.code === 'Digit2' || e.code === 'Numpad2') return 'toolPaint';
  if (e.key === '3' || e.code === 'Digit3' || e.code === 'Numpad3') return 'toolSelect';
  if (k === 'w') return 'togglePaintWalls';
  return null;
}

/** What only the UI can do for a shortcut: open the file chooser. */
export interface ShortcutUi {
  openFile(): void;
}

/** Runs a shortcut's action on the store. */
export function runShortcut(store: Store, action: ShortcutAction, ui: ShortcutUi): void {
  switch (action) {
    case 'open':
      ui.openFile();
      return;
    case 'save':
      void store.saveProject();
      return;
    case 'saveAs':
      void store.saveProjectAs();
      return;
    case 'undo':
      store.undo();
      return;
    case 'redo':
      store.redo();
      return;
    case 'clearSelection':
      store.clearSelection();
      return;
    case 'toolRaise':
      store.setTool('raise');
      return;
    case 'toolPaint':
      store.setTool('paint');
      return;
    case 'toolSelect':
      store.setTool('select');
      return;
    case 'togglePaintWalls':
      store.togglePaintWalls();
      return;
  }
}

/** Whether a key event's target is somewhere typing goes: an input, a textarea, a select or an editable element. */
export function isTextField(target: EventTarget | null): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean; type?: string } | null;
  if (!el || typeof el.tagName !== 'string') return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  // Buttons-like inputs take no typing, so the tool keys still work while one has focus.
  return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file'].includes((el.type ?? 'text').toLowerCase());
}

/**
 * Listens for the shortcuts on `target` (the window). Nothing fires while the store has a dialog open (the
 * unsaved-changes guard, Save As, New Project) or while `blocked()` says so (the UI's own modal dialogs).
 * Returns the function that removes the listener.
 */
export function installShortcuts(target: Pick<Window, 'addEventListener' | 'removeEventListener'>, store: Store, ui: ShortcutUi, blocked: () => boolean = () => false): () => void {
  const onKey = (e: KeyboardEvent): void => {
    // Holding a key repeats only undo and redo.
    if (e.defaultPrevented || (e.repeat && !['undo', 'redo'].includes(shortcutFor(e, false) ?? ''))) return;
    if (store.dialog.value !== null || store.newProjectDialog.value || blocked()) return;
    const action = shortcutFor(e, isTextField(e.target));
    if (action === null) return;
    e.preventDefault();
    runShortcut(store, action, ui);
  };
  target.addEventListener('keydown', onKey as EventListener);
  return () => target.removeEventListener('keydown', onKey as EventListener);
}
