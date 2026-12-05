/**
 * Reads the extruder / filament colors of a slicer 3MF (DESIGN.md §11.3). Pure: bytes in, colors out; the palette
 * merge lives in editing/importMerge.ts (PLAN.md D9).
 *
 * Sources, first that yields any color wins:
 * 1. PrusaSlicer full spectrum (`…full_spectrum.json`): physical + virtual extruders sorted by id.
 * 2. Slicer config (`Metadata/*config*`): `extruder_colour` / `filament_colour` lines, or a JSON
 *    `"filament_colour"` array (Bambu/Orca); the candidate with the most distinct colors wins, ties to the earlier.
 * 3. Core 3MF: `displaycolor` of every `<base>` in the 3D model.
 *
 * Differences from the Python reader, all deliberate:
 * - Slots are positions in the source's original list with holes kept (D23): an empty or unparseable value still
 *   takes its slot in every source, so `#FF0000;;#00FF00` gives slots 0 and 2, and "Filament n" is slot n − 1.
 * - Every failure is an error with a message for the user (D22): not a ZIP, a damaged archive, a corrupt
 *   full-spectrum or JSON config, a model that is not XML, an archive without any 3D model.
 * - A config candidate is ranked by its distinct *parsed* colors, so a list of unparseable values never hides
 *   the next source; config keys must start a line (optionally after `;`), so `default_filament_colour` is not
 *   taken for `filament_colour`.
 */
import { strFromU8 } from 'fflate';
import { type RGB, parseHexColor } from '../model';
import type { ImportedColor } from './importedColor';
import { ZipError, type ZipEntryInfo, listZip, readZip } from './zip';

/** The 3D model part of a 3MF package. */
export const MODEL_ENTRY = '3D/3dmodel.model';
/** PrusaSlicer's print/printer/filament config: its presence marks a PrusaSlicer project (D27). */
export const PRUSA_CONFIG_ENTRY = 'Metadata/Slic3r_PE.config';
/** PrusaSlicer's per-object / per-volume config, where volumes get their extruders. */
export const PRUSA_MODEL_CONFIG_ENTRY = 'Metadata/Slic3r_PE_model.config';

/** A 3MF whose colors could not be read. The message is meant for the user (D22); `detail` says what failed. */
export class ThreeMfReadError extends Error {
  constructor(
    message: string,
    readonly detail?: string,
  ) {
    super(message);
    this.name = 'ThreeMfReadError';
  }
}

/** Which of the three sources of §11.3 the colors came from. */
export type ColorSourceKind = 'full-spectrum' | 'config' | 'base-materials' | 'none';

/** What a 3MF says about its extruders. */
export interface ThreeMfSlots {
  /** De-duplicated colors in slot order, each with its slot (holes kept, D23). */
  readonly colors: ImportedColor[];
  /** Length of the source list the slots index, holes and duplicates included: the extruder count of a template. */
  readonly slotCount: number;
  readonly source: ColorSourceKind;
}

/**
 * The colors of a slicer 3MF in slot order, de-duplicated by RGB (the first occurrence keeps its slot). An empty
 * array means the file holds no colors (D21). Throws {@link ThreeMfReadError} for anything unreadable (D22).
 */
export function readThreeMfColors(bytes: Uint8Array, fileName?: string): ImportedColor[] {
  return readThreeMfSlots(bytes, fileName).colors;
}

/** {@link readThreeMfColors} plus the slot count and the source used. */
export function readThreeMfSlots(bytes: Uint8Array, fileName?: string): ThreeMfSlots {
  const label = fileName ?? 'The file';
  const entries = guard(label, () => listZip(bytes));
  const names = entries.map((e: ZipEntryInfo) => e.name);
  const fullName = names.find((n) => n.endsWith('full_spectrum.json'));
  const configNames = names.filter(isConfigEntry);
  const wanted = new Set<string>(configNames);
  if (fullName !== undefined) wanted.add(fullName);
  const data = guard(label, () => readZip(bytes, (n) => wanted.has(n)));

  if (fullName !== undefined) {
    const list = fullSpectrum(label, fullName, text(data.get(fullName)));
    const colors = dedup(list);
    if (colors.length > 0) return { colors, slotCount: list.length, source: 'full-spectrum' };
  }

  let best: (RGB | null)[] = [];
  let bestDistinct = 0;
  for (const name of configNames) {
    for (const candidate of configCandidates(label, name, text(data.get(name)))) {
      const distinct = new Set(candidate.filter((c) => c !== null).map(rgbKey)).size;
      if (distinct > bestDistinct) {
        best = candidate;
        bestDistinct = distinct;
      }
    }
  }
  if (bestDistinct > 0) return { colors: dedup(numbered(best)), slotCount: best.length, source: 'config' };

  const modelName = names.includes(MODEL_ENTRY) ? MODEL_ENTRY : names.find((n) => n.endsWith('3dmodel.model'));
  if (modelName === undefined) {
    throw new ThreeMfReadError(`${label} is not a 3MF file: it holds no 3D model (${MODEL_ENTRY}).`, `Entries: ${names.join(', ') || 'none'}.`);
  }
  const modelData = guard(label, () => readZip(bytes, (n) => n === modelName)).get(modelName);
  const bases = baseMaterialColors(label, modelName, text(modelData));
  const colors = dedup(numbered(bases));
  return { colors, slotCount: bases.length, source: colors.length > 0 ? 'base-materials' : 'none' };
}

/**
 * Whether a 3MF is in PrusaSlicer's layout, i.e. holds `Metadata/Slic3r_PE.config` (D27). Only such a file can be
 * the export template. False for anything that is not a readable ZIP.
 */
export function isPrusaLayout(bytes: Uint8Array): boolean {
  try {
    return listZip(bytes).some((e) => e.name === PRUSA_CONFIG_ENTRY);
  } catch {
    return false;
  }
}

// --- sources ---------------------------------------------------------------------------------------------------

interface Slot {
  readonly rgb: RGB | null;
  readonly name: string;
}

/** Source 1: physical then virtual extruders, stably sorted by id; an entry without a usable color is a hole. */
function fullSpectrum(label: string, entry: string, body: string): Slot[] {
  const data = parseJson(label, entry, body);
  if (!isRecord(data)) return [];
  const items: { id: number; idText: string; color: unknown; kind: string }[] = [];
  for (const [key, kind] of [
    ['physical_extruders', 'Extruder'],
    ['virtual_extruders', 'Virtual'],
  ] as const) {
    const list = data[key];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!isRecord(item)) continue;
      const id = typeof item.id === 'number' && Number.isFinite(item.id) ? item.id : 0;
      items.push({ id, idText: item.id === undefined ? '0' : String(item.id), color: item.color, kind });
    }
  }
  items.sort((a, b) => a.id - b.id); // stable, as Python's sorted()
  return items.map((it) => ({ rgb: parseColor(it.color), name: `${it.kind} ${it.idText}` }));
}

const LINE_KEYS = ['extruder_colour', 'filament_colour'] as const;

/** Source 2 candidates of one entry, in tie-break order: the JSON array, then `extruder_colour`, then `filament_colour`. */
function configCandidates(label: string, entry: string, body: string): (RGB | null)[][] {
  const out: (RGB | null)[][] = [];
  if (entry.toLowerCase().endsWith('.json') || body.includes('"filament_colour"')) {
    const trimmed = body.trimStart();
    // An ini file may merely mention the quoted key; only text that starts like JSON has to be JSON.
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      const data = parseJson(label, entry, body);
      const list = isRecord(data) ? data.filament_colour : undefined;
      if (Array.isArray(list)) out.push(list.map(parseColor));
    }
  }
  for (const key of LINE_KEYS) {
    const m = new RegExp(`^[ \\t]*(?:;[ \\t]*)?${key}[ \\t]*=[ \\t]*(.*)$`, 'm').exec(body);
    if (m !== null) out.push(m[1].split(';').map((v) => parseColor(v)));
  }
  return out;
}

/** Source 3: `displaycolor` of every `<base>` (any namespace prefix), in document order; a missing value is a hole. */
function baseMaterialColors(label: string, entry: string, body: string): (RGB | null)[] {
  let root: XmlElement;
  try {
    root = parseXml(body);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    throw new ThreeMfReadError(`${label} is damaged: its 3D model (${entry}) is not valid XML.`, why);
  }
  const out: (RGB | null)[] = [];
  const visit = (el: XmlElement): void => {
    if (localName(el.name) === 'base') out.push(parseColor(el.attrs.displaycolor));
    for (const child of el.children) visit(child);
  };
  visit(root);
  return out;
}

// --- helpers ---------------------------------------------------------------------------------------------------

/** Sources 2 and 3 name a color by its position, holes included: slot n − 1 is "Filament n" (D23). */
function numbered(list: readonly (RGB | null)[]): Slot[] {
  return list.map((rgb, i) => ({ rgb, name: `Filament ${i + 1}` }));
}

/** Holes dropped, then the first occurrence of each RGB kept with its slot. */
function dedup(slots: readonly Slot[]): ImportedColor[] {
  const out: ImportedColor[] = [];
  const seen = new Set<string>();
  slots.forEach((s, slot) => {
    if (s.rgb === null) return;
    const k = rgbKey(s.rgb);
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ rgb: s.rgb, name: s.name, slot });
  });
  return out;
}

/** `#RRGGBB` or `#RRGGBBAA` (alpha dropped), case-insensitive, optional `#`; anything else is a hole. */
function parseColor(value: unknown): RGB | null {
  return parseHexColor(value);
}

function rgbKey(rgb: RGB): string {
  return `${rgb[0]},${rgb[1]},${rgb[2]}`;
}

function isConfigEntry(name: string): boolean {
  const low = name.toLowerCase();
  return low.startsWith('metadata/') && low.includes('config');
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function parseJson(label: string, entry: string, body: string): unknown {
  try {
    return JSON.parse(body);
  } catch (error) {
    throw new ThreeMfReadError(`${label} is damaged: ${entry} inside it is not valid JSON.`, error instanceof Error ? error.message : String(error));
  }
}

/** UTF-8 with a BOM stripped; invalid bytes become U+FFFD rather than failing, as colors are ASCII anyway. */
function text(bytes: Uint8Array | undefined): string {
  if (bytes === undefined) return '';
  const s = strFromU8(bytes);
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

/** Runs a ZIP operation, turning its failure into a message about the file. */
function guard<T>(label: string, op: () => T): T {
  try {
    return op();
  } catch (error) {
    if (!(error instanceof ZipError)) throw error;
    switch (error.kind) {
      case 'empty':
        throw new ThreeMfReadError(`${label} is empty.`, error.message);
      case 'not-zip':
        throw new ThreeMfReadError(`${label} is not a 3MF file: it is not a ZIP archive.`, error.message);
      case 'too-large':
        throw new ThreeMfReadError(`${label} is too large or damaged: ${error.message}.`, error.message);
      case 'damaged':
        throw new ThreeMfReadError(`${label} is damaged and cannot be unpacked.`, error.message);
    }
  }
}

// --- a small, strict XML parser (core code has no DOMParser) ----------------------------------------------------

/** One element: qualified name, attributes (entities decoded), child elements, and its non-blank text. */
export interface XmlElement {
  readonly name: string;
  readonly attrs: Record<string, string>;
  readonly children: XmlElement[];
  text: string;
}

export class XmlSyntaxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XmlSyntaxError';
  }
}

/** The part of a qualified name after its prefix: `m:base` → `base`. */
export function localName(name: string): string {
  return name.slice(name.indexOf(':') + 1);
}

const NAME = /[A-Za-z_:À-￿][\w.:\-·À-￿]*/y;
const ATTR = /([A-Za-z_:À-￿][\w.:\-·À-￿]*)[ \t\r\n]*=[ \t\r\n]*(?:"([^"<]*)"|'([^'<]*)')/y;
const SPACE = /[ \t\r\n]*/y;
const ENTITY = /&(?:#x([0-9a-fA-F]+)|#([0-9]+)|([A-Za-z_][\w.\-]*));|&/g;
const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

/**
 * Parses a document into its root element, checking well-formedness: one root, matched tags, quoted and unique
 * attributes, terminated comments / CDATA / processing instructions, known entities (any entity is allowed once
 * a DOCTYPE could have declared it). Namespaces are not resolved; use {@link localName}.
 */
export function parseXml(source: string): XmlElement {
  const s = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  const n = s.length;
  const stack: XmlElement[] = [];
  let root: XmlElement | null = null;
  let doctype = false;
  let i = 0;
  const fail: (what: string, at?: number) => never = (what, at = i) => {
    let line = 1;
    for (let k = s.indexOf('\n'); k !== -1 && k < at; k = s.indexOf('\n', k + 1)) line++;
    throw new XmlSyntaxError(`${what} (line ${line})`);
  };
  const decode = (raw: string, at: number): string =>
    raw.indexOf('&') === -1
      ? raw
      : raw.replace(ENTITY, (whole, hex: string | undefined, dec: string | undefined, named: string | undefined) => {
          if (hex !== undefined || dec !== undefined) {
            const code = hex !== undefined ? parseInt(hex, 16) : parseInt(dec as string, 10);
            if (!(code > 0 && code <= 0x10ffff)) fail(`bad character reference ${whole}`, at);
            return String.fromCodePoint(code);
          }
          if (named === undefined) return fail('a bare & that starts no entity', at);
          if (named in NAMED) return NAMED[named];
          return doctype ? whole : fail(`unknown entity &${named};`, at);
        });
  const skipSpace = (from: number): number => {
    SPACE.lastIndex = from;
    SPACE.exec(s);
    return SPACE.lastIndex;
  };
  const scanTo = (marker: string, from: number, what: string): number => {
    const k = s.indexOf(marker, from);
    if (k === -1) fail(`unterminated ${what}`);
    return k + marker.length;
  };

  while (i < n) {
    const lt = s.indexOf('<', i);
    const end = lt === -1 ? n : lt;
    if (end > i) {
      const chunk = s.slice(i, end);
      if (/\S/.test(chunk)) {
        if (stack.length === 0) fail('text outside the root element');
        stack[stack.length - 1].text += decode(chunk, i);
      }
      i = end;
      if (lt === -1) break;
    }
    if (s.startsWith('<!--', i)) {
      i = scanTo('-->', i + 4, 'comment');
    } else if (s.startsWith('<![CDATA[', i)) {
      if (stack.length === 0) fail('CDATA outside the root element');
      const close = scanTo(']]>', i + 9, 'CDATA section');
      stack[stack.length - 1].text += s.slice(i + 9, close - 3);
      i = close;
    } else if (s.startsWith('<?', i)) {
      i = scanTo('?>', i + 2, 'processing instruction');
    } else if (s.startsWith('<!DOCTYPE', i)) {
      if (root !== null) fail('DOCTYPE after the root element');
      doctype = true;
      let depth = 0;
      let k = i + 9;
      for (; k < n; k++) {
        const c = s[k];
        if (c === '[') depth++;
        else if (c === ']') depth--;
        else if (c === '>' && depth <= 0) break;
      }
      if (k >= n) fail('unterminated DOCTYPE');
      i = k + 1;
    } else if (s[i + 1] === '/') {
      NAME.lastIndex = i + 2;
      const m = NAME.exec(s);
      if (m === null) fail('malformed end tag');
      const k = skipSpace(NAME.lastIndex);
      if (s[k] !== '>') fail(`malformed end tag </${m[0]}`);
      const open = stack.pop();
      if (open === undefined) fail(`end tag </${m[0]}> without a start tag`);
      else if (open.name !== m[0]) fail(`</${m[0]}> closes <${open.name}>`);
      i = k + 1;
    } else {
      NAME.lastIndex = i + 1;
      const m = NAME.exec(s);
      if (m === null) fail('a < that starts no tag');
      const el: XmlElement = { name: m[0], attrs: {}, children: [], text: '' };
      let k = NAME.lastIndex;
      let selfClosing = false;
      for (;;) {
        const afterSpace = skipSpace(k);
        if (s[afterSpace] === '>') {
          k = afterSpace + 1;
          break;
        }
        if (s.startsWith('/>', afterSpace)) {
          k = afterSpace + 2;
          selfClosing = true;
          break;
        }
        if (afterSpace === k) fail(`malformed attributes in <${el.name}>`, k);
        ATTR.lastIndex = afterSpace;
        const a = ATTR.exec(s);
        if (a === null) fail(`malformed attribute in <${el.name}>`, afterSpace);
        const [, key, dq, sq] = a;
        if (key in el.attrs) fail(`attribute ${key} repeated in <${el.name}>`, afterSpace);
        // Literal tabs and newlines normalize to spaces; character references to them survive (XML §3.3.3).
        el.attrs[key] = decode((dq ?? sq ?? '').replace(/[\t\n\r]/g, ' '), afterSpace);
        k = ATTR.lastIndex;
      }
      if (stack.length === 0) {
        if (root !== null) fail('a second root element');
        root = el;
      } else stack[stack.length - 1].children.push(el);
      if (!selfClosing) stack.push(el);
      i = k;
    }
  }
  if (stack.length > 0) fail(`<${stack[stack.length - 1].name}> is never closed`, n);
  if (root === null) return fail('no root element', n);
  return root;
}
