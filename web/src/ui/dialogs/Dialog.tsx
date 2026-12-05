import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { openModals } from '../context';

export interface DialogProps {
  /** The heading, also the dialog's accessible name. */
  title: string;
  testid: string;
  /** Esc, the dialog's own cancel and Cancel buttons call this. */
  onCancel: () => void;
  /** The form's submit (Enter in a field, the primary button). Without it the dialog has no form. */
  onSubmit?: () => void;
  /** Wider for the New Project dialog and long messages. */
  wide?: boolean;
  /** A class for the dialog's tone, e.g. 'error'. */
  tone?: 'info' | 'warning' | 'error';
  children: ComponentChildren;
}

const FOCUSABLE = 'input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), button:not(:disabled), [href], [tabindex]:not([tabindex="-1"])';

/**
 * A modal dialog, as the sibling project's switch window: a native <dialog> opened with showModal(), so the page
 * behind it takes no clicks or focus. It is mounted only while open. Focus starts on the element marked
 * `data-autofocus` (else the first control), Tab stays inside, Esc cancels, and on close the focus goes back where
 * it was. A click on the backdrop does nothing, so a half-filled form is never lost to a stray click.
 */
export function Dialog({ title, testid, onCancel, onSubmit, wide = false, tone, children }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef(onCancel);
  cancel.current = onCancel;

  useLayoutEffect(() => {
    const element = dialog.current!;
    const before = document.activeElement as HTMLElement | null;
    openModals.value++;
    if (!element.open) element.showModal();
    const first = element.querySelector<HTMLElement>('[data-autofocus]') ?? element.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    if (first instanceof HTMLInputElement && first.type === 'text') first.select();
    return () => {
      openModals.value--;
      if (element.open) element.close();
      if (before && before.isConnected && before !== document.body) before.focus({ preventScroll: true });
    };
  }, []);

  // Closed by the browser itself (Chromium closes on a second Esc): the question goes with it.
  useEffect(() => {
    const element = dialog.current!;
    const closed = (): void => cancel.current();
    element.addEventListener('close', closed);
    return () => element.removeEventListener('close', closed);
  }, []);

  // Tab and Shift+Tab go round the dialog's own controls, and never out of it to the browser's.
  const trap = (event: KeyboardEvent): void => {
    if (event.key !== 'Tab') return;
    const controls = [...(dialog.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (controls.length === 0) return;
    const first = controls[0], last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const id = `${testid}-title`;
  const body = (
    <>
      <h2 id={id}>{title}</h2>
      {children}
    </>
  );
  return (
    <dialog
      ref={dialog}
      class={`dialog${wide ? ' wide' : ''}${tone ? ` ${tone}` : ''}`}
      data-testid={testid}
      aria-labelledby={id}
      onKeyDown={trap}
      onCancel={(event) => {
        event.preventDefault();
        cancel.current();
      }}
    >
      {onSubmit ? (
        <form
          method="dialog"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          {body}
        </form>
      ) : (
        <div class="dialog-body">{body}</div>
      )}
    </dialog>
  );
}

/** The row of buttons at the foot of a dialog, primary last (right). */
export function DialogButtons({ children }: { children: ComponentChildren }) {
  return <div class="dialog-buttons">{children}</div>;
}
