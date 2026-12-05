import { useStore } from './context';
import { toolHint } from './logic';

/**
 * §8.7 the status bar, as the sibling project's strip under the view: the hex under the pointer (or a short note
 * such as "Restored from autosave" while one is set), the maximum height, the hex count, Modified / Saved, and
 * what the mouse does with the active tool.
 */
export function StatusStrip() {
  const store = useStore();
  const note = store.statusNote.value;
  const dirty = store.dirty.value;
  return (
    <footer class="status" data-testid="status">
      {note ? (
        <span class="item note-item" data-testid="status-note">
          {note}
        </span>
      ) : (
        <span class="item hover" data-testid="status-hover">
          {store.hoverText.value}
        </span>
      )}
      <span class="item" data-testid="status-max-height" title="Highest level × hex height + plate thickness">
        {store.maxHeightText.value}
      </span>
      <span class="item" data-testid="status-hexes" title={store.gridText.value}>
        {store.hexCountText.value}
      </span>
      <span class={`item${dirty ? ' modified' : ''}`} data-testid="status-dirty">
        {store.dirtyText.value}
      </span>
      <span class="hint" data-testid="status-hint">
        {toolHint(store.tool.value, store.paintWalls.value)}
      </span>
    </footer>
  );
}
