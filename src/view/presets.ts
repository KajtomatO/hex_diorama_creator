import { Vector3 } from 'three';

/**
 * Camera math for the viewport (DESIGN.md §5.8, §7.3; PLAN.md D3, D19), as pure functions on plain tuples so the
 * Node tests can check them. A pose is position, look-at target and up vector; the scene copies it onto its
 * three.js camera.
 */

export type Vec3 = [number, number, number];

export interface CameraPose {
  readonly position: Vec3;
  readonly target: Vec3;
  readonly up: Vec3;
}

/** The box the presets frame, e.g. `DisplayMesh.bounds()`. */
export interface BoxLike {
  readonly min: ArrayLike<number>;
  readonly max: ArrayLike<number>;
}

/** Vertical field of view in degrees (§5.8: VTK's default, kept). */
export const FOV_DEG = 30;

export type PresetName = 'top' | 'front' | 'iso';

/** D19: a preset is a direction (from the model's centre to the camera) and an up vector, then a fit. */
export const PRESETS: Readonly<Record<PresetName, { readonly direction: Vec3; readonly up: Vec3 }>> = Object.freeze({
  top: { direction: [0, 0, 1], up: [0, 1, 0] },
  front: { direction: [0, -1, 0], up: [0, 0, 1] },
  iso: { direction: [1 / Math.sqrt(3), -1 / Math.sqrt(3), 1 / Math.sqrt(3)], up: [0, 0, 1] },
});

/** The four 90° view steps of §7.3. */
export type StepName = 'rotateLeft' | 'rotateRight' | 'tiltUp' | 'tiltDown';

/** Centre of the box and half its diagonal: the sphere every fit keeps in view. */
export function boundingSphere(box: BoxLike): { center: Vec3; radius: number } {
  const center: Vec3 = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2];
  const dx = box.max[0] - box.min[0];
  const dy = box.max[1] - box.min[1];
  const dz = box.max[2] - box.min[2];
  return { center, radius: Math.max(Math.hypot(dx, dy, dz) / 2, 1e-6) };
}

/**
 * Distance at which a sphere of `radius` just fits the view (D19): it touches the narrower of the vertical and the
 * horizontal field of view, so a wide or a tall window both show all of it.
 */
export function fitDistance(radius: number, fovDeg: number = FOV_DEG, aspect = 1): number {
  const vHalf = (fovDeg * Math.PI) / 360;
  const hHalf = Math.atan(Math.tan(vHalf) * aspect);
  return radius / Math.sin(Math.min(vHalf, hHalf));
}

/** The pose looking at the box's centre from `direction`, at the fitting distance. */
export function fitPose(box: BoxLike, direction: Vec3, up: Vec3, fovDeg: number = FOV_DEG, aspect = 1): CameraPose {
  const { center, radius } = boundingSphere(box);
  const dir = new Vector3(...direction).normalize();
  const d = fitDistance(radius, fovDeg, aspect);
  return {
    position: [center[0] + dir.x * d, center[1] + dir.y * d, center[2] + dir.z * d],
    target: center,
    up: usableUp(dir, new Vector3(...up)),
  };
}

/** Top, Front or Iso (§5.8 directions and up vectors), fitted (D19). */
export function presetPose(name: PresetName, box: BoxLike, fovDeg: number = FOV_DEG, aspect = 1): CameraPose {
  const { direction, up } = PRESETS[name];
  return fitPose(box, direction, up, fovDeg, aspect);
}

/** Zoom to Fit: the same direction and up, re-centred and at the fitting distance (§5.8). */
export function zoomToFitPose(pose: CameraPose, box: BoxLike, fovDeg: number = FOV_DEG, aspect = 1): CameraPose {
  const dir = sub(pose.position, pose.target);
  const fallback = dir.lengthSq() > 0 ? dir : new Vector3(...PRESETS.iso.direction);
  return fitPose(box, [fallback.x, fallback.y, fallback.z], pose.up, fovDeg, aspect);
}

/**
 * A 90° step (§7.3), relative to the camera and about the look-at point. Rotate left/right turns the camera about
 * its own up vector; "left" moves it to its own right, so the model appears to turn left. Tilt up/down turns it
 * about its own right vector ("up" lifts it over the model) and turns the up vector with it, then
 * re-orthogonalises it. (VTK's Elevation left the up vector behind, which a 90° tilt makes parallel to the view
 * direction; turning it with the camera is the non-degenerate reading of "re-orthogonalise".)
 */
export function stepPose(pose: CameraPose, step: StepName, degrees = 90): CameraPose {
  const angle = (degrees * Math.PI) / 180;
  switch (step) {
    case 'rotateLeft':
      return yawPose(pose, angle);
    case 'rotateRight':
      return yawPose(pose, -angle);
    case 'tiltUp':
      return pitchPose(pose, angle);
    case 'tiltDown':
      return pitchPose(pose, -angle);
  }
}

/** Turns the camera about its up vector through the target; positive moves it to its own right. */
export function yawPose(pose: CameraPose, angle: number): CameraPose {
  const offset = sub(pose.position, pose.target);
  const up = new Vector3(...pose.up).normalize();
  offset.applyAxisAngle(up, angle);
  return { position: add(pose.target, offset), target: [...pose.target], up: [...pose.up] };
}

/** Turns the camera about its right vector through the target; positive lifts it over the model. */
export function pitchPose(pose: CameraPose, angle: number): CameraPose {
  const offset = sub(pose.position, pose.target);
  const n = offset.clone().normalize();
  const up = new Vector3(...pose.up);
  // n × up points to the camera's left; a positive turn about it carries n towards up.
  const axis = new Vector3().crossVectors(n, up);
  if (axis.lengthSq() < 1e-20) return pose;
  axis.normalize();
  offset.applyAxisAngle(axis, angle);
  up.applyAxisAngle(axis, angle);
  return { position: add(pose.target, offset), target: [...pose.target], up: orthogonalUp(offset.normalize(), up) };
}

/**
 * Free orbit for Shift+drag (D3), trackball style as VTK's camera style: horizontal motion yaws about the camera's
 * up, vertical motion pitches about its right. The model follows the pointer: dragging right turns it right.
 */
export function orbitPose(pose: CameraPose, yaw: number, pitch: number): CameraPose {
  return pitchPose(yawPose(pose, -yaw), pitch);
}

/** Spin (Ctrl+Shift+drag): rolls the camera about its view axis; positive turns the model counter-clockwise on screen. */
export function spinPose(pose: CameraPose, angle: number): CameraPose {
  const n = sub(pose.position, pose.target).normalize();
  const up = new Vector3(...pose.up).applyAxisAngle(n, -angle);
  return { position: [...pose.position], target: [...pose.target], up: orthogonalUp(n, up) };
}

/** Pan: moves camera and target together by `right` and `up` world units along the camera's own axes. */
export function panPose(pose: CameraPose, right: number, up: number): CameraPose {
  const { rightVec, upVec } = cameraAxes(pose);
  const delta = rightVec.multiplyScalar(right).add(upVec.multiplyScalar(up));
  return { position: add(pose.position, delta), target: add(pose.target, delta), up: [...pose.up] };
}

/**
 * Zoom about a fixed point (D3, zoom to cursor): scales the camera's position and target about `point` by
 * `factor` (< 1 zooms in), so `point` stays under the cursor. The camera never passes the point.
 */
export function dollyPose(pose: CameraPose, factor: number, point: Vec3 = pose.target): CameraPose {
  const scale = (v: Vec3): Vec3 => [point[0] + (v[0] - point[0]) * factor, point[1] + (v[1] - point[1]) * factor, point[2] + (v[2] - point[2]) * factor];
  return { position: scale(pose.position), target: scale(pose.target), up: [...pose.up] };
}

/** The camera's right and (orthogonal) up unit vectors. */
export function cameraAxes(pose: CameraPose): { forward: Vector3; rightVec: Vector3; upVec: Vector3 } {
  const forward = sub(pose.target, pose.position).normalize();
  const rightVec = new Vector3().crossVectors(forward, new Vector3(...pose.up)).normalize();
  const upVec = new Vector3().crossVectors(rightVec, forward).normalize();
  return { forward, rightVec, upVec };
}

/**
 * The up vector as given, as VTK keeps it (Iso's up stays +Z, so a 90° rotate from Iso turns about world Z), unless it
 * is parallel to the view axis, where it is replaced by a perpendicular one.
 */
function usableUp(n: Vector3, up: Vector3): Vec3 {
  if (up.lengthSq() > 0 && new Vector3().crossVectors(n, up.clone().normalize()).lengthSq() > 1e-12) {
    const u = up.clone().normalize();
    return [u.x, u.y, u.z];
  }
  return orthogonalUp(n, up);
}

/** `up` made perpendicular to the unit view axis `n` (any perpendicular when they are parallel). */
function orthogonalUp(n: Vector3, up: Vector3): Vec3 {
  const u = up.clone().sub(n.clone().multiplyScalar(up.dot(n)));
  if (u.lengthSq() < 1e-20) {
    // Up along the view axis: take whichever world axis is least parallel to it.
    const pick = Math.abs(n.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0);
    u.copy(pick.sub(n.clone().multiplyScalar(pick.dot(n))));
  }
  u.normalize();
  return [u.x, u.y, u.z];
}

function sub(a: Vec3, b: Vec3): Vector3 {
  return new Vector3(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function add(a: Vec3, v: Vector3): Vec3 {
  return [a[0] + v.x, a[1] + v.y, a[2] + v.z];
}
