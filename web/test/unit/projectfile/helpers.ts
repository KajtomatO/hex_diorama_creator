// Shared by the projectfile tests: a project's state in the shape py_load_state.py dumps the Python one, so the
// two can be compared with one toEqual.
import { readFileSync } from 'node:fs';
import type { Project } from '../../../src/core/model';

export interface DumpedState {
  name: string;
  cols: number;
  rows: number;
  parameters: Record<string, number>;
  palette: { id: number; rgb: number[]; name: string; source: string; import_index?: number }[];
  next_id: number;
  levels: number[];
  face_ref: number[];
  wall_ref: number[];
  groove_ref: number;
  groove_color_enabled: boolean;
  groove_color_depth_mm: number;
  face_rgb: number[][];
  wall_rgb: number[][];
  groove_rgb: number[][];
  warnings?: string[];
}

export const FIXTURES = new URL('../../fixtures/projectfile/', import.meta.url);

export function fixtureText(name: string): string {
  return readFileSync(new URL(name, FIXTURES), 'utf8');
}

export function dumpState(p: Project): DumpedState {
  const ids = Array.from({ length: p.hexCount }, (_, i) => i);
  return {
    name: p.name,
    cols: p.cols,
    rows: p.rows,
    parameters: { ...p.params },
    palette: p.palette.colors.map((c) => ({
      id: c.id,
      rgb: [...c.rgb],
      name: c.name,
      source: c.source,
      ...(c.importIndex !== undefined ? { import_index: c.importIndex } : {}),
    })),
    next_id: p.palette.nextId,
    levels: [...p.levels],
    face_ref: [...p.faceRef],
    wall_ref: [...p.wallRef],
    groove_ref: p.grooveRef,
    groove_color_enabled: p.grooveColorEnabled,
    groove_color_depth_mm: p.grooveColorDepthMm,
    face_rgb: ids.map((i) => [...p.faceRgb(i)]),
    wall_rgb: ids.map((i) => [...p.wallRgb(i)]),
    groove_rgb: ids.map((i) => [...p.grooveRgb(i)]),
  };
}

/** The state without the warnings (they differ in wording between the apps for some repairs). */
export function withoutWarnings(s: DumpedState): DumpedState {
  const { warnings: _ignored, ...rest } = s;
  return rest;
}
