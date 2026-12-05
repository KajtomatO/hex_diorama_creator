import { useState } from 'preact/hooks';
import { type PaletteColor, rgbToHex } from '../../core/model';
import { Dialog, DialogButtons } from './Dialog';

/** §8.5 Rename…: the color's new name, or null when cancelled. A blank name shows the color's #RRGGBB code. */
export function RenameColorDialog({ color, onClose }: { color: PaletteColor; onClose: (name: string | null) => void }) {
  const [name, setName] = useState(color.name);
  return (
    <Dialog title="Rename color" testid="rename-color-dialog" onCancel={() => onClose(null)} onSubmit={() => onClose(name.trim())}>
      <p class="lead">
        <i class="swatch inline" style={{ background: rgbToHex(color.rgb) }} /> {rgbToHex(color.rgb)}
      </p>
      <label class="field">
        <span>Name</span>
        <input class="text" type="text" data-testid="rename-color-input" data-autofocus value={name} maxLength={200} onInput={(e) => setName(e.currentTarget.value)} />
      </label>
      <DialogButtons>
        <button type="button" class="btn" onClick={() => onClose(null)}>
          Cancel
        </button>
        <button type="submit" class="btn primary" data-testid="rename-color-ok">
          Rename
        </button>
      </DialogButtons>
    </Dialog>
  );
}
