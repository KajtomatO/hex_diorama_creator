// Picking on the drawn geometry (DESIGN.md §7.2, PLAN.md D36) and the overlay geometry (§7.1), in Node: three.js
// math and three-mesh-bvh need no WebGL. The geometry is built as ViewScene builds it.
import { BufferAttribute, BufferGeometry, Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DISPLAY_TRIS_PER_HEX, DisplayMesh, EXPANDED_VERTS_PER_HEX, cellCenter, triangleHex } from '../../../src/core/geometry';
import { Project, hexId } from '../../../src/core/model';
import { HexPicker, hexOfTriangle } from '../../../src/view/picking';
import { writeHexTriangles } from '../../../src/view/overlays';

function scene(project: Project) {
  const display = new DisplayMesh(project);
  const positions = new Float32Array(display.expandedLength);
  display.writeExpandedPositions(positions);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  const picker = new HexPicker();
  picker.setGeometry(geometry);
  return { display, positions, geometry, picker };
}

/** A ray straight down onto the centre of hex (col, row). */
function down(project: Project, col: number, row: number): Ray {
  const [x, y] = cellCenter(col, row, project.params, project.cols, project.rows);
  return new Ray(new Vector3(x, y, 1000), new Vector3(0, 0, -1));
}

describe('picking (§7.2, D36)', () => {
  it('triangle index → hex is floor(index / 58), as the display mesh has it', () => {
    expect(hexOfTriangle(0)).toBe(0);
    expect(hexOfTriangle(57)).toBe(0);
    expect(hexOfTriangle(58)).toBe(1);
    for (const t of [0, 1, 57, 58, 1000, 99_999]) expect(hexOfTriangle(t)).toBe(triangleHex(t));
  });

  it('a ray onto each hex centre picks that hex, through the BVH in indirect mode', () => {
    const project = Project.create({ cols: 5, rows: 4 });
    project.setLevel([2, 1], 3);
    const { picker } = scene(project);
    for (let c = 0; c < 5; c++) {
      for (let r = 0; r < 4; r++) {
        const hit = picker.pick(down(project, c, r));
        expect(hit?.hexId).toBe(hexId(c, r, project.rows));
        // The faceIndex is the display triangle's own index: a cap triangle of that hex.
        expect(Math.floor(hit!.faceIndex / DISPLAY_TRIS_PER_HEX)).toBe(hit!.hexId);
      }
    }
  });

  it('a miss is null', () => {
    const project = Project.create({ cols: 2, rows: 2 });
    const { picker } = scene(project);
    expect(picker.pick(new Ray(new Vector3(500, 500, 10), new Vector3(0, 0, -1)))).toBeNull();
    expect(picker.pick(new Ray(new Vector3(0, 0, 10), new Vector3(0, 0, 1)))).toBeNull();
  });

  it('a grazing ray at a raised hex\'s wall picks that hex, not the one behind', () => {
    const project = Project.create({ cols: 3, rows: 1 });
    project.setLevel([1, 0], 10);
    const { picker } = scene(project);
    const [x, y] = cellCenter(1, 0, project.params, project.cols, project.rows);
    // From far -X, level with the middle of the tall hex: hits its wall first.
    const hit = picker.pick(new Ray(new Vector3(x - 100, y, 30), new Vector3(1, 0, 0)));
    expect(hit?.hexId).toBe(hexId(1, 0, 1));
  });

  it('D36: after a level edit the tree is refitted, so the pick follows the moved top', () => {
    const project = Project.create({ cols: 3, rows: 3 });
    const { display, positions, picker, geometry } = scene(project);
    const ray = down(project, 1, 1);
    expect(picker.pick(ray)!.point.z).toBeCloseTo(2, 5);
    project.subscribe((e) => {
      const u = display.applyEvent(e);
      if (u.moved !== 'all') display.writeExpandedPositions(positions, u.moved);
      (geometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
      picker.markMoved();
    });
    project.setLevel([1, 1], 4);
    const hit = picker.pick(ray)!;
    expect(hit.hexId).toBe(hexId(1, 1, 3));
    expect(hit.point.z).toBeCloseTo(4 * 5.5 + 2, 5);
    // A grazing ray above the old top now hits the raised hex's wall.
    const [x, y] = cellCenter(1, 1, project.params, 3, 3);
    expect(picker.pick(new Ray(new Vector3(x - 100, y, 10), new Vector3(1, 0, 0)))?.hexId).toBe(hexId(1, 1, 3));
  });

  it('a new geometry drops the old tree; no geometry picks nothing', () => {
    const a = Project.create({ cols: 2, rows: 2 });
    const { picker } = scene(a);
    expect(picker.pick(down(a, 0, 0))).not.toBeNull();
    picker.setGeometry(null);
    expect(picker.pick(down(a, 0, 0))).toBeNull();
  });
});

describe('overlay geometry (§7.1)', () => {
  it('a hex\'s overlay triangles are exactly its triangles in the drawn mesh', () => {
    const project = Project.create({ cols: 4, rows: 3 });
    project.setLevel([2, 2], 2);
    const { display, positions } = scene(project);
    const ids = [hexId(2, 2, 3), hexId(0, 1, 3)];
    const out = new Float32Array(ids.length * EXPANDED_VERTS_PER_HEX * 3);
    writeHexTriangles(display, ids, out);
    ids.forEach((k, i) => {
      const n = EXPANDED_VERTS_PER_HEX * 3;
      expect(Array.from(out.subarray(i * n, (i + 1) * n))).toEqual(Array.from(positions.subarray(k * n, (k + 1) * n)));
    });
  });
});
