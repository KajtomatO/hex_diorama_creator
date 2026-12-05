// The viewport's GPU uploads (DESIGN.md §5.7, PLAN.md D11): what reaches the GPU after any sequence of change
// events in one frame equals a full rebuild. The GPU side is a mirror that copies what three.js r187's
// WebGLAttributes.updateBuffer would send: the whole array without update ranges, else only the ranges.
import { BufferAttribute } from 'three';
import { describe, expect, it } from 'vitest';
import { DisplayMesh, EXPANDED_VERTS_PER_HEX } from '../../../src/core/geometry';
import { Project } from '../../../src/core/model';
import { AttributeUploads } from '../../../src/view/uploads';

const FLOATS_PER_HEX = EXPANDED_VERTS_PER_HEX * 3;

/** A GPU buffer fed as three.js feeds it at each draw. */
class GpuMirror {
  readonly data: Float32Array;
  private version: number;

  constructor(private readonly attribute: BufferAttribute) {
    this.data = Float32Array.from(attribute.array as Float32Array);
    this.version = attribute.version;
  }

  draw(): void {
    const a = this.attribute;
    if (a.version === this.version) return;
    this.version = a.version;
    const array = a.array as Float32Array;
    if (a.updateRanges.length === 0) this.data.set(array);
    else {
      for (const r of a.updateRanges) this.data.set(array.subarray(r.start, r.start + r.count), r.start);
      a.clearUpdateRanges();
    }
  }
}

/** ViewScene's position buffer in miniature: patched from the project's events, drawn on demand. */
function view(project: Project) {
  const display = new DisplayMesh(project);
  const positions = new Float32Array(display.expandedLength);
  display.writeExpandedPositions(positions);
  const attribute = new BufferAttribute(positions, 3);
  const uploads = new AttributeUploads(attribute, FLOATS_PER_HEX);
  const gpu = new GpuMirror(attribute);
  project.subscribe((event) => {
    const { moved } = display.applyEvent(event);
    if (moved === 'all') {
      display.writeExpandedPositions(positions);
      uploads.markAll();
    } else if (moved.length > 0) {
      display.writeExpandedPositions(positions, moved);
      uploads.markHexes(moved);
    }
  });
  const draw = (): void => {
    gpu.draw();
    uploads.uploaded();
  };
  const rebuilt = (): Float32Array => {
    const fresh = new DisplayMesh(project);
    const out = new Float32Array(fresh.expandedLength);
    fresh.writeExpandedPositions(out);
    return out;
  };
  return { attribute, uploads, gpu, draw, rebuilt };
}

describe('GPU uploads (§5.7, D11)', () => {
  it('a whole-buffer write and a per-hex write in one frame both reach the GPU', () => {
    const project = Project.create({ cols: 6, rows: 6 });
    const v = view(project);
    project.setLevel([3, 3], 3);
    v.draw();
    expect(v.gpu.data).toEqual(v.rebuilt());

    // One frame: a parameter change (every vertex moves), then a level edit (one hex): the auto-repeated Ctrl+Z
    // of a parameter step and a click step.
    project.setParameter('hex_height_mm', 3);
    project.adjustLevel([[3, 3]], -1);
    expect(v.attribute.updateRanges).toEqual([]);
    expect(v.uploads.wholePending).toBe(true);
    v.draw();
    expect(v.uploads.wholePending).toBe(false);
    expect(v.gpu.data).toEqual(v.rebuilt());
  });

  it('per-hex writes upload only their ranges, and a whole write after them still sends everything', () => {
    const project = Project.create({ cols: 4, rows: 4 });
    const v = view(project);
    project.setLevel([[1, 1]], 2);
    expect(v.attribute.updateRanges).toEqual([{ start: 5 * FLOATS_PER_HEX, count: FLOATS_PER_HEX }]);
    v.draw();
    expect(v.gpu.data).toEqual(v.rebuilt());

    project.setLevel([[2, 2]], 1);
    project.setGrooveColorDepth(0.6);
    project.setParameter('plate_min_thickness_mm', 3);
    v.draw();
    expect(v.gpu.data).toEqual(v.rebuilt());

    // After the draw, per-hex writes are ranges again.
    project.setLevel([[0, 0]], 4);
    expect(v.attribute.updateRanges).toHaveLength(1);
    v.draw();
    expect(v.gpu.data).toEqual(v.rebuilt());
  });
});
