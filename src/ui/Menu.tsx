import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Caret, Chevron } from './icons';

/** One entry of a {@link Menu}. */
export type MenuEntry =
  | {
      readonly kind?: 'item';
      readonly label: string;
      readonly onSelect: () => void;
      readonly shortcut?: string;
      readonly disabled?: boolean;
      readonly title?: string;
      readonly testid?: string;
      readonly icon?: JSX.Element;
      /** A muted second part of the label, e.g. a recent project's file name. */
      readonly detail?: string;
    }
  | { readonly kind: 'separator' }
  | { readonly kind: 'submenu'; readonly label: string; readonly entries: readonly MenuEntry[]; readonly testid?: string; readonly icon?: JSX.Element; readonly disabled?: boolean };

type ItemEntry = Extract<MenuEntry, { label: string }>;

/**
 * A drop-down menu behind a header button (§8.2 File menu), with the WAI-ARIA menu keyboard: the arrows move,
 * Home/End jump, Enter/Space choose, ArrowRight opens a submenu and ArrowLeft closes it, Esc closes (and gives the
 * focus back to the button), Tab and a click outside close. Esc is marked handled, so it does not also clear the
 * selection.
 */
export function Menu({ label, title, testid, icon, entries }: { label: string; title: string; testid: string; icon?: JSX.Element; entries: readonly MenuEntry[] }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent): void => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', outside, true);
    return () => window.removeEventListener('pointerdown', outside, true);
  }, [open]);

  const close = (refocus: boolean): void => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };

  return (
    <div class="menu-root" ref={root}>
      <button
        ref={button}
        type="button"
        class="icon-btn labelled"
        data-testid={testid}
        aria-haspopup="menu"
        aria-expanded={open}
        title={title}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {icon}
        {label}
        <span class="caret">
          <Caret />
        </span>
      </button>
      {open ? <MenuList entries={entries} label={label} testid={`${testid}-list`} onClose={close} autoFocus /> : null}
    </div>
  );
}

function items(list: HTMLElement): HTMLElement[] {
  return [...list.querySelectorAll<HTMLElement>(':scope > li > [role="menuitem"]:not([aria-disabled="true"])')];
}

function MenuList({ entries, label, testid, onClose, autoFocus, sub = false, onBack }: { entries: readonly MenuEntry[]; label: string; testid: string; onClose: (refocus: boolean) => void; autoFocus: boolean; sub?: boolean; onBack?: () => void }) {
  const list = useRef<HTMLUListElement>(null);
  /** The open submenu, and whether the keyboard opened it (then its first item takes the focus). */
  const [openSub, setOpenSubState] = useState<{ index: number; focus: boolean } | null>(null);
  const setOpenSub = (index: number | null, focus = false): void => setOpenSubState(index === null ? null : { index, focus });

  useLayoutEffect(() => {
    if (autoFocus && list.current) items(list.current)[0]?.focus();
  }, []);

  const move = (event: KeyboardEvent): void => {
    const all = items(list.current!);
    const at = all.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    switch (event.key) {
      case 'ArrowDown':
        next = (at + 1) % all.length;
        break;
      case 'ArrowUp':
        next = (at - 1 + all.length) % all.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = all.length - 1;
        break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        if (sub && onBack) onBack();
        else onClose(true);
        return;
      case 'ArrowLeft':
        if (sub && onBack) {
          event.preventDefault();
          event.stopPropagation();
          onBack();
        }
        return;
      case 'Tab':
        onClose(false);
        return;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    all[next]?.focus();
  };

  return (
    <ul ref={list} class={`menu${sub ? ' submenu' : ''}`} role="menu" aria-label={label} data-testid={testid} onKeyDown={move}>
      {entries.map((entry, i) => {
        if (entry.kind === 'separator') return <li key={`s${i}`} role="separator" class="menu-sep" />;
        const item = entry as ItemEntry;
        if (item.kind === 'submenu') {
          const expanded = openSub?.index === i;
          return (
            <li
              key={item.label}
              class="menu-sub"
              role="none"
              onMouseEnter={(event) => {
                if (item.disabled) return;
                setOpenSub(i);
                (event.currentTarget.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true });
              }}
              onMouseLeave={() => setOpenSub(null)}
            >
              <div
                role="menuitem"
                tabIndex={-1}
                class="menu-item"
                aria-haspopup="menu"
                aria-expanded={expanded}
                aria-disabled={item.disabled || undefined}
                data-testid={item.testid}
                // A click opens it and never closes it: the pointer's hover has already opened it before the click lands.
                onClick={() => !item.disabled && !expanded && setOpenSub(i)}
                onKeyDown={(event) => {
                  if (item.disabled) return;
                  if (event.key === 'ArrowRight' || event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    event.stopPropagation();
                    setOpenSub(i, true);
                  }
                }}
              >
                <span class="menu-icon">{item.icon}</span>
                <span class="menu-label">{item.label}</span>
                <span class="menu-arrow">
                  <Chevron />
                </span>
              </div>
              {expanded ? (
                <MenuList
                  entries={item.entries}
                  label={item.label}
                  testid={`${item.testid ?? 'submenu'}-list`}
                  onClose={onClose}
                  autoFocus={openSub?.focus ?? false}
                  sub
                  onBack={() => {
                    setOpenSub(null);
                    items(list.current!)[entries.slice(0, i).filter((e) => e.kind !== 'separator' && !(e as ItemEntry).disabled).length]?.focus();
                  }}
                />
              ) : null}
            </li>
          );
        }
        const plain = item as Extract<MenuEntry, { onSelect: () => void }>;
        const choose = (): void => {
          if (plain.disabled) return;
          onClose(true);
          plain.onSelect();
        };
        return (
          <li key={`${item.label}${i}`} role="none">
            <div
              role="menuitem"
              tabIndex={-1}
              class="menu-item"
              aria-disabled={item.disabled || undefined}
              title={plain.title}
              data-testid={item.testid}
              onClick={choose}
              onMouseEnter={(event) => !item.disabled && (event.currentTarget as HTMLElement).focus({ preventScroll: true })}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  event.stopPropagation();
                  choose();
                }
              }}
            >
              <span class="menu-icon">{item.icon}</span>
              <span class="menu-label">
                {item.label}
                {plain.detail ? <span class="menu-detail">{plain.detail}</span> : null}
              </span>
              {plain.shortcut ? <kbd class="menu-key">{plain.shortcut}</kbd> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** A labelled group of header buttons. */
export function ButtonGroup({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <div class="btn-group" role="group" aria-label={label}>
      {children}
    </div>
  );
}
