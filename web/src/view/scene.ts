import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  FrontSide,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Plane,
  Ray,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { ProjectedPoint } from '../core/editing';
import { DISPLAY_RING, DISPLAY_VERTS_PER_HEX, type DisplaySource, DisplayMesh, EXPANDED_VERTS_PER_HEX } from '../core/geometry';
import type { ChangeEvent } from '../core/model';
import { AxesGizmo } from './gizmo';
import { HOVER_COLOR, HOVER_OPACITY, HexOverlay, SELECTION_COLOR, SELECTION_OPACITY } from './overlays';
import { HexPicker } from './picking';
import { AttributeUploads } from './uploads';
import {
  type BoxLike,
  type CameraPose,
  FOV_DEG,
  type PresetName,
  type StepName,
  type Vec3,
  boundingSphere,
  dollyPose,
  orbitPose,
  panPose,
  presetPose,
  spinPose,
  stepPose,
  zoomToFitPose,
} from './presets';

export type ViewTheme = 'dark' | 'light';

/** §7.1: the vertical gradient behind the model, top then bottom; the light theme has a light one. */
export const BACKGROUNDS: Readonly<Record<ViewTheme, readonly [string, string]>> = {
  dark: ['#23262a', '#3a3f44'],
  light: ['#f4f6f8', '#c9d0d7'],
};

/** What the scene draws: a Project, or anything with its display inputs and change events. */
export interface SceneSource extends DisplaySource {
  subscribe(listener: (event: ChangeEvent) => void): () => void;
}

/** Where a world point lands in the page, in CSS pixels (client coordinates). */
export interface ClientPoint {
  readonly x: number;
  readonly y: number;
  /** Behind the camera: the projection means nothing (§6.3). */
  readonly behind: boolean;
  /** Inside the canvas and in front of the camera. */
  readonly visible: boolean;
}

export interface ViewSceneOptions {
  /** Keep the drawn frame readable after it is shown (tests read pixels). */
  readonly preserveDrawingBuffer?: boolean;
}

/** Radians of orbit per pixel dragged, relative to the canvas height: a full drag top to bottom is a half turn. */
const ORBIT_PER_HEIGHT = Math.PI;

/**
 * The 3D viewport (DESIGN.md §5.7, §7; PLAN.md D11, D19, D36): one non-indexed BufferGeometry with per-vertex
 * colors written from the CPU-side {@link DisplayMesh} (174 vertices per hex, so a level edit rewrites a fixed
 * range), flat shading, a soft light rig that moves with the camera, the gradient background, the axes gizmo, and
 * the hover and selection overlays. It patches itself from the project's change events (§5.7): levels move only
 * their hexes, colors recolor, parameters rebuild the buffers in place and keep the camera (D11). It draws on
 * demand only, at most once per animation frame.
 */
export class ViewScene {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FOV_DEG, 1, 0.1, 1000);
  /** The look-at point; orbit, spin and the 90° steps turn about it. */
  readonly target = new Vector3();
  /** The indexed double-precision mesh (§14): box-select centroids and hex top points come from it. */
  readonly display = new DisplayMesh();
  /** Frames drawn so far, for tests. */
  frames = 0;

  private source: SceneSource | null = null;
  private unsubscribe: (() => void) | null = null;
  private geometry = new BufferGeometry();
  private readonly material = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0, side: FrontSide });
  private readonly mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  private positions = new Float32Array(0);
  private colors = new Float32Array(0);
  /** What of the position and color buffers the next draw must upload (a whole write wins over per-hex ones). */
  private positionUploads: AttributeUploads | null = null;
  private colorUploads: AttributeUploads | null = null;
  private readonly picker = new HexPicker();
  private readonly hoverOverlay = new HexOverlay(HOVER_COLOR, HOVER_OPACITY, 2);
  private readonly selectionOverlay = new HexOverlay(SELECTION_COLOR, SELECTION_OPACITY, 1);
  private hoverId: number | null = null;
  private selectionIds: readonly number[] = [];
  private readonly gizmo: AxesGizmo;
  private background: CanvasTexture | null = null;
  private theme: ViewTheme = 'dark';
  private sphere = { center: new Vector3(), radius: 1 };
  private framed = false;
  /**
   * The framing still owed to a project shown while the canvas had no size (at boot, before it is mounted): it
   * was fitted at aspect 1, so the first real size frames it again. Any camera move since then cancels it.
   */
  private pendingFrame: 'iso' | 'fit' | null = null;
  /** Fires when the device pixel ratio changes (browser zoom, another monitor), which may not resize the canvas. */
  private pixelRatioQuery: MediaQueryList | null = null;
  private drawQueued = false;
  private disposed = false;
  private readonly resizeObserver: ResizeObserver | null = null;
  private readonly raycaster = new Raycaster();
  private readonly cameraListeners = new Set<() => void>();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    options: ViewSceneOptions = {},
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: options.preserveDrawingBuffer ?? false });
    this.renderer.setPixelRatio(pixelRatio());
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';

    this.camera.up.set(0, 0, 1);
    this.addLights();
    this.scene.add(this.camera);
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh, this.selectionOverlay.mesh, this.hoverOverlay.mesh);
    this.gizmo = new AxesGizmo();
    this.setTheme('dark');

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas);
    }
    this.watchPixelRatio();
    this.resize();
  }

  /** The renderer's own name as the driver gives it: SwiftShader or llvmpipe mean drawing in software. */
  rendererName(): string {
    const gl = this.renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  }

  // --- the model ---------------------------------------------------------------------------------------------

  /**
   * Shows a project (New, Open, restore): full build, fresh buffers and pick tree, no hover or selection, and the
   * camera fitted (§7.1): the Iso preset the first time, the current direction afterwards.
   */
  setProject(source: SceneSource | null): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.source = source;
    this.hoverId = null;
    this.selectionIds = [];
    this.hoverOverlay.clear();
    this.selectionOverlay.clear();
    if (source === null) {
      this.mesh.visible = false;
      this.picker.setGeometry(null);
      this.requestRender();
      return;
    }
    this.display.build(source);
    this.allocate();
    this.unsubscribe = source.subscribe(this.onEvent);
    const frame = this.framed ? 'fit' : 'iso';
    this.framed = true;
    if (frame === 'iso') this.viewPreset('iso');
    else this.zoomToFit();
    // Set after the pose, whose change would cancel it.
    this.pendingFrame = this.hasSize() ? null : frame;
    this.requestRender();
  }

  /** The hex under the pointer gets the hover overlay (null: none). */
  setHover(hexId: number | null): void {
    if (hexId === this.hoverId) return;
    this.hoverId = hexId;
    this.refreshOverlays();
    this.requestRender();
  }

  /** The selected hexes get the selection overlay. */
  setSelection(hexIds: readonly number[]): void {
    this.selectionIds = [...hexIds];
    this.refreshOverlays();
    this.requestRender();
  }

  get hoveredHex(): number | null {
    return this.hoverId;
  }

  get selectedHexes(): readonly number[] {
    return this.selectionIds;
  }

  setTheme(theme: ViewTheme): void {
    this.theme = theme;
    this.background?.dispose();
    this.background = gradientTexture(...BACKGROUNDS[theme]);
    this.scene.background = this.background;
    this.requestRender();
  }

  get currentTheme(): ViewTheme {
    return this.theme;
  }

  private readonly onEvent = (event: ChangeEvent): void => {
    const update = this.display.applyEvent(event);
    if (update.resized) {
      this.allocate();
    } else {
      this.writePositions(update.moved);
      this.writeColors(update.recolored);
    }
    if (update.moved === 'all' || update.moved.length > 0) {
      this.picker.markMoved();
      this.updateSphere();
    }
    // §7.1: the overlays follow their hexes after every change.
    this.refreshOverlays();
    this.requestRender();
  };

  /** New GPU buffers for the current display mesh, and a new pick tree. */
  private allocate(): void {
    const length = this.display.expandedLength;
    this.positions = new Float32Array(length);
    this.colors = new Float32Array(length);
    this.display.writeExpandedPositions(this.positions);
    this.display.writeExpandedColors(this.colors, undefined, { linear: true });
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new BufferAttribute(this.colors, 3));
    this.positionUploads = new AttributeUploads(geometry.getAttribute('position') as BufferAttribute, EXPANDED_VERTS_PER_HEX * 3);
    this.colorUploads = new AttributeUploads(geometry.getAttribute('color') as BufferAttribute, EXPANDED_VERTS_PER_HEX * 3);
    this.geometry.dispose();
    this.geometry = geometry;
    this.mesh.geometry = geometry;
    this.mesh.visible = true;
    this.picker.setGeometry(geometry);
    this.updateSphere();
  }

  private writePositions(moved: readonly number[] | 'all'): void {
    const uploads = this.positionUploads;
    if (uploads === null) return;
    if (moved === 'all') {
      this.display.writeExpandedPositions(this.positions);
      uploads.markAll();
    } else if (moved.length > 0) {
      this.display.writeExpandedPositions(this.positions, moved);
      uploads.markHexes(moved);
    }
  }

  private writeColors(recolored: readonly number[] | 'all'): void {
    const uploads = this.colorUploads;
    if (uploads === null) return;
    if (recolored === 'all') {
      this.display.writeExpandedColors(this.colors, undefined, { linear: true });
      uploads.markAll();
    } else if (recolored.length > 0) {
      this.display.writeExpandedColors(this.colors, recolored, { linear: true });
      uploads.markHexes(recolored);
    }
  }

  private refreshOverlays(): void {
    if (this.source === null) return;
    this.hoverOverlay.update(this.display, this.hoverId === null ? [] : [this.hoverId]);
    this.selectionOverlay.update(this.display, this.selectionIds);
  }

  private updateSphere(): void {
    const { center, radius } = boundingSphere(this.bounds());
    this.sphere = { center: new Vector3(...center), radius };
  }

  /** The model's bounding box (the display mesh's vertices). */
  bounds(): BoxLike {
    return this.display.hexCount > 0 ? this.display.bounds() : { min: [-1, -1, 0], max: [1, 1, 1] };
  }

  // --- the camera (§5.8, §7.3, D3, D19) ----------------------------------------------------------------------

  pose(): CameraPose {
    const p = this.camera.position;
    const u = this.camera.up;
    return { position: [p.x, p.y, p.z], target: [this.target.x, this.target.y, this.target.z], up: [u.x, u.y, u.z] };
  }

  setPose(pose: CameraPose): void {
    this.pendingFrame = null;
    this.camera.position.set(...pose.position);
    this.camera.up.set(...pose.up);
    this.target.set(...pose.target);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
    for (const listener of this.cameraListeners) listener();
    this.requestRender();
  }

  /** Called after every camera move, e.g. to move a rubber band or a label. Returns the unsubscribe function. */
  onCameraChange(listener: () => void): () => void {
    this.cameraListeners.add(listener);
    return () => this.cameraListeners.delete(listener);
  }

  viewPreset(name: PresetName): void {
    this.setPose(presetPose(name, this.bounds(), FOV_DEG, this.camera.aspect));
  }

  viewTop(): void {
    this.viewPreset('top');
  }

  viewFront(): void {
    this.viewPreset('front');
  }

  viewIso(): void {
    this.viewPreset('iso');
  }

  /** Reframes the model without changing the direction (§5.8). */
  zoomToFit(): void {
    this.setPose(zoomToFitPose(this.pose(), this.bounds(), FOV_DEG, this.camera.aspect));
  }

  step(step: StepName): void {
    this.setPose(stepPose(this.pose(), step));
  }

  rotateLeft(): void {
    this.step('rotateLeft');
  }

  rotateRight(): void {
    this.step('rotateRight');
  }

  tiltUp(): void {
    this.step('tiltUp');
  }

  tiltDown(): void {
    this.step('tiltDown');
  }

  /** Shift+drag orbit by a pointer movement in CSS pixels; the model follows the pointer. */
  orbitBy(dxPx: number, dyPx: number): void {
    const h = this.canvas.clientHeight || 1;
    this.setPose(orbitPose(this.pose(), (dxPx / h) * ORBIT_PER_HEIGHT, (dyPx / h) * ORBIT_PER_HEIGHT));
  }

  /** Ctrl+Shift+drag spin: `angle` radians counter-clockwise on screen. */
  spinBy(angle: number): void {
    this.setPose(spinPose(this.pose(), angle));
  }

  /** Pan by a pointer movement in CSS pixels: the point at the target's depth follows the pointer. */
  panBy(dxPx: number, dyPx: number): void {
    const h = this.canvas.clientHeight || 1;
    const distance = this.camera.position.distanceTo(this.target);
    const perPixel = (2 * distance * Math.tan((FOV_DEG * Math.PI) / 360)) / h;
    this.setPose(panPose(this.pose(), -dxPx * perPixel, dyPx * perPixel));
  }

  /**
   * Wheel zoom toward the point under the cursor (D3): the model point hit there, or else the point at the
   * target's depth. `factor` < 1 zooms in. The distance to the model stays between 1/1000 and 1000 model sizes.
   */
  zoomAt(clientX: number, clientY: number, factor: number): void {
    const point = this.pickPoint(clientX, clientY) ?? this.targetDepthPoint(clientX, clientY);
    const r = this.sphere.radius;
    const distance = this.camera.position.distanceTo(this.sphere.center);
    let f = factor;
    if (f > 1 && distance * f > r * 1000) f = Math.max(1, (r * 1000) / distance);
    if (f < 1 && this.camera.position.distanceTo(new Vector3(...point)) * f < r * 1e-3) return;
    this.setPose(dollyPose(this.pose(), f, point));
  }

  // --- picking and projection (§6.3, §7.2, D36) ---------------------------------------------------------------

  /** The ray through a page point. */
  rayAt(clientX: number, clientY: number): Ray {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new Vector2(((clientX - rect.left) / (rect.width || 1)) * 2 - 1, -((clientY - rect.top) / (rect.height || 1)) * 2 + 1);
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray.clone();
  }

  /** The hex under a page point, or null for a miss (§7.2). */
  pickAt(clientX: number, clientY: number): number | null {
    if (!this.source) return null;
    return this.picker.pick(this.rayAt(clientX, clientY))?.hexId ?? null;
  }

  /** The model point under a page point, or null. */
  pickPoint(clientX: number, clientY: number): Vec3 | null {
    if (!this.source) return null;
    const hit = this.picker.pick(this.rayAt(clientX, clientY));
    return hit ? [hit.point.x, hit.point.y, hit.point.z] : null;
  }

  private targetDepthPoint(clientX: number, clientY: number): Vec3 {
    const ray = this.rayAt(clientX, clientY);
    const normal = new Vector3().subVectors(this.camera.position, this.target).normalize();
    const plane = new Plane().setFromNormalAndCoplanarPoint(normal, this.target);
    const hit = ray.intersectPlane(plane, new Vector3());
    return hit ? [hit.x, hit.y, hit.z] : [this.target.x, this.target.y, this.target.z];
  }

  /** Where a world point lands in the page. */
  clientPoint(point: Vec3): ClientPoint {
    this.camera.updateMatrixWorld();
    const v = new Vector3(...point);
    const behind = v.clone().applyMatrix4(this.camera.matrixWorldInverse).z >= 0;
    v.project(this.camera);
    const rect = this.canvas.getBoundingClientRect();
    const x = rect.left + ((v.x + 1) / 2) * rect.width;
    const y = rect.top + ((1 - v.y) / 2) * rect.height;
    const visible = !behind && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    return { x, y, behind, visible };
  }

  /** Every hex's centroid (§6.3, from the indexed layout) projected to the page, for box select. */
  projectCentroids(): ProjectedPoint[] {
    this.camera.updateMatrixWorld();
    const rect = this.canvas.getBoundingClientRect();
    const centroids = this.display.hexCentroids();
    const view = this.camera.matrixWorldInverse;
    const v = new Vector3();
    const out: ProjectedPoint[] = [];
    for (let k = 0; k < this.display.hexCount; k++) {
      v.set(centroids[3 * k], centroids[3 * k + 1], centroids[3 * k + 2]);
      const behind = v.clone().applyMatrix4(view).z >= 0;
      v.project(this.camera);
      out.push({ hexId: k, x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height, behind });
    }
    return out;
  }

  /** The page point of a hex's top centre (its C vertex at z_top), for tests and labels. */
  hexScreenPoint(hexId: number): ClientPoint | null {
    if (!this.source || !Number.isInteger(hexId) || hexId < 0 || hexId >= this.display.hexCount) return null;
    const v = 3 * (hexId * DISPLAY_VERTS_PER_HEX + DISPLAY_RING.C);
    const p = this.display.positions;
    return this.clientPoint([p[v], p[v + 1], p[v + 2]]);
  }

  // --- drawing -----------------------------------------------------------------------------------------------

  /**
   * Follows the canvas's CSS size and the device pixel ratio; the ResizeObserver calls it, and so can the UI. The
   * first real size frames a project that was shown before the canvas had one (§7.1, D19).
   */
  resize(): void {
    const width = this.canvas.clientWidth || 1;
    const height = this.canvas.clientHeight || 1;
    const ratio = pixelRatio();
    if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const frame = this.pendingFrame;
    if (frame !== null && this.hasSize()) {
      if (frame === 'iso') this.viewPreset('iso');
      else this.zoomToFit();
    }
    this.render();
  }

  private hasSize(): boolean {
    return this.canvas.clientWidth > 0 && this.canvas.clientHeight > 0;
  }

  /** Listens for the next change of the device pixel ratio; each change resizes and listens for the next. */
  private watchPixelRatio(): void {
    this.pixelRatioQuery?.removeEventListener('change', this.onPixelRatioChange);
    this.pixelRatioQuery = typeof matchMedia === 'function' ? matchMedia(`(resolution: ${globalThis.devicePixelRatio || 1}dppx)`) : null;
    this.pixelRatioQuery?.addEventListener('change', this.onPixelRatioChange);
  }

  private readonly onPixelRatioChange = (): void => {
    if (this.disposed) return;
    this.watchPixelRatio();
    this.resize();
  };

  /** Draws once on the next frame, however many changes come before it (render on demand). */
  requestRender(): void {
    if (this.drawQueued || this.disposed) return;
    this.drawQueued = true;
    requestAnimationFrame(() => {
      if (this.drawQueued) this.render();
    });
  }

  render(): void {
    this.drawQueued = false;
    if (this.disposed) return;
    this.fitDepth();
    this.renderer.render(this.scene, this.camera);
    this.positionUploads?.uploaded();
    this.colorUploads?.uploaded();
    this.gizmo.render(this.renderer, this.camera);
    this.frames++;
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribe?.();
    this.resizeObserver?.disconnect();
    this.pixelRatioQuery?.removeEventListener('change', this.onPixelRatioChange);
    this.pixelRatioQuery = null;
    this.geometry.dispose();
    this.material.dispose();
    this.hoverOverlay.dispose();
    this.selectionOverlay.dispose();
    this.gizmo.dispose();
    this.background?.dispose();
    this.renderer.dispose();
  }

  /** Near and far planes around the model's bounding sphere, so depth precision follows the zoom. */
  private fitDepth(): void {
    const r = this.sphere.radius * 1.2;
    const d = this.camera.position.distanceTo(this.sphere.center);
    const far = Math.max(d + r, 1e-3);
    const near = Math.max(d - r, far / 5000);
    if (near !== this.camera.near || far !== this.camera.far) {
      this.camera.near = near;
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * A soft rig in the spirit of VTK's light kit: a sky/ground fill plus key, fill and back lights that ride with
   * the camera, so every face the user turns toward themselves is lit the same way.
   */
  private addLights(): void {
    this.scene.add(new HemisphereLight(0xffffff, 0x505862, 1.1));
    const rig: [number, number, number, number, number][] = [
      // x, y, z in camera space, color, intensity
      [1.2, 1.5, 1.0, 0xfff4e6, 1.5],
      [-1.5, -0.4, 0.8, 0xe6f0ff, 0.55],
      [0.2, 0.8, -1.5, 0xffffff, 0.35],
    ];
    for (const [x, y, z, color, intensity] of rig) {
      const light = new DirectionalLight(color, intensity);
      light.position.set(x, y, z);
      light.target.position.set(0, 0, -1);
      this.camera.add(light, light.target);
    }
  }
}

/** The renderer's pixel ratio: the device's, at most 2 (more costs fill rate for little gain). */
function pixelRatio(): number {
  return Math.min(globalThis.devicePixelRatio || 1, 2);
}

/** A tall thin texture with the §7.1 gradient; three.js stretches a background texture over the whole view. */
function gradientTexture(top: string, bottom: string): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, top);
  gradient.addColorStop(1, bottom);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 2, 256);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** The overlay colors as CSS, for a legend in the UI. */
export const OVERLAY_CSS = { hover: `#${new Color(HOVER_COLOR).getHexString()}`, selection: `#${new Color(SELECTION_COLOR).getHexString()}` } as const;
