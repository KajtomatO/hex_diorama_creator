/**
 * Colored 3MF export in PrusaSlicer's multi-material layout (DESIGN.md §11.1, §11.2): one object whose triangles
 * are sorted by color into contiguous volumes, each volume assigned an extruder in
 * `Metadata/Slic3r_PE_model.config`. Pure: project in, bytes and a summary out.
 *
 * Decisions applied (PLAN.md):
 * - D18: the geometry is the display mesh's indexed layout in double precision, min Z dropped to 0, with the
 *   zero-area triangles removed (the color volumes stay open shells, as in the Python app).
 * - D25, D27: the template is used only when one is given, it is in PrusaSlicer layout and the palette holds an
 *   imported color; it is then copied entry for entry except the model, the model config and the thumbnails
 *   (whose relationships and content-type overrides are dropped with them).
 * - D26, D28: the summary reports the mode actually used and the color → extruder mapping, and warns when colors
 *   share an extruder; D7: it also warns when imported colors export without a template.
 * - §13.2: a non-imported color with exactly the RGB of an imported one goes to that color's extruder before the
 *   nearest-color rule is tried.
 */
import { strFromU8, strToU8 } from 'fflate';
import { DisplayMesh, DISPLAY_TRIANGLE_SLOT, DISPLAY_TRIS_PER_HEX, type DisplaySource, SLOT_FACE, SLOT_GROOVE, sizeOf, boundsOf } from '../geometry';
import { DEFAULT_REF, INHERIT_REF, type RGB, type ReadonlyPalette, rgbToHex, sameRgb } from '../model';
import { MODEL_ENTRY, PRUSA_CONFIG_ENTRY, PRUSA_MODEL_CONFIG_ENTRY, readThreeMfSlots } from './threemfRead';
import { ZipError, listZip, readZip, writeZip } from './zip';

/** What the colored export reads: the display inputs plus the palette references. A Project satisfies it. */
export interface ColoredExportSource extends DisplaySource {
  readonly name: string;
  readonly palette: ReadonlyPalette;
  readonly faceRef: ArrayLike<number>;
  readonly wallRef: ArrayLike<number>;
  readonly grooveRef: number;
  readonly grooveColorEnabled: boolean;
}

/** One exported color (§11.1 "materials list"). */
export interface ExportMaterial {
  readonly id: number;
  readonly rgb: RGB;
  readonly name: string;
  /** Present for imported colors: the slot of the 3MF they came from. */
  readonly importIndex?: number;
}

/** A contiguous triangle range of one material: a PrusaSlicer volume. `last` is inclusive, as in the config. */
export interface ExportVolume {
  readonly material: number;
  readonly first: number;
  readonly last: number;
}

/** The colored export geometry (§11.1): unwelded display solids resting on the plate, triangles grouped by color. */
export interface ColoredExport {
  /** x, y, z interleaved; 31 vertices per hex in display order, min Z = 0. */
  readonly positions: Float64Array;
  /** 3 vertex indices per triangle, stably sorted by material, zero-area triangles removed (D18). */
  readonly triangles: Uint32Array;
  /** Material index of each (sorted) triangle. */
  readonly triangleMaterial: Uint32Array;
  /** Imported colors by import index (used or not), then used non-imported colors in palette order. */
  readonly materials: readonly ExportMaterial[];
  /** One range per material that has triangles, in material order; together they tile all triangles. */
  readonly volumes: readonly ExportVolume[];
  /** Zero-area triangles left out. */
  readonly dropped: number;
}

/** Builds the colored export geometry and its materials (§11.1, D18). */
export function buildColoredExport(source: ColoredExportSource): ColoredExport {
  const mesh = new DisplayMesh(source);
  const positions = mesh.positions.slice();
  let minZ = Infinity;
  for (let i = 2; i < positions.length; i += 3) if (positions[i] < minZ) minZ = positions[i];
  if (positions.length > 0 && minZ !== 0) for (let i = 2; i < positions.length; i += 3) positions[i] -= minZ;

  const { palette } = source;
  const defaultId = palette.defaultColor().id;
  const n = source.cols * source.rows;
  const faceId = new Int32Array(n);
  const wallId = new Int32Array(n);
  const used = new Set<number>();
  for (let k = 0; k < n; k++) {
    const f = source.faceRef[k] === DEFAULT_REF ? defaultId : source.faceRef[k];
    const w = source.wallRef[k];
    faceId[k] = f;
    wallId[k] = w === INHERIT_REF ? f : w === DEFAULT_REF ? defaultId : w;
    used.add(faceId[k]).add(wallId[k]);
  }
  const grooveId = source.grooveRef === DEFAULT_REF ? defaultId : source.grooveRef;
  if (source.grooveColorEnabled) used.add(grooveId);

  const materials = exportMaterials(palette, used);
  const index = new Map(materials.map((m, i) => [m.id, i]));
  const materialOf = (id: number): number => {
    const i = index.get(id);
    if (i === undefined) throw new Error(`color id ${id} is referenced but not in the palette`);
    return i;
  };

  // Material per display triangle, -1 for a zero-area one; then a stable counting sort by material.
  const tris = mesh.triangles;
  const total = mesh.triangleCount;
  const triMat = new Int32Array(total);
  const counts = new Uint32Array(materials.length);
  let dropped = 0;
  for (let k = 0; k < n; k++) {
    const face = materialOf(faceId[k]);
    const groove = source.grooveColorEnabled ? materialOf(grooveId) : face;
    const wall = materialOf(wallId[k]);
    for (let s = 0; s < DISPLAY_TRIS_PER_HEX; s++) {
      const t = k * DISPLAY_TRIS_PER_HEX + s;
      if (zeroArea(positions, tris, t)) {
        triMat[t] = -1;
        dropped++;
        continue;
      }
      const slot = DISPLAY_TRIANGLE_SLOT[s];
      const m = slot === SLOT_FACE ? face : slot === SLOT_GROOVE ? groove : wall;
      triMat[t] = m;
      counts[m]++;
    }
  }
  const kept = total - dropped;
  const start = new Uint32Array(materials.length);
  const volumes: ExportVolume[] = [];
  for (let m = 0, offset = 0; m < materials.length; m++) {
    start[m] = offset;
    if (counts[m] > 0) volumes.push({ material: m, first: offset, last: offset + counts[m] - 1 });
    offset += counts[m];
  }
  const triangles = new Uint32Array(3 * kept);
  const triangleMaterial = new Uint32Array(kept);
  for (let t = 0; t < total; t++) {
    const m = triMat[t];
    if (m < 0) continue;
    const o = start[m]++;
    triangleMaterial[o] = m;
    triangles[3 * o] = tris[3 * t];
    triangles[3 * o + 1] = tris[3 * t + 1];
    triangles[3 * o + 2] = tris[3 * t + 2];
  }
  return { positions, triangles, triangleMaterial, materials, volumes, dropped };
}

/** §11.1: every imported color by import index (stable on ties), then every used non-imported color in palette order. */
function exportMaterials(palette: ReadonlyPalette, used: ReadonlySet<number>): ExportMaterial[] {
  const imported = palette.colors.filter((c) => c.source === 'imported');
  imported.sort((a, b) => (a.importIndex ?? 2 ** 30) - (b.importIndex ?? 2 ** 30));
  const others = palette.colors.filter((c) => c.source !== 'imported' && used.has(c.id));
  return [...imported, ...others].map((c) =>
    c.source === 'imported' && c.importIndex !== undefined ? { id: c.id, rgb: c.rgb, name: c.name, importIndex: c.importIndex } : { id: c.id, rgb: c.rgb, name: c.name },
  );
}

/** Exact zero-area test: the cross product of two edges is the zero vector. */
function zeroArea(p: Float64Array, tris: Uint32Array, t: number): boolean {
  const a = 3 * tris[3 * t];
  const b = 3 * tris[3 * t + 1];
  const c = 3 * tris[3 * t + 2];
  const ux = p[b] - p[a];
  const uy = p[b + 1] - p[a + 1];
  const uz = p[b + 2] - p[a + 2];
  const vx = p[c] - p[a];
  const vy = p[c + 1] - p[a + 1];
  const vz = p[c + 2] - p[a + 2];
  return uy * vz - uz * vy === 0 && uz * vx - ux * vz === 0 && ux * vy - uy * vx === 0;
}

// --- extruders -------------------------------------------------------------------------------------------------

/**
 * Extruder per material (§11.2). Standalone: 1…N in material order, matching the written `extruder_colour` list.
 * Template: an imported color goes to `importIndex + 1`; any other color to the extruder of an imported color with
 * exactly its RGB, else of the nearest imported color by squared RGB distance (first on ties), else extruder 1.
 */
export function assignExtruders(materials: readonly ExportMaterial[], template: boolean): number[] {
  if (!template) return materials.map((_, i) => i + 1);
  const imported = materials.filter((m) => m.importIndex !== undefined);
  return materials.map((m) => {
    if (m.importIndex !== undefined) return m.importIndex + 1;
    const exact = imported.find((i) => sameRgb(i.rgb, m.rgb));
    if (exact !== undefined) return (exact.importIndex as number) + 1;
    let best: ExportMaterial | undefined;
    let bestDist = Infinity;
    for (const i of imported) {
      const d = rgbDistance(m.rgb, i.rgb);
      if (d < bestDist) {
        best = i;
        bestDist = d;
      }
    }
    return best === undefined ? 1 : (best.importIndex as number) + 1;
  });
}

function rgbDistance(a: RGB, b: RGB): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

// --- the package -----------------------------------------------------------------------------------------------

/** A 3MF held in memory for the session, whose printer profile an export may reuse (D7). */
export interface ThreeMfTemplate {
  readonly bytes: Uint8Array;
  readonly fileName: string;
}

export interface WriteThreeMfOptions {
  readonly template?: ThreeMfTemplate | null;
  /** Timestamp of the archive entries (default now); fix it for byte-identical output. */
  readonly mtime?: Date;
}

/** One exported color and the extruder it prints with. */
export interface ExtruderMapping {
  readonly name: string;
  readonly rgb: RGB;
  readonly extruder: number;
}

/** What the export did, for the status message (D26, D28). */
export interface ThreeMfSummary {
  /** The mode actually used. */
  readonly mode: 'standalone' | 'template';
  /** The template's file name, in template mode. */
  readonly templateName?: string;
  /** Triangles written (zero-area ones excluded). */
  readonly triangles: number;
  readonly sizeMm: [number, number, number];
  /** Colors in the materials list (imported ones included even when unused): extruders in standalone mode. */
  readonly colors: number;
  /** Every color that has triangles, in material order, with its extruder. */
  readonly mapping: ExtruderMapping[];
  readonly warnings: string[];
}

export interface ThreeMfResult {
  readonly bytes: Uint8Array;
  readonly summary: ThreeMfSummary;
}

const CONTENT_TYPES_ENTRY = '[Content_Types].xml';

const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>' +
  '</Types>';

const RELS =
  '<?xml version="1.0" encoding="UTF-8"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rel0" Target="/3D/3dmodel.model" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>' +
  '</Relationships>';

/** Entry names of the template that are not copied: the two replaced parts, and every thumbnail (D27). */
export function isReplacedTemplateEntry(name: string): boolean {
  return name === MODEL_ENTRY || name === PRUSA_MODEL_CONFIG_ENTRY || (name.startsWith('Metadata/thumbnail') && name.endsWith('.png'));
}

/**
 * A copied template entry, without what refers to the `dropped` parts (D27): in a `.rels` part the Relationship
 * elements whose internal target is one of them, in `[Content_Types].xml` the Override elements naming one. Any
 * other entry, and one with nothing to remove, comes back as the same bytes.
 */
export function withoutReferencesTo(name: string, bytes: Uint8Array, dropped: ReadonlySet<string>): Uint8Array {
  if (dropped.size === 0) return bytes;
  let element: RegExp;
  let names: (attributes: string) => string | null;
  if (name === CONTENT_TYPES_ENTRY) {
    element = elementPattern('Override');
    names = (attributes) => {
      const part = attributeOf(attributes, 'PartName');
      return part === null ? null : resolvePartName(part, '');
    };
  } else if (name.endsWith('.rels')) {
    // `dir/_rels/file.rels` describes `dir/file`; relative targets start from `dir/`.
    const base = name.replace(/(^|\/)_rels\/[^/]*$/, '$1');
    element = elementPattern('Relationship');
    names = (attributes) => {
      const target = attributeOf(attributes, 'Target');
      if (target === null || attributeOf(attributes, 'TargetMode')?.toLowerCase() === 'external') return null;
      return resolvePartName(target, base);
    };
  } else return bytes;
  const text = strFromU8(bytes);
  let removed = false;
  const kept = text.replace(element, (match: string, attributes: string) => {
    const part = names(attributes);
    if (part === null || !dropped.has(part)) return match;
    removed = true;
    return '';
  });
  return removed ? strToU8(kept) : bytes;
}

/** An element with its leading white space (so its line goes too), self-closing or with a body; group 1: attributes. */
function elementPattern(tag: string): RegExp {
  return new RegExp(`[ \\t]*(?:\\r?\\n[ \\t]*)?<${tag}\\b((?:[^>"'/]|/(?!>)|"[^"]*"|'[^']*')*)(?:/>|>[\\s\\S]*?</${tag}\\s*>)`, 'g');
}

function attributeOf(attributes: string, attribute: string): string | null {
  const m = new RegExp(`(?:^|\\s)${attribute}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  if (m === null) return null;
  return (m[1] ?? m[2]).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/** A part name or target as a ZIP entry name: absolute from the root, else relative to `base`; `.` and `..` resolved. */
function resolvePartName(target: string, base: string): string {
  let path = target.split('#')[0];
  try {
    path = decodeURIComponent(path);
  } catch {
    // Not percent-encoded after all: compare it as written.
  }
  const segments: string[] = [];
  for (const segment of (path.startsWith('/') ? path : base + path).split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') segments.pop();
    else segments.push(segment);
  }
  return segments.join('/');
}

/** Writes the colored 3MF of `source` (§11.2), reusing `options.template` when D25/D27 allow. */
export function writeThreeMf(source: ColoredExportSource, options: WriteThreeMfOptions = {}): ThreeMfResult {
  const data = buildColoredExport(source);
  const warnings: string[] = [];
  const hasImported = data.materials.some((m) => m.importIndex !== undefined);
  const template = options.template ?? null;

  // Decide the mode (D25, D27), reading the template's entries and extruder count when it qualifies.
  let templateEntries: Map<string, Uint8Array> | null = null;
  let templateSlots = 0;
  if (template !== null && hasImported) {
    let listed: string[] | null = null;
    let listError = '';
    try {
      listed = listZip(template.bytes).map((e) => e.name);
    } catch (error) {
      listError = error instanceof ZipError ? error.message : String(error);
    }
    if (listed === null) {
      warnings.push(`${template.fileName} could not be read as a template (${listError}). Exported standalone: imported colors are numbered 1…N in order.`);
    } else if (!listed.includes(PRUSA_CONFIG_ENTRY)) {
      warnings.push(
        `${template.fileName} is not a PrusaSlicer project (it has no ${PRUSA_CONFIG_ENTRY}), so it cannot serve as the printer template. ` +
          'Exported standalone: imported colors are numbered 1…N in order, not on their original extruders.',
      );
    } else {
      try {
        templateEntries = readZip(template.bytes);
      } catch (error) {
        const why = error instanceof ZipError ? error.message : String(error);
        warnings.push(`${template.fileName} could not be read as a template (${why}). Exported standalone: imported colors are numbered 1…N in order.`);
      }
      if (templateEntries !== null) {
        try {
          templateSlots = readThreeMfSlots(template.bytes, template.fileName).slotCount;
        } catch {
          templateSlots = 0; // the count only feeds a warning
        }
      }
    }
  } else if (hasImported) {
    warnings.push(
      'The palette holds colors imported from a 3MF, but no template is loaded in this session, so they export on extruders 1…N in order ' +
        'rather than on their original slots. Import colors from that 3MF again to reuse its printer profile.',
    );
  }
  const useTemplate = templateEntries !== null;
  const extruders = assignExtruders(data.materials, useTemplate);

  const mapping: ExtruderMapping[] = data.volumes.map((v) => ({ name: data.materials[v.material].name, rgb: data.materials[v.material].rgb, extruder: extruders[v.material] }));
  if (useTemplate) {
    const byExtruder = new Map<number, string[]>();
    for (const m of mapping) byExtruder.set(m.extruder, [...(byExtruder.get(m.extruder) ?? []), m.name]);
    for (const [extruder, names] of [...byExtruder].sort((a, b) => a[0] - b[0])) {
      if (names.length > 1) warnings.push(`Extruder ${extruder} prints several colors: ${names.join(', ')}.`);
      if (templateSlots > 0 && extruder > templateSlots) {
        warnings.push(`${names.join(', ')} ${names.length > 1 ? 'are' : 'is'} assigned extruder ${extruder}, but ${(template as ThreeMfTemplate).fileName} defines only ${templateSlots}.`);
      }
    }
  }

  const modelXml = strToU8(modelXmlOf(data.positions, data.triangles));
  const volumes = data.volumes.map((v) => ({ extruder: extruders[v.material], first: v.first, last: v.last, name: data.materials[v.material].name }));
  const modelConfig = strToU8(objectConfigXml(source.name, volumes));

  let entries: [string, Uint8Array][];
  if (templateEntries !== null) {
    entries = [];
    let wroteModel = false;
    let wroteConfig = false;
    // The thumbnails go; what points at them must go too, or the package names parts it does not hold.
    const dropped = new Set([...templateEntries.keys()].filter((n) => isReplacedTemplateEntry(n) && n !== MODEL_ENTRY && n !== PRUSA_MODEL_CONFIG_ENTRY));
    for (const [name, bytes] of templateEntries) {
      if (name === MODEL_ENTRY && !wroteModel) {
        entries.push([name, modelXml]);
        wroteModel = true;
      } else if (name === PRUSA_MODEL_CONFIG_ENTRY && !wroteConfig) {
        entries.push([name, modelConfig]);
        wroteConfig = true;
      } else if (!isReplacedTemplateEntry(name)) entries.push([name, withoutReferencesTo(name, bytes, dropped)]);
    }
    if (!wroteModel) entries.push([MODEL_ENTRY, modelXml]);
    if (!wroteConfig) entries.push([PRUSA_MODEL_CONFIG_ENTRY, modelConfig]);
  } else {
    entries = [
      [CONTENT_TYPES_ENTRY, strToU8(CONTENT_TYPES)],
      ['_rels/.rels', strToU8(RELS)],
      [MODEL_ENTRY, modelXml],
      [PRUSA_MODEL_CONFIG_ENTRY, modelConfig],
      [PRUSA_CONFIG_ENTRY, strToU8(printConfig(data.materials))],
    ];
  }
  const bytes = writeZip(entries, options.mtime ? { mtime: options.mtime } : {});
  const size = sizeOf(boundsOf(data.positions));
  const summary: ThreeMfSummary = {
    mode: useTemplate ? 'template' : 'standalone',
    ...(useTemplate ? { templateName: (template as ThreeMfTemplate).fileName } : {}),
    triangles: data.triangles.length / 3,
    sizeMm: [size[0], size[1], size[2]],
    colors: data.materials.length,
    mapping,
    warnings,
  };
  return { bytes, summary };
}

// --- XML -------------------------------------------------------------------------------------------------------

/** `3D/3dmodel.model`, byte for byte the Python layout: core namespace, slic3rpe namespace and Version3mf 1. */
export function modelXmlOf(positions: Float64Array, triangles: Uint32Array): string {
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>' +
      '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:slic3rpe="http://schemas.slic3r.org/3mf/2017/06">' +
      '<metadata name="slic3rpe:Version3mf">1</metadata>' +
      '<resources><object id="1" type="model"><mesh><vertices>',
  ];
  for (let i = 0; i < positions.length; i += 3) {
    parts.push(`<vertex x="${formatG(positions[i])}" y="${formatG(positions[i + 1])}" z="${formatG(positions[i + 2])}"/>`);
  }
  parts.push('</vertices><triangles>');
  for (let i = 0; i < triangles.length; i += 3) parts.push(`<triangle v1="${triangles[i]}" v2="${triangles[i + 1]}" v3="${triangles[i + 2]}"/>`);
  parts.push('</triangles></mesh></object></resources><build><item objectid="1"/></build></model>');
  return parts.join('');
}

/** `Metadata/Slic3r_PE_model.config`: the object name, then per volume its triangle range, name, type and extruder. */
export function objectConfigXml(name: string, volumes: readonly { extruder: number; first: number; last: number; name: string }[]): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<config>',
    ' <object id="1" instances_count="1">',
    `  <metadata type="object" key="name" value=${quoteAttr(name)}/>`,
  ];
  for (const v of volumes) {
    lines.push(
      `  <volume firstid="${v.first}" lastid="${v.last}">`,
      `   <metadata type="volume" key="name" value=${quoteAttr(v.name)}/>`,
      '   <metadata type="volume" key="volume_type" value="ModelPart"/>',
      `   <metadata type="volume" key="extruder" value="${v.extruder}"/>`,
      '  </volume>',
    );
  }
  lines.push(' </object>', '</config>');
  return lines.join('\n');
}

/** Standalone `Metadata/Slic3r_PE.config`: the extruder and filament colors in material order. */
export function printConfig(materials: readonly { rgb: RGB }[]): string {
  const colors = materials.map((m) => rgbToHex(m.rgb)).join(';');
  return `; extruder_colour = ${colors}\n; filament_colour = ${colors}\n`;
}

/**
 * Python's `xml.sax.saxutils.quoteattr`: escapes `&`, `<`, `>` and line breaks / tabs, and picks the quote
 * character the value does not contain. Characters XML 1.0 cannot carry at all are removed.
 */
export function quoteAttr(value: string): string {
  let v = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '');
  v = v.replace(/&/g, '&amp;').replace(/>/g, '&gt;').replace(/</g, '&lt;');
  v = v.replace(/\n/g, '&#10;').replace(/\r/g, '&#13;').replace(/\t/g, '&#9;');
  if (v.includes('"')) {
    if (v.includes("'")) return `"${v.replace(/"/g, '&quot;')}"`;
    return `'${v}'`;
  }
  return `"${v}"`;
}

// --- %g -------------------------------------------------------------------------------------------------------

/**
 * C / Python `'%.{precision}g' % value`: `precision` significant digits, fixed notation for exponents −4 ≤ X <
 * precision and `d.ddde±XX` otherwise, trailing zeros removed. Ties round half to even on the exact binary value,
 * as Python does (JavaScript's toExponential rounds them up).
 */
export function formatG(value: number, precision = 6): string {
  if (Number.isNaN(value)) return 'nan';
  if (!Number.isFinite(value)) return value > 0 ? 'inf' : '-inf';
  const sign = value < 0 || Object.is(value, -0) ? '-' : '';
  const a = Math.abs(value);
  if (a === 0) return `${sign}0`;
  const p = Math.max(1, Math.floor(precision));
  const [mantissa, expText] = a.toExponential(p - 1).split('e');
  let digits = mantissa.replace('.', '');
  const x = Number(expText);
  // A tie shows as a trailing 5 one digit further; only then is the exact (BigInt) check worth doing.
  if (a.toExponential(p).split('e')[0].endsWith('5') && isTie(a, p - 1 - x)) {
    const truncated = BigInt(digits) - 1n;
    if (truncated % 2n === 0n) digits = truncated.toString();
  }
  if (x >= -4 && x < p) {
    const intPart = x >= 0 ? digits.slice(0, x + 1) : '0';
    const frac = (x >= 0 ? digits.slice(x + 1) : '0'.repeat(-x - 1) + digits).replace(/0+$/, '');
    return sign + intPart + (frac ? `.${frac}` : '');
  }
  const frac = digits.slice(1).replace(/0+$/, '');
  return `${sign}${digits[0]}${frac ? `.${frac}` : ''}e${x < 0 ? '-' : '+'}${String(Math.abs(x)).padStart(2, '0')}`;
}

/** Whether `a · 10^decimals` lies exactly halfway between two integers, i.e. `2a · 10^decimals` is an odd integer. */
function isTie(a: number, decimals: number): boolean {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, a);
  const bits = view.getBigUint64(0);
  const biased = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & ((1n << 52n) - 1n);
  const mantissa = biased === 0 ? fraction : fraction | (1n << 52n);
  const twoExp = (biased === 0 ? 1 : biased) - 1075 + 1; // a = mantissa · 2^(twoExp − 1); doubled
  let num = mantissa * 10n ** BigInt(Math.max(decimals, 0)) * 2n ** BigInt(Math.max(twoExp, 0));
  const den = 10n ** BigInt(Math.max(-decimals, 0)) * 2n ** BigInt(Math.max(-twoExp, 0));
  if (num % den !== 0n) return false;
  num /= den;
  return num % 2n === 1n;
}
