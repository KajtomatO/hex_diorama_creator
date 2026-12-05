// Cross-check against the Python model: replays test/fixtures/model/mutations.json (made by
// gen_model_fixture.py next to it: 160 seeded random mutations on a 4x3 grid, each with the one event the Python
// project emitted and the state after it) and compares every event and state.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type ChangeEvent, type ColorSource, Project } from '../../../src/core/model';

interface Snapshot {
  levels: number[];
  face_ref: number[];
  wall_ref: number[];
  groove_ref: number;
  groove_color_enabled: boolean;
  groove_color_depth_mm: number;
  parameters: Record<string, number>;
  palette: { id: number; rgb: number[]; name: string; source: ColorSource; import_index?: number }[];
  next_id: number;
  face_rgb?: number[][];
  wall_rgb?: number[][];
  groove_rgb?: number[][];
}
type Op = Record<string, unknown> & { op: string };
interface Fixture {
  cols: number;
  rows: number;
  initial: Snapshot;
  steps: { op: Op; event: { kind: string; cells: number[][]; name?: string }; state: Snapshot }[];
}

const fixture = JSON.parse(readFileSync(new URL('../../fixtures/model/mutations.json', import.meta.url), 'utf8')) as Fixture;

function snapshot(p: Project, withRgb: boolean): Snapshot {
  const ids = Array.from({ length: p.hexCount }, (_, i) => i);
  return {
    levels: [...p.levels],
    face_ref: [...p.faceRef],
    wall_ref: [...p.wallRef],
    groove_ref: p.grooveRef,
    groove_color_enabled: p.grooveColorEnabled,
    groove_color_depth_mm: p.grooveColorDepthMm,
    parameters: { ...p.params },
    palette: p.palette.colors.map((c) => ({
      id: c.id,
      rgb: [...c.rgb],
      name: c.name,
      source: c.source,
      ...(c.importIndex !== undefined ? { import_index: c.importIndex } : {}),
    })),
    next_id: p.palette.nextId,
    ...(withRgb
      ? {
          face_rgb: ids.map((i) => [...p.faceRgb(i)]),
          wall_rgb: ids.map((i) => [...p.wallRgb(i)]),
          groove_rgb: ids.map((i) => [...p.grooveRgb(i)]),
        }
      : {}),
  };
}

function apply(p: Project, op: Op): void {
  const cells = op.cells as [number, number][];
  switch (op.op) {
    case 'setLevel': return p.setLevel(cells, op.value as number);
    case 'adjustLevel': return p.adjustLevel(cells, op.delta as number);
    case 'addColor': return void p.addColor(op.rgb as number[], op.name as string, op.source as ColorSource, op.importIndex as number | undefined);
    case 'setFaceRef': return p.setFaceRef(cells, op.ref as number);
    case 'setWallRef': return p.setWallRef(cells, op.ref as number);
    case 'setGrooveRef': return p.setGrooveRef(op.ref as number);
    case 'removeColor': return void p.removeColor(op.id as number);
    case 'moveColor': return p.moveColor(op.id as number, op.position as number);
    case 'setColorRgb': return p.setColorRgb(op.id as number, op.rgb as number[]);
    case 'renameColor': return p.renameColor(op.id as number, op.name as string);
    case 'setGrooveColorEnabled': return p.setGrooveColorEnabled(op.value as boolean);
    case 'setGrooveColorDepth': return p.setGrooveColorDepth(op.value as number);
    case 'setParameter': return p.setParameter(op.name as string, op.value as number);
    default: throw new Error(`unknown op ${op.op}`);
  }
}

describe('golden: Python model mutation sequence', () => {
  it('a new project matches the Python defaults', () => {
    const p = Project.create({ cols: fixture.cols, rows: fixture.rows });
    expect(snapshot(p, true)).toEqual(fixture.initial);
  });

  it('every step emits the same event and leaves the same state', () => {
    const p = Project.create({ cols: fixture.cols, rows: fixture.rows });
    const events: ChangeEvent[] = [];
    p.subscribe((e) => events.push(e));
    fixture.steps.forEach(({ op, event, state }, i) => {
      events.length = 0;
      apply(p, op);
      const label = `step ${i}: ${JSON.stringify(op)}`;
      const want: ChangeEvent =
        event.kind === 'PARAMETERS'
          ? ({ kind: 'PARAMETERS', name: event.name } as ChangeEvent)
          : ({ kind: event.kind, cells: event.cells } as ChangeEvent);
      expect(events, label).toEqual([want]);
      expect(snapshot(p, state.face_rgb !== undefined), label).toEqual(state);
    });
    expect(fixture.steps.length).toBe(160);
  });
});
