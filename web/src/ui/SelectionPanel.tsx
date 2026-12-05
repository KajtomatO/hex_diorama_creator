import { useStore } from './context';

/**
 * §8.1 the selection panel, over the viewport's top-left while the Select tool is active (§6.3): Raise / Lower /
 * Set Level… / Paint / Clear, each one undo step over the whole selection. Off while nothing is selected.
 */
export function SelectionPanel({ onSetLevel }: { onSetLevel: () => void }) {
  const store = useStore();
  if (store.tool.value !== 'select') return null;
  const count = store.selectionCount.value;
  const none = count === 0;
  const walls = store.paintWalls.value;
  return (
    <div class="card selection-card" data-testid="selection-panel" role="toolbar" aria-label="Selection">
      <h2>
        Selection <span class="count" data-testid="selection-count">{none ? 'none' : `${count} ${count === 1 ? 'hex' : 'hexes'}`}</span>
      </h2>
      <div class="selection-buttons">
        <button type="button" class="btn small" data-testid="sel-raise" disabled={none} title="Raise every selected hex one level" onClick={() => store.raiseSelection()}>
          Raise
        </button>
        <button type="button" class="btn small" data-testid="sel-lower" disabled={none} title="Lower every selected hex one level (not below 0)" onClick={() => store.lowerSelection()}>
          Lower
        </button>
        <button type="button" class="btn small" data-testid="sel-set-level" disabled={none} title="Set every selected hex to one level" onClick={onSetLevel}>
          Set Level…
        </button>
        <button type="button" class="btn small" data-testid="sel-paint" disabled={none} title={walls ? 'Paint the walls of the selected hexes with the selected color' : 'Paint the selected hexes with the selected color'} onClick={() => store.paintSelection()}>
          Paint
        </button>
        <button type="button" class="btn small" data-testid="sel-clear" disabled={none} title="Clear the selection (Esc)" onClick={() => store.clearSelection()}>
          Clear
        </button>
      </div>
      {none ? <p class="hint">Click hexes or drag a box to select. Right-click or right-drag removes.</p> : null}
    </div>
  );
}
