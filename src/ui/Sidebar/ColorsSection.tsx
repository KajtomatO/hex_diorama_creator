import { useEffect, useRef, useState } from 'preact/hooks';
import { paletteLabel } from '../../app/format';
import { grooveRefForPaletteClick } from '../../core/editing';
import { type PaletteColor, parseHexColor, rgbToHex } from '../../core/model';
import { useStore } from '../context';
import { RenameColorDialog } from '../dialogs/RenameColorDialog';
import { ArrowDown, ArrowUp, Plus } from '../icons';

/** Opens a color input's picker: showPicker where the browser has it, a click otherwise. */
function openPicker(input: HTMLInputElement | null): void {
  if (!input) return;
  try {
    input.showPicker();
  } catch {
    input.click();
  }
}

/**
 * §8.5: the palette in order, a swatch and a name per row, ★ on position 0, [3MF] after imported colors, and a
 * "groove" tag on the groove color. A click on a row picks the active color and switches to Paint (D10); the
 * selection follows the color by id as the list rebuilds. Add / Edit… use the browser's color picker (an edit
 * is live, and the store merges it into one undo step); Rename… asks in a dialog.
 *
 * Keys in the list: ↑ ↓ pick the row above or below, Alt+↑ ↓ move the color, Enter edits, F2 renames, Delete
 * removes.
 */
export function ColorsSection() {
  const store = useStore();
  void store.colorsRevision.value;
  void store.projectRevision.value;
  const colors = store.paletteColors.value;
  const project = store.project.value;
  const activeId = store.activeColorId.value;
  const position = colors.findIndex((c) => c.id === activeId);
  const active: PaletteColor | undefined = colors[position];
  const grooveId = project.palette.resolveId(store.grooveRef.value);
  const grooveOn = store.grooveColorEnabled.value;
  const grooveIsActive = active !== undefined && grooveRefForPaletteClick(project, active.id) === store.grooveRef.value;

  const [renaming, setRenaming] = useState<PaletteColor | null>(null);
  const [error, setError] = useState<string | null>(null);
  const addInput = useRef<HTMLInputElement>(null);
  const editInput = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  // The selected row stays in sight as the list rebuilds or the selection moves.
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [activeId, colors.length]);

  const report = (message: string | null): void => setError(message);
  const edit = (): void => {
    if (!active || !editInput.current) return;
    editInput.current.value = rgbToHex(active.rgb).toLowerCase();
    openPicker(editInput.current);
  };
  const remove = (): void => {
    if (active && colors.length > 1) report(store.removeColor(active.id));
  };

  return (
    <div class="colors">
      <ul
        ref={list}
        class="palette"
        role="listbox"
        tabIndex={0}
        aria-label="Palette colors"
        aria-activedescendant={active ? `palette-row-${active.id}` : undefined}
        data-testid="palette"
        onKeyDown={(event) => {
          if (!active) return;
          const at = position;
          if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && event.altKey) {
            report(event.key === 'ArrowUp' ? store.moveColorUp(active.id) : store.moveColorDown(active.id));
          } else if (event.key === 'ArrowUp' && at > 0) {
            store.clickPaletteRow(colors[at - 1].id);
          } else if (event.key === 'ArrowDown' && at < colors.length - 1) {
            store.clickPaletteRow(colors[at + 1].id);
          } else if (event.key === 'Home') {
            store.clickPaletteRow(colors[0].id);
          } else if (event.key === 'End') {
            store.clickPaletteRow(colors[colors.length - 1].id);
          } else if (event.key === 'Enter') {
            edit();
          } else if (event.key === 'F2') {
            setRenaming(active);
          } else if (event.key === 'Delete') {
            remove();
          } else {
            return;
          }
          event.preventDefault();
        }}
      >
        {colors.map((color, i) => {
          const selected = color.id === activeId;
          return (
            <li
              key={color.id}
              id={`palette-row-${color.id}`}
              class="palette-row"
              role="option"
              aria-selected={selected}
              data-color-id={color.id}
              data-testid={`palette-row-${i}`}
              title={`${paletteLabel(color, i)} — ${rgbToHex(color.rgb)}${color.source === 'imported' ? `, extruder slot ${(color.importIndex ?? 0) + 1} of the imported 3MF` : ''}. Click to paint with it; double-click to edit.`}
              onClick={() => store.clickPaletteRow(color.id)}
              onDblClick={() => {
                store.clickPaletteRow(color.id);
                edit();
              }}
            >
              <i class="swatch" style={{ background: rgbToHex(color.rgb) }} />
              <span class="palette-name">
                {i === 0 ? <span class="star" aria-label="default color">★ </span> : null}
                {color.name || rgbToHex(color.rgb)}
              </span>
              {grooveOn && color.id === grooveId ? <span class="tag" title="The groove color (Groove → selected changes it)">groove</span> : null}
              {color.source === 'imported' ? <span class="tag accent" title={`Imported from a 3MF, extruder slot ${(color.importIndex ?? 0) + 1}`}>3MF</span> : null}
            </li>
          );
        })}
      </ul>

      <div class="button-row">
        <button
          type="button"
          class="btn small"
          data-testid="color-add"
          title="Add a color: pick it in the browser's color picker; its name is its #RRGGBB code"
          onClick={() => {
            if (addInput.current && active) addInput.current.value = rgbToHex(active.rgb).toLowerCase();
            openPicker(addInput.current);
          }}
        >
          <Plus />
          Add
        </button>
        <button type="button" class="btn small" data-testid="color-edit" title="Edit the selected color (also: double-click its row)" disabled={!active} onClick={edit}>
          Edit…
        </button>
        <button type="button" class="btn small" data-testid="color-rename" title="Rename the selected color (F2)" disabled={!active} onClick={() => active && setRenaming(active)}>
          Rename…
        </button>
        <button
          type="button"
          class="btn small"
          data-testid="color-remove"
          title={colors.length <= 1 ? 'The palette keeps at least one color' : 'Remove the selected color: hexes that used it go back to the default (★) color'}
          disabled={!active || colors.length <= 1}
          onClick={remove}
        >
          Remove
        </button>
      </div>
      <div class="button-row">
        <span class="move-buttons">
          <button type="button" class="btn small icon" data-testid="color-up" aria-label="Move the color up" title="Move up (Alt+↑). The top color is the default (★)." disabled={position <= 0} onClick={() => active && report(store.moveColorUp(active.id))}>
            <ArrowUp />
          </button>
          <button type="button" class="btn small icon" data-testid="color-down" aria-label="Move the color down" title="Move down (Alt+↓)" disabled={position < 0 || position >= colors.length - 1} onClick={() => active && report(store.moveColorDown(active.id))}>
            <ArrowDown />
          </button>
        </span>
        <button
          type="button"
          class="btn small groove-btn"
          data-testid="groove-to-selected"
          title={grooveIsActive ? 'The selected color is already the groove color' : 'Make the selected color the groove color'}
          disabled={!active || grooveIsActive}
          onClick={() => report(store.grooveToSelected())}
        >
          Groove → selected
        </button>
      </div>
      {error ? (
        <p class="note error" role="alert">
          {error}
        </p>
      ) : null}

      {/* The pickers: off screen, but real inputs, so the browser can anchor its picker and tests can fill them. */}
      <input
        ref={addInput}
        class="picker-input"
        type="color"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="color-add-input"
        onChange={(event) => {
          const rgb = parseHexColor(event.currentTarget.value);
          if (rgb) report(store.addColor(rgb));
        }}
      />
      <input
        ref={editInput}
        class="picker-input"
        type="color"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="color-edit-input"
        onInput={(event) => {
          const rgb = parseHexColor(event.currentTarget.value);
          if (rgb && active) report(store.setColorRgb(active.id, rgb));
        }}
      />
      {renaming ? (
        <RenameColorDialog
          color={renaming}
          onClose={(name) => {
            const color = renaming;
            setRenaming(null);
            if (name !== null && name !== color.name) report(store.renameColor(color.id, name));
          }}
        />
      ) : null}
    </div>
  );
}
