import { useState } from 'preact/hooks';
import { downloadName } from '../../app/download';
import { HEXDIO_EXTENSION } from '../../core/io/projectFile';
import { useStore } from '../context';
import { Dialog, DialogButtons } from './Dialog';

/**
 * Save As: the file name. A browser cannot write to a chosen folder (D29: no File System Access API), so the
 * project downloads under this name and the session counts as saved to it.
 */
export function SaveAsDialog({ suggestedName }: { suggestedName: string }) {
  const store = useStore();
  const [name, setName] = useState(suggestedName);
  const blank = name.trim() === '';
  return (
    <Dialog title="Save As" testid="save-as-dialog" onCancel={() => store.answerSaveAs(null)} onSubmit={() => !blank && store.answerSaveAs(name.trim())}>
      <label class="field">
        <span>File name</span>
        <input class="text" type="text" data-testid="save-as-input" data-autofocus value={name} onInput={(e) => setName(e.currentTarget.value)} />
      </label>
      <p class="hint">{blank ? 'Enter a file name.' : `Downloads as ${downloadName(name, HEXDIO_EXTENSION)} to your browser's download folder.`}</p>
      <DialogButtons>
        <button type="button" class="btn" onClick={() => store.answerSaveAs(null)}>
          Cancel
        </button>
        <button type="submit" class="btn primary" data-testid="save-as-ok" disabled={blank}>
          Save
        </button>
      </DialogButtons>
    </Dialog>
  );
}
