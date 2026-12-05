import { useStore } from '../context';
import { Dialog, DialogButtons } from './Dialog';

/**
 * §8.8 the unsaved-changes guard before New, Open and Open Recent: Save / Discard / Cancel. Save goes on only once
 * the file is saved; cancelling the Save As name cancels the whole action (the store handles that).
 */
export function UnsavedDialog({ projectName }: { projectName: string }) {
  const store = useStore();
  return (
    <Dialog title="Unsaved changes" testid="unsaved-dialog" onCancel={() => store.answerUnsaved('cancel')}>
      <p class="lead">
        <strong>{projectName}</strong> has changes that are not saved. Save them before going on?
      </p>
      <DialogButtons>
        <button type="button" class="btn" data-testid="unsaved-cancel" onClick={() => store.answerUnsaved('cancel')}>
          Cancel
        </button>
        <button type="button" class="btn" data-testid="unsaved-discard" onClick={() => store.answerUnsaved('discard')}>
          Discard
        </button>
        <button type="button" class="btn primary" data-testid="unsaved-save" data-autofocus onClick={() => store.answerUnsaved('save')}>
          Save
        </button>
      </DialogButtons>
    </Dialog>
  );
}
