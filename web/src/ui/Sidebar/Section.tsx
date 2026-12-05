import type { ComponentChildren } from 'preact';
import type { PanelName } from '../../app/store';
import { useStore } from '../context';
import { Chevron } from '../icons';

/**
 * A sidebar section with an uppercase title, as the sibling project's. Its title is also the panel toggle of
 * §8.1 (the View menu's show/hide): a click folds the section, and the layout is remembered between visits.
 */
export function Section({ id, panel, title, extra, children }: { id: string; panel: PanelName; title: string; extra?: ComponentChildren; children: ComponentChildren }) {
  const store = useStore();
  const open = store.layout.value.panels[panel];
  const bodyId = `section-${id}-body`;
  return (
    <section class={`section${open ? '' : ' folded'}`} data-section={id} aria-label={title}>
      <h2>
        <button
          type="button"
          class="section-toggle"
          data-testid={`section-${id}-toggle`}
          aria-expanded={open}
          aria-controls={bodyId}
          title={open ? `Hide ${title}` : `Show ${title}`}
          onClick={() => store.setPanelVisible(panel, !open)}
        >
          <span class="fold">
            <Chevron />
          </span>
          {title}
        </button>
        {extra ? <span class="section-extra">{extra}</span> : null}
      </h2>
      {open ? (
        <div id={bodyId} class="section-body">
          {children}
        </div>
      ) : null}
    </section>
  );
}
