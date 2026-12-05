// Drag-and-drop opening (PLAN.md D38): what a drop on the window does, with a fake window and fake drag events.
import { describe, expect, it } from 'vitest';
import { installFileDrop } from '../../../src/app/files';
import type { FileLike } from '../../../src/app/store';
import { makeStore } from './helpers';

type Listener = (event: unknown) => void;

class FakeWindow {
  readonly listeners = new Map<string, Listener>();
  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, listener);
  }
  removeEventListener(type: string): void {
    this.listeners.delete(type);
  }
  /** Fires a drag event carrying `file`; returns whether it was cancelled and the drop effect it was given. */
  fire(type: 'dragover' | 'drop', file: FileLike): { cancelled: boolean; dropEffect: string } {
    const transfer = { types: ['Files'], files: [file], dropEffect: 'unset' };
    let cancelled = false;
    this.listeners.get(type)?.({ dataTransfer: transfer, preventDefault: () => (cancelled = true) });
    return { cancelled, dropEffect: transfer.dropEffect };
  }
}

function setup(blocked = () => false) {
  const h = makeStore();
  const opened: string[] = [];
  h.store.openFile = async (file: FileLike) => {
    opened.push(file.name);
    return true;
  };
  const win = new FakeWindow();
  const remove = installFileDrop(win as unknown as Window, h.store, blocked);
  return { ...h, win, opened, remove };
}

const file: FileLike = { name: 'castle.hexdio', arrayBuffer: async () => new ArrayBuffer(0) };

describe('drag and drop (D38)', () => {
  it('a dropped file is opened', () => {
    const { win, opened } = setup();
    expect(win.fire('dragover', file)).toEqual({ cancelled: true, dropEffect: 'copy' });
    expect(win.fire('drop', file).cancelled).toBe(true);
    expect(opened).toEqual(['castle.hexdio']);
  });

  it('nothing opens under the New Project dialog, a store question or a UI modal; the browser still keeps the file', async () => {
    let modal = false;
    const { store, win, opened } = setup(() => modal);
    store.start();
    expect(store.newProjectDialog.value).toBe(true);
    expect(win.fire('dragover', file)).toEqual({ cancelled: true, dropEffect: 'none' });
    expect(win.fire('drop', file).cancelled).toBe(true);
    store.cancelNewProjectDialog();

    void store.saveProjectAs();
    expect(store.dialog.value?.kind).toBe('saveAs');
    win.fire('drop', file);
    store.answerSaveAs(null);

    modal = true;
    win.fire('drop', file);
    expect(opened).toEqual([]);

    modal = false;
    win.fire('drop', file);
    expect(opened).toEqual(['castle.hexdio']);
  });

  it('the returned function removes the listeners', () => {
    const { win, remove } = setup();
    remove();
    expect(win.listeners.size).toBe(0);
  });
});
