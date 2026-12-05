import { HEXDIO_EXTENSION } from '../core/io/projectFile';
import type { Store } from './store';

/** The file chooser's `accept` for File → Open (a project, or a 3MF whose colors are imported, D38). */
export const OPEN_ACCEPT = `${HEXDIO_EXTENSION},.3mf,application/json,model/3mf`;
/** The file chooser's `accept` for File → Import colors from 3MF. */
export const IMPORT_ACCEPT = '.3mf,model/3mf';

/**
 * Opens the browser's file chooser and resolves with the chosen file, or null when the user cancels (where the
 * browser reports it; otherwise the promise just stays pending, which is harmless).
 */
export function chooseFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    const done = (file: File | null): void => {
      input.remove();
      resolve(file);
    };
    input.addEventListener('change', () => done(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => done(null), { once: true });
    document.body.append(input);
    input.click();
  });
}

/** File → Open: the chooser, then the store opens the file (a project after the guard, or a 3MF's colors). */
export async function openFromDisk(store: Store): Promise<boolean> {
  const file = await chooseFile(OPEN_ACCEPT);
  return file ? store.openFile(file) : false;
}

/** File → Import colors from 3MF. */
export async function importFromDisk(store: Store): Promise<boolean> {
  const file = await chooseFile(IMPORT_ACCEPT);
  return file ? store.importColors(file) : false;
}

/**
 * Drag and drop on the window (D38): a dropped `.hexdio` opens (guarded), a dropped `.3mf` imports its colors.
 * Only the first file of a drop counts. Like the shortcuts, a drop does nothing while a modal is open: the
 * store's own questions and the New Project dialog, or the UI's dialogs (`blocked()`); the browser still does not
 * navigate to the file. Returns the function that removes the listeners.
 */
export function installFileDrop(target: Pick<Window, 'addEventListener' | 'removeEventListener'>, store: Store, blocked: () => boolean = () => false): () => void {
  const hasFiles = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const refused = (): boolean => store.dialog.value !== null || store.newProjectDialog.value || blocked();
  const over = (e: DragEvent): void => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = refused() ? 'none' : 'copy';
  };
  const drop = (e: DragEvent): void => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (refused()) return;
    const file = e.dataTransfer?.files[0];
    if (file) void store.openFile(file);
  };
  target.addEventListener('dragover', over as EventListener);
  target.addEventListener('drop', drop as EventListener);
  return () => {
    target.removeEventListener('dragover', over as EventListener);
    target.removeEventListener('drop', drop as EventListener);
  };
}
