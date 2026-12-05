import type { AppMessage } from '../../app/store';
import { MessageBody } from '../MessageBody';
import { Dialog, DialogButtons } from './Dialog';

/**
 * A warning or an error the user must see (§8.8: a load's repairs; failed opens, imports and exports with their
 * diagnostics; a 3MF export whose colors share an extruder, D26). Info messages are toasts instead.
 */
export function MessageDialog({ message, onClose }: { message: AppMessage; onClose: () => void }) {
  return (
    <Dialog title={message.title} testid="message-dialog" onCancel={onClose} tone={message.kind} wide={message.lines.length > 4}>
      <div class="message-body" data-kind={message.kind}>
        <MessageBody lines={message.lines} />
      </div>
      <DialogButtons>
        <button type="button" class="btn primary" data-autofocus data-testid="message-ok" onClick={onClose}>
          OK
        </button>
      </DialogButtons>
    </Dialog>
  );
}
