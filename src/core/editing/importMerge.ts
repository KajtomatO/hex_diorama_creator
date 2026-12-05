import { type PaletteColor, type Project, type RGB, normRgb } from '../model';
import type { ImportedColor } from '../io/importedColor';
import { AddColor, RemoveColor, SetColorImport } from './commands';
import type { UndoStack } from './history';

/** What an import did to the palette, for the status message (§11.3 step 4). */
export interface ImportMergeResult {
  /** Distinct colors the file holds. */
  readonly found: number;
  /** Imported colors appended to the palette. */
  readonly added: number;
  /** Unused palette colors dropped. */
  readonly removed: number;
  /** Palette entries kept and pinned to a slot of the new file (D14, D24), including builtin ones marked imported. */
  readonly repinned: number;
  /** Imported entries whose color the new file lacks, now builtin (D24). */
  readonly unpinned: number;
  /** Whether an undo step was recorded; false when the palette already matched the file (D15) or it was empty (D21). */
  readonly changed: boolean;
}

/**
 * Merges the colors of a slicer 3MF into the palette as one undo step (DESIGN.md §11.3, with the fixes of PLAN.md
 * D14, D15, D21, D24):
 *
 * 1. Keep position 0 and every color a face, wall or the groove references (the groove even while switched off).
 *    Of the other colors, keep the first whose RGB is in the file (if no kept color has that RGB yet) and drop
 *    the rest. Keeping it rather than dropping and re-adding it is what makes importing the same file twice
 *    change nothing (D15).
 * 2. Every kept color whose RGB is in the file is marked imported and pinned to that color's slot (D14, D24);
 *    every kept imported color whose RGB is not in the file loses its pin and becomes builtin (D24).
 * 3. Append, in file order, each imported color whose RGB no kept color has, imported with `importIndex = slot`.
 *
 * "Already in the palette" is decided after step 1 (D14), so an imported color is never dropped. A file without
 * colors changes nothing (D21), and a merge that changes nothing records no step (D15). Remembering the file as
 * the export template is the caller's business: do it when `found > 0`.
 */
export function mergeImportedColors(
  project: Project,
  history: UndoStack,
  colors: readonly ImportedColor[],
  label = 'Import colors',
): ImportMergeResult {
  // The reader already keeps the first of duplicate colors; repeat it so the merge never relies on that.
  const byRgb = new Map<string, { rgb: RGB; name: string; slot: number }>();
  for (const c of colors) {
    const rgb = normRgb(c.rgb);
    if (!byRgb.has(key(rgb))) byRgb.set(key(rgb), { rgb, name: c.name, slot: c.slot });
  }
  const found = byRgb.size;
  if (found === 0) return { found: 0, added: 0, removed: 0, repinned: 0, unpinned: 0, changed: false };

  const palette = project.palette.colors;
  const referenced = project.referencedIds();
  const keptRgb = new Set<string>([key(palette[0].rgb)]);
  for (const c of palette.slice(1)) if (referenced.has(c.id)) keptRgb.add(key(c.rgb));
  const toRemove: PaletteColor[] = [];
  const kept: PaletteColor[] = [palette[0]];
  for (const c of palette.slice(1)) {
    const k = key(c.rgb);
    if (referenced.has(c.id)) kept.push(c);
    else if (byRgb.has(k) && !keptRgb.has(k)) {
      kept.push(c);
      keptRgb.add(k);
    } else toRemove.push(c);
  }

  const pins: { id: number; slot: number | undefined }[] = [];
  for (const c of kept) {
    const imported = byRgb.get(key(c.rgb));
    const slot = imported?.slot;
    if (imported === undefined && c.source !== 'imported') continue;
    if (c.importIndex !== slot) pins.push({ id: c.id, slot });
  }
  const toAdd = [...byRgb.values()].filter((c) => !keptRgb.has(key(c.rgb)));

  // Every planned command changes something, so the macro records a step exactly when the plan is non-empty.
  const changed = toRemove.length + pins.length + toAdd.length > 0;
  if (changed) {
    history.beginMacro(label);
    try {
      for (const c of toRemove) history.push(new RemoveColor(project, c.id));
      for (const p of pins) history.push(new SetColorImport(project, p.id, p.slot));
      for (const c of toAdd) history.push(new AddColor(project, c.rgb, c.name, 'imported', c.slot));
    } finally {
      history.endMacro();
    }
  }
  return {
    found,
    added: toAdd.length,
    removed: toRemove.length,
    repinned: pins.filter((p) => p.slot !== undefined).length,
    unpinned: pins.filter((p) => p.slot === undefined).length,
    changed,
  };
}

function key(rgb: RGB): string {
  return rgb.join(',');
}
