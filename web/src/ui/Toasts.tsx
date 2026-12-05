import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AppMessage } from '../app/store';
import { useStore } from './context';
import { Cross } from './icons';
import { MessageBody } from './MessageBody';
import { toastMs } from './logic';

/** One info message: it goes after a while (longer for more lines), but not while the pointer rests on it. */
function Toast({ message, onClose }: { message: AppMessage; onClose: () => void }) {
  const [held, setHeld] = useState(false);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => close.current(), toastMs(message.lines));
    return () => clearTimeout(timer);
  }, [held]);
  return (
    <div class={`card toast ${message.kind}`} data-testid="toast" role="status" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocusIn={() => setHeld(true)} onFocusOut={() => setHeld(false)}>
      <div class="toast-head">
        <strong>{message.title}</strong>
        <button type="button" class="mini" data-testid="toast-close" aria-label="Dismiss" title="Dismiss" onClick={onClose}>
          <Cross />
        </button>
      </div>
      <div class="toast-body">
        <MessageBody lines={message.lines} />
      </div>
    </div>
  );
}

/** Info messages (export and import summaries, "No colors found") as toasts in the viewport's lower right. */
export function Toasts({ extra }: { extra?: ComponentChildren }) {
  const store = useStore();
  const infos = store.messages.value.filter((m) => m.kind === 'info');
  return (
    <div class="toasts" aria-live="polite">
      {extra}
      {infos.map((m) => (
        <Toast key={m.id} message={m} onClose={() => store.dismissMessage(m.id)} />
      ))}
    </div>
  );
}
