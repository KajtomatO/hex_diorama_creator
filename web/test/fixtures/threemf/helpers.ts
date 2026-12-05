import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { type Cell, Project, type RGB, makeParameters } from '../../../src/core/model';
import { type XmlElement, localName, parseXml } from '../../../src/core/io/threemfRead';

const HERE = new URL('.', import.meta.url);

/** Bytes of one of the PrusaSlicer projects in files-for-tests/ (repo root). */
export function testFile(name: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`../../../../files-for-tests/${name}`, HERE)));
}

/** A ZIP built with fflate's own writer, so reader tests do not depend on zip.ts. Strings are UTF-8 encoded. */
export function makeZip(files: Record<string, string | Uint8Array>): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const [name, content] of Object.entries(files)) entries[name] = typeof content === 'string' ? strToU8(content) : content;
  return zipSync(entries);
}

/** Every entry of a ZIP, inflated with fflate directly, in archive order. */
export function unzipAll(bytes: Uint8Array): Map<string, Uint8Array> {
  const order: string[] = [];
  const files = unzipSync(bytes, {
    filter: (f) => {
      order.push(f.name);
      return true;
    },
  });
  return new Map(order.map((n) => [n, files[n]]));
}

export function entryText(bytes: Uint8Array, name: string): string {
  const data = unzipAll(bytes).get(name);
  if (data === undefined) throw new Error(`no entry ${name}`);
  return strFromU8(data);
}

/** A project spec replayed identically by gen_threemf_fixture.py and by the tests. */
export interface CaseSpec {
  name: string;
  cols: number;
  rows: number;
  params?: Record<string, number>;
  add: { rgb: [number, number, number]; name: string; source?: 'imported'; importIndex?: number }[];
  ops: (['level' | 'face' | 'wall', [number, number][], number] | ['groove', number] | ['grooveEnabled', boolean] | ['grooveDepth', number])[];
}

export interface ExportCase {
  spec: CaseSpec;
  ids: number[];
  entries: string[];
  vertices: [string, string, string][];
  triangles: [number, number, number][];
  zeroArea: boolean[];
  materials: [number, number, number][];
  names: string[];
  importSlots: (number | null)[];
  modelConfig: string;
  peConfig: string | null;
  sizeMm: [number, number, number];
  modelHead: string;
}

export interface Fixture {
  reads: Record<string, { rgb: [number, number, number]; name: string; slot: number }[]>;
  exports: ExportCase[];
  template: ExportCase;
  formatG: [number, string][];
}

export const fixture = JSON.parse(readFileSync(new URL('threemf.json', HERE), 'utf8')) as Fixture;

/** Builds the project a spec describes; returns it with the ids of the added colors. */
export function buildCase(spec: CaseSpec): { project: Project; ids: number[] } {
  const project = Project.create({ name: spec.name, cols: spec.cols, rows: spec.rows, ...(spec.params ? { params: makeParameters(spec.params) } : {}) });
  const ids = spec.add.map((c) => project.addColor(c.rgb as RGB, c.name, c.source ?? 'builtin', c.importIndex).id);
  for (const op of spec.ops) {
    switch (op[0]) {
      case 'level':
        project.setLevel(op[1] as Cell[], op[2]);
        break;
      case 'face':
        project.setFaceRef(op[1] as Cell[], op[2]);
        break;
      case 'wall':
        project.setWallRef(op[1] as Cell[], op[2]);
        break;
      case 'groove':
        project.setGrooveRef(op[1]);
        break;
      case 'grooveEnabled':
        project.setGrooveColorEnabled(op[1]);
        break;
      case 'grooveDepth':
        project.setGrooveColorDepth(op[1]);
        break;
    }
  }
  return { project, ids };
}

/** All elements with the given local name, in document order. */
export function elements(root: XmlElement, name: string): XmlElement[] {
  const out: XmlElement[] = [];
  const visit = (el: XmlElement): void => {
    if (localName(el.name) === name) out.push(el);
    for (const c of el.children) visit(c);
  };
  visit(root);
  return out;
}

export interface ParsedModel {
  root: XmlElement;
  vertices: [string, string, string][];
  triangles: [number, number, number][];
}

export function parseModel(xml: string): ParsedModel {
  const root = parseXml(xml);
  return {
    root,
    vertices: elements(root, 'vertex').map((v) => [v.attrs.x, v.attrs.y, v.attrs.z]),
    triangles: elements(root, 'triangle').map((t) => [Number(t.attrs.v1), Number(t.attrs.v2), Number(t.attrs.v3)]),
  };
}

export interface ParsedVolume {
  first: number;
  last: number;
  name: string;
  type: string;
  extruder: number;
}

/** The object name and volumes of a `Slic3r_PE_model.config`. */
export function parseModelConfig(xml: string): { objectName: string; volumes: ParsedVolume[] } {
  const root = parseXml(xml);
  const object = elements(root, 'object')[0];
  const meta = (el: XmlElement, key: string): string => el.children.find((c) => c.name === 'metadata' && c.attrs.key === key)?.attrs.value ?? '';
  return {
    objectName: meta(object, 'name'),
    volumes: elements(root, 'volume').map((v) => ({
      first: Number(v.attrs.firstid),
      last: Number(v.attrs.lastid),
      name: meta(v, 'name'),
      type: meta(v, 'volume_type'),
      extruder: Number(meta(v, 'extruder')),
    })),
  };
}
