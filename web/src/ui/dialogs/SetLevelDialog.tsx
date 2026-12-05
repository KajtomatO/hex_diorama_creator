import { useState } from 'preact/hooks';
import { useStore } from '../context';
import { NumberBox } from '../NumberBox';
import { formatNumber, LEVEL_SPEC, parseNumberEntry } from '../logic';
import { Dialog, DialogButtons } from './Dialog';

/** §6.3 Set Level…: one level, a whole number 0–9999 (D32), for every selected hex as one undo step. */
export function SetLevelDialog({ initial, onClose }: { initial: number; onClose: () => void }) {
  const store = useStore();
  const [text, setText] = useState(formatNumber(Math.min(LEVEL_SPEC.max, initial), 0));
  const [error, setError] = useState<string | null>(null);
  const count = store.selectionCount.value;
  const submit = (): void => {
    const parsed = parseNumberEntry(text, LEVEL_SPEC);
    if ('error' in parsed) {
      setError(parsed.error);
      return;
    }
    const refused = store.setSelectionLevel(parsed.value);
    if (refused) setError(refused);
    else onClose();
  };
  return (
    <Dialog title="Set level" testid="set-level-dialog" onCancel={onClose} onSubmit={submit}>
      <p class="lead">
        Set {count === 1 ? 'the selected hex' : `all ${count} selected hexes`} to one level, 0 to 9999.
      </p>
      <div class="field">
        <label for="set-level-value">Level</label>
        <NumberBox
          id="set-level-value"
          testid="set-level-input"
          label="Level"
          autofocus
          spec={LEVEL_SPEC}
          text={text}
          invalid={error !== null}
          onText={(t) => {
            setText(t);
            setError(null);
          }}
          onStep={(v) => {
            setText(String(v));
            setError(null);
          }}
        />
      </div>
      {error ? (
        <p class="note error" role="alert" data-testid="set-level-error">
          {error}
        </p>
      ) : null}
      <DialogButtons>
        <button type="button" class="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" class="btn primary" data-testid="set-level-ok">
          Set level
        </button>
      </DialogButtons>
    </Dialog>
  );
}
