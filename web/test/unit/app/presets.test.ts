// Camera presets and steps (DESIGN.md §5.8, §7.3; PLAN.md D19). The first three tests port
// tests/ui/test_viewport_camera.py (direction and up of Top, Front, Iso); D19 then adds the fit.
import { describe, expect, it } from 'vitest';
import {
  type CameraPose,
  FOV_DEG,
  type Vec3,
  boundingSphere,
  cameraAxes,
  dollyPose,
  fitDistance,
  orbitPose,
  panPose,
  presetPose,
  spinPose,
  stepPose,
  zoomToFitPose,
} from '../../../src/view/presets';

const BOUNDS = { min: [-2, -3, 0], max: [2, 3, 5] };
const CENTER: Vec3 = [0, 0, 2.5];

function direction(pose: CameraPose): Vec3 {
  const d = pose.position.map((p, i) => p - pose.target[i]) as Vec3;
  const n = Math.hypot(...d);
  return d.map((c) => c / n) as Vec3;
}

function close(a: readonly number[], b: readonly number[], eps = 1e-9): void {
  expect(a.length).toBe(b.length);
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i], -Math.log10(eps)));
}

const dist = (p: CameraPose): number => Math.hypot(...p.position.map((v, i) => v - p.target[i]));

describe('presets (§5.8, test_viewport_camera.py)', () => {
  it('top looks down Z with +Y up', () => {
    const pose = presetPose('top', BOUNDS);
    expect(pose.target).toEqual(CENTER);
    close(direction(pose), [0, 0, 1]);
    close(pose.up, [0, 1, 0]);
  });

  it('front looks along Y with +Z up', () => {
    const pose = presetPose('front', BOUNDS);
    expect(pose.target).toEqual(CENTER);
    close(direction(pose), [0, -1, 0]);
    close(pose.up, [0, 0, 1]);
  });

  it('iso is the three-quarter view', () => {
    const pose = presetPose('iso', BOUNDS);
    const s = 1 / Math.sqrt(3);
    expect(pose.target).toEqual(CENTER);
    close(direction(pose), [s, -s, s]);
    close(pose.up, [0, 0, 1]);
  });

  it('D19: every preset is fitted, so the whole bounding sphere is in view', () => {
    const { radius } = boundingSphere(BOUNDS);
    for (const aspect of [0.5, 1, 2]) {
      for (const name of ['top', 'front', 'iso'] as const) {
        const pose = presetPose(name, BOUNDS, FOV_DEG, aspect);
        const d = dist(pose);
        const vHalf = (FOV_DEG * Math.PI) / 360;
        const hHalf = Math.atan(Math.tan(vHalf) * aspect);
        // The sphere's angular radius seen from the camera fits inside both half-angles.
        expect(Math.asin(radius / d)).toBeLessThanOrEqual(Math.min(vHalf, hHalf) + 1e-12);
        expect(d).toBeCloseTo(fitDistance(radius, FOV_DEG, aspect), 9);
      }
    }
  });

  it('the old 2.5·r distance clipped the default plate; the fitted one is further away (§5.8 IMPL note)', () => {
    expect(fitDistance(1, 30, 1)).toBeGreaterThan(2.5);
  });
});

describe('zoom to fit', () => {
  it('keeps the direction and up, re-centres and refits', () => {
    const start: CameraPose = { position: [10, 40, 7], target: [3, 1, 0], up: [0, 0, 1] };
    const fitted = zoomToFitPose(start, BOUNDS, FOV_DEG, 1.5);
    close(direction(fitted), direction(start));
    expect(fitted.target).toEqual(CENTER);
    expect(dist(fitted)).toBeCloseTo(fitDistance(boundingSphere(BOUNDS).radius, FOV_DEG, 1.5), 9);
  });
});

describe('90° steps (§7.3)', () => {
  const front = presetPose('front', BOUNDS);

  it('rotate left moves the camera to its own right, so the model appears to turn left', () => {
    const right = cameraAxes(front).rightVec;
    const after = stepPose(front, 'rotateLeft');
    close(direction(after), [right.x, right.y, right.z]);
    close(after.up, front.up);
    expect(dist(after)).toBeCloseTo(dist(front), 9);
    close(direction(stepPose(front, 'rotateRight')), [-right.x, -right.y, -right.z]);
  });

  it('tilt up lifts the camera over the model and keeps up orthogonal', () => {
    const after = stepPose(front, 'tiltUp');
    close(direction(after), [0, 0, 1]);
    close(after.up, [0, 1, 0]);
    const down = stepPose(front, 'tiltDown');
    close(direction(down), [0, 0, -1]);
    close(down.up, [0, -1, 0]);
  });

  it('from Iso a rotate turns about +Z as VTK did (the preset keeps its up vector), keeping the elevation', () => {
    const iso = presetPose('iso', BOUNDS);
    const after = stepPose(iso, 'rotateLeft');
    const s = 1 / Math.sqrt(3);
    close(direction(after), [s, s, s]);
    close(after.up, [0, 0, 1]);
  });

  it('after Top, rotate swings the camera down to a side view rather than spinning the plate', () => {
    const top = presetPose('top', BOUNDS);
    const after = stepPose(top, 'rotateLeft');
    close(direction(after), [1, 0, 0]);
    close(after.up, [0, 1, 0]);
  });

  it('four steps the same way come back, and opposite steps cancel', () => {
    const iso = presetPose('iso', BOUNDS);
    for (const step of ['rotateLeft', 'rotateRight', 'tiltUp', 'tiltDown'] as const) {
      let pose = iso;
      for (let i = 0; i < 4; i++) pose = stepPose(pose, step);
      close(pose.position, iso.position, 1e-9);
      // A tilt re-orthogonalises up, so compare the camera's screen-up vectors.
      const a = cameraAxes(pose).upVec;
      const b = cameraAxes(iso).upVec;
      close([a.x, a.y, a.z], [b.x, b.y, b.z], 1e-9);
    }
    close(stepPose(stepPose(iso, 'tiltUp'), 'tiltDown').position, iso.position, 1e-9);
    close(stepPose(stepPose(iso, 'rotateLeft'), 'rotateRight').position, iso.position, 1e-9);
  });
});

describe('free camera (D3)', () => {
  const iso = presetPose('iso', BOUNDS);

  it('orbit keeps the distance to the target; dragging right turns the model right (the camera goes left)', () => {
    const after = orbitPose(iso, 0.3, 0.2);
    expect(dist(after)).toBeCloseTo(dist(iso), 9);
    expect(after.target).toEqual(iso.target);
    const moved = orbitPose(iso, 0.1, 0);
    const right = cameraAxes(iso).rightVec;
    const delta = moved.position.map((v, i) => v - iso.position[i]);
    expect(delta[0] * right.x + delta[1] * right.y + delta[2] * right.z).toBeLessThan(0);
  });

  it('spin rolls the up vector about the view axis only', () => {
    const after = spinPose(iso, Math.PI / 2);
    close(after.position, iso.position);
    const axes = cameraAxes(iso);
    // A quarter turn counter-clockwise on screen: the old right vector is the new up.
    close(after.up, [axes.rightVec.x, axes.rightVec.y, axes.rightVec.z]);
  });

  it('pan moves camera and target together in the view plane', () => {
    const after = panPose(iso, 2, -1);
    const shiftCam = after.position.map((v, i) => v - iso.position[i]);
    const shiftTgt = after.target.map((v, i) => v - iso.target[i]);
    close(shiftCam, shiftTgt);
    const { forward } = cameraAxes(iso);
    expect(shiftCam[0] * forward.x + shiftCam[1] * forward.y + shiftCam[2] * forward.z).toBeCloseTo(0, 9);
    expect(Math.hypot(...shiftCam)).toBeCloseTo(Math.hypot(2, 1), 9);
  });

  it('zoom to cursor keeps the point under the cursor on the same view ray', () => {
    const point: Vec3 = [1, -1, 2];
    const after = dollyPose(iso, 0.5, point);
    const before = [point[0] - iso.position[0], point[1] - iso.position[1], point[2] - iso.position[2]];
    const now = [point[0] - after.position[0], point[1] - after.position[1], point[2] - after.position[2]];
    const n = (v: number[]) => v.map((c) => c / Math.hypot(...v));
    close(n(now), n(before));
    expect(Math.hypot(...now)).toBeCloseTo(Math.hypot(...before) * 0.5, 9);
    // Direction of view is unchanged: a homothety about the point.
    close(direction(after), direction(iso));
  });
});
