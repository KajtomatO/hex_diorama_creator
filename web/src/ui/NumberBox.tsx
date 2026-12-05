import { useEffect, useRef, useState } from 'preact/hooks';
import { formatNumber, type NumberSpec, parseNumberEntry, stepEntry } from './logic';

export interface NumberBoxProps {
  id: string;
  /** What the box shows. */
  text: string;
  /**
   * The committed value, for a box bound to one: a step on typing that does not parse then drops the typing
   * (`onRevert`) instead of stepping, as Qt does. Without it such a step starts from the range's minimum.
   */
  value?: number;
  spec: NumberSpec;
  /** Every keystroke. */
  onText: (text: string) => void;
  /** A step from the arrows, the wheel or the stepper buttons, with the stepped value. */
  onStep: (value: number) => void;
  /** Enter and focus-out (§8.6: typing commits there). */
  onCommit?: () => void;
  /** Esc: drop the typing. */
  onRevert?: () => void;
  invalid?: boolean;
  disabled?: boolean;
  label: string;
  unit?: string;
  testid?: string;
  /** Marks the box for the dialog's first focus. */
  autofocus?: boolean;
}

/**
 * A number entry in the sibling project's look (a right-aligned box) with a spin box's ▲▼ stepper: ArrowUp and
 * ArrowDown step (Shift ten steps), as does the wheel while the box has focus. Stepping hands the new value to
 * `onStep`, which commits at once (§8.6); typing goes to `onText` and commits on Enter or focus-out.
 */
export function NumberBox(props: NumberBoxProps) {
  const { id, text, spec, onText, onStep, onCommit, onRevert, invalid = false, disabled = false, label, unit, testid, autofocus = false } = props;
  const box = useRef<HTMLInputElement>(null);
  const latest = useRef(props);
  latest.current = props;

  const step = (direction: 1 | -1, multiplier = 1): void => {
    const { text: typed, spec: s, value, onStep: commit, onRevert: revert } = latest.current;
    const next = stepEntry(typed, s, direction, multiplier, value);
    if (next === null) revert?.();
    else commit(next);
  };

  // Non-passive, so the wheel over a focused box steps it instead of scrolling the sidebar.
  useEffect(() => {
    const element = box.current!;
    const wheel = (event: WheelEvent): void => {
      if (element !== document.activeElement || latest.current.disabled) return;
      event.preventDefault();
      const delta = event.deltaY || event.deltaX;
      if (delta !== 0) step(delta < 0 ? 1 : -1, event.shiftKey ? 10 : 1);
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  return (
    <span class={`numbox${invalid ? ' invalid' : ''}${disabled ? ' disabled' : ''}`}>
      <input
        ref={box}
        id={id}
        class="num"
        type="text"
        inputMode={spec.decimals === 0 ? 'numeric' : 'decimal'}
        autocomplete="off"
        spellcheck={false}
        role="spinbutton"
        aria-label={unit ? `${label} (${unit})` : label}
        aria-valuemin={spec.min}
        aria-valuemax={spec.max}
        aria-valuetext={text}
        aria-invalid={invalid || undefined}
        data-testid={testid}
        data-autofocus={autofocus ? '' : undefined}
        disabled={disabled}
        value={text}
        onInput={(event) => onText(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            step(event.key === 'ArrowUp' ? 1 : -1, event.shiftKey ? 10 : 1);
          } else if (event.key === 'Enter' && onCommit) {
            onCommit();
          } else if (event.key === 'Escape' && onRevert) {
            // Esc reverts the typing; it must not also clear the selection or close a dialog.
            event.preventDefault();
            event.stopPropagation();
            onRevert();
          }
        }}
        onBlur={() => onCommit?.()}
      />
      {unit ? <span class="numbox-unit" aria-hidden="true">{unit}</span> : null}
      <span class="steppers" aria-hidden="true">
        <button type="button" tabIndex={-1} disabled={disabled} title={`+${formatNumber(spec.step, spec.decimals)}`} onMouseDown={(e) => e.preventDefault()} onClick={() => step(1)}>
          <svg viewBox="0 0 10 6"><path d="M1 5l4-4 4 4" /></svg>
        </button>
        <button type="button" tabIndex={-1} disabled={disabled} title={`−${formatNumber(spec.step, spec.decimals)}`} onMouseDown={(e) => e.preventDefault()} onClick={() => step(-1)}>
          <svg viewBox="0 0 10 6"><path d="M1 1l4 4 4-4" /></svg>
        </button>
      </span>
    </span>
  );
}

/**
 * A number field bound to a value in the project (§8.6): shows the value until the user types; Enter or focus-out
 * commits the typing through `commit`, which returns the message to show in red (the field then snaps back to the
 * project's value) or null. Steps commit at once. `onDraft` reports what is typed, for a live hint. A change of
 * `resetKey` (e.g. a new project, or another field's change applied) clears the message, as the Python panel does.
 */
export function CommitNumberField(props: {
  id: string;
  value: number;
  spec: NumberSpec;
  commit: (value: number) => string | null;
  label: string;
  unit?: string;
  testid?: string;
  disabled?: boolean;
  onDraft?: (value: number | null) => void;
  resetKey?: string | number;
}) {
  const { id, value, spec, commit, label, unit, testid, disabled, onDraft, resetKey } = props;
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A new value from elsewhere (undo, another field) or a new project makes an old message stale.
  useEffect(() => setError(null), [value, resetKey]);

  const apply = (next: number): void => {
    setDraft(null);
    onDraft?.(null);
    if (next === value) {
      setError(null);
      return;
    }
    setError(commit(next));
  };
  const commitDraft = (): void => {
    if (draft === null) return;
    const parsed = parseNumberEntry(draft, spec);
    if ('error' in parsed) {
      // §8.6: the message in red, and the field snaps back to the project's value.
      setDraft(null);
      onDraft?.(null);
      setError(parsed.error);
      return;
    }
    apply(parsed.value);
  };

  return (
    <>
      <NumberBox
        id={id}
        text={draft ?? formatNumber(value, spec.decimals)}
        value={value}
        spec={spec}
        label={label}
        unit={unit}
        testid={testid}
        disabled={disabled}
        invalid={error !== null}
        onText={(text) => {
          setDraft(text);
          if (onDraft) {
            const parsed = parseNumberEntry(text, spec);
            onDraft('value' in parsed ? parsed.value : null);
          }
        }}
        onStep={apply}
        onCommit={commitDraft}
        onRevert={() => {
          setDraft(null);
          setError(null);
          onDraft?.(null);
        }}
      />
      {error ? (
        <p class="note error" role="alert" data-testid={testid ? `${testid}-error` : undefined}>
          {error}
        </p>
      ) : null}
    </>
  );
}
