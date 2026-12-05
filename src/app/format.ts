import type { PaletteColor } from '../core/model';
import { rgbToHex } from '../core/model';
import type { ImportMergeResult } from '../core/editing';
import type { ThreeMfSummary } from '../core/io/threemfWrite';
import { formatG } from '../core/io/threemfWrite';
import type { ExportStlFailure, ExportStlSuccess } from '../workers/protocol';
import { APP_NAME } from './version';

/**
 * Every user-facing string the app layer builds (DESIGN.md §8.5–§8.8), as pure functions so the tests can pin
 * them and the UI never words a status line itself.
 */

/** A message for the UI's message area or dialog: a title and one paragraph per line. */
export interface MessageText {
  readonly kind: 'info' | 'warning' | 'error';
  readonly title: string;
  readonly lines: readonly string[];
}

/** The hex under the pointer, as the status bar shows it. */
export interface HoverInfo {
  readonly hexId: number;
  readonly col: number;
  readonly row: number;
  readonly level: number;
}

/** `Hover: (col, row) · level N`, or `Hover: —` (§8.7). */
export function hoverText(hover: HoverInfo | null): string {
  return hover === null ? 'Hover: —' : `Hover: (${hover.col}, ${hover.row}) · level ${hover.level}`;
}

/** `Max height: X.X mm` (§8.7), from max level · hex height + plate thickness. */
export function maxHeightText(mm: number): string {
  return `Max height: ${mm.toFixed(1)} mm`;
}

export function hexCountText(n: number): string {
  return `${n} hexes`;
}

/** `Modified *` or `Saved` (§8.7). */
export function dirtyText(dirty: boolean): string {
  return dirty ? 'Modified *' : 'Saved';
}

/** §8.6: the grid size, read-only after creation. */
export function gridText(cols: number, rows: number): string {
  return `${cols} × ${rows} (fixed)`;
}

/** `{project name}{ *}{ — file name} — Hex Diorama Creator` (§8.7). */
export function windowTitle(projectName: string, dirty: boolean, fileName: string | null): string {
  return `${projectName}${dirty ? ' *' : ''}${fileName ? ` — ${fileName}` : ''} — ${APP_NAME}`;
}

/** Full-scale BattleTech hex, flat to flat, in mm: 8 mm is 25 % of it. */
export const BATTLETECH_HEX_MM = 32;

/** `{W} mm = {P}% BattleTech scale` under the hex width field (§8.6); W as Python's `%g`, P a whole number. */
export function scaleNote(widthMm: number): string {
  return `${formatG(widthMm)} mm = ${roundHalfEven((widthMm / BATTLETECH_HEX_MM) * 100)}% BattleTech scale`;
}

/** A palette row's text (§8.5): ★ before the default at position 0, [3MF] after an imported color. */
export function paletteLabel(color: PaletteColor, position: number): string {
  let label = color.name || rgbToHex(color.rgb);
  if (position === 0) label = `★ ${label}`;
  if (color.source === 'imported') label = `${label}  [3MF]`;
  return label;
}

/** `W × D × H mm` with one decimal, as the export summaries give a size. */
export function sizeText(size: readonly [number, number, number]): string {
  return `${size[0].toFixed(1)} × ${size[1].toFixed(1)} × ${size[2].toFixed(1)} mm`;
}

/** §8.8: the STL summary: file name, triangles, size and volume. */
export function stlSummary(fileName: string, result: ExportStlSuccess): MessageText {
  return {
    kind: 'info',
    title: 'Export complete',
    lines: [`Wrote ${fileName}`, `${result.triangles} triangles · ${sizeText(result.sizeMm)} · ${roundHalfEven(result.volumeMm3)} mm³`],
  };
}

/** PLAN.md D37: the union or its check failed, so no STL was written; the diagnostics say why. */
export function stlFailure(result: ExportStlFailure): MessageText {
  const lines = [result.error, 'No STL was written.'];
  if (result.diagnostics) lines.push(`Mesh check: ${result.diagnostics}`);
  return { kind: 'error', title: 'Export failed', lines };
}

/**
 * §8.8 and PLAN.md D26/D28: the 3MF summary: file name, triangles, colors, size, the mode the writer actually
 * used, each color's extruder, and the writer's warnings. Warnings make it a warning message.
 */
export function threeMfSummaryText(fileName: string, summary: ThreeMfSummary, hexCount: number): MessageText {
  const lines = [`Wrote ${fileName}`, `${summary.triangles} triangles · ${summary.colors} colors · ${sizeText(summary.sizeMm)}`];
  if (summary.mode === 'template') {
    lines.push(`Reused ${summary.templateName ?? 'the imported 3MF'} as the printer/extruder template.`);
  } else {
    lines.push('Standalone file: each color prints on its own extruder.');
    if (hexCount > 1) lines.push('Note: the colored mesh is made of separate per-hex solids; your slicer will union/repair them on import.');
  }
  if (summary.mapping.length > 0) {
    lines.push('Extruders:');
    for (const m of summary.mapping) lines.push(`${m.name} (${rgbToHex(m.rgb)}) → extruder ${m.extruder}`);
  }
  lines.push(...summary.warnings);
  return { kind: summary.warnings.length > 0 ? 'warning' : 'info', title: 'Export complete', lines };
}

/** §11.3 step 4: what an import did to the palette. `prusa` says whether the file can serve as the export template (D27). */
export function importSummary(fileName: string, result: ImportMergeResult, prusa: boolean): MessageText {
  const lines: string[] = [];
  if (result.changed) {
    lines.push(`Imported ${result.found} color(s) from ${fileName} (${result.added} new, ${result.removed} unused removed).`);
    if (result.repinned > 0) lines.push(`${result.repinned} palette color(s) now follow the file's extruder slots.`);
    if (result.unpinned > 0) lines.push(`${result.unpinned} color(s) imported earlier are not in this file and became ordinary colors.`);
  } else {
    lines.push(`The palette already holds the ${result.found} color(s) of ${fileName}; nothing changed.`);
  }
  if (prusa) lines.push(`A colored 3MF export will reuse ${fileName} as its printer/extruder template this session.`);
  else lines.push(`${fileName} is not a PrusaSlicer project, so a colored 3MF export cannot reuse its printer profile.`);
  return { kind: 'info', title: 'Colors imported', lines };
}

/** PLAN.md D21: an import that found nothing changes nothing and says so. */
export function noColorsFound(fileName: string): MessageText {
  return { kind: 'info', title: 'Import colors', lines: [`No colors found in ${fileName}.`] };
}

/** §8.8: after a load that needed repairs, the warnings are listed. */
export function loadWarnings(fileName: string, warnings: readonly string[]): MessageText {
  return { kind: 'warning', title: 'Project loaded with repairs', lines: [`${fileName} was repaired while loading:`, ...warnings] };
}

/** Python's `round()` and `'%.0f'`: halves go to the even neighbour. */
export function roundHalfEven(x: number): number {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}
