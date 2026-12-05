import {
  BufferGeometry,
  CanvasTexture,
  type Camera,
  Float32BufferAttribute,
  LineBasicMaterial,
  LineSegments,
  OrthographicCamera,
  Scene,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from 'three';

const AXES: readonly { readonly label: string; readonly color: string; readonly dir: readonly [number, number, number] }[] = [
  { label: 'X', color: '#e5484d', dir: [1, 0, 0] },
  { label: 'Y', color: '#46a758', dir: [0, 1, 0] },
  { label: 'Z', color: '#3e8ef7', dir: [0, 0, 1] },
];

/** Side of the gizmo's square in CSS pixels, and its margin from the viewport's bottom-left corner. */
export const GIZMO_SIZE = 84;
const GIZMO_MARGIN = 6;

/**
 * The small axes gizmo of §7.1 in the viewport's bottom-left corner: three colored axes with X/Y/Z labels,
 * turned as the main camera is turned, drawn after the model into its own square over it.
 */
export class AxesGizmo {
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1.5, 1.5, 1.5, -1.5, 0.1, 10);
  private readonly disposables: { dispose(): void }[] = [];

  constructor() {
    const positions: number[] = [];
    const colors: number[] = [];
    for (const axis of AXES) {
      positions.push(0, 0, 0, ...axis.dir);
      const [r, g, b] = hexToRgb(axis.color);
      colors.push(r, g, b, r, g, b);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    const material = new LineBasicMaterial({ vertexColors: true, depthTest: false });
    this.scene.add(new LineSegments(geometry, material));
    this.disposables.push(geometry, material);
    for (const axis of AXES) {
      const texture = labelTexture(axis.label, axis.color);
      const sprite = new Sprite(new SpriteMaterial({ map: texture, depthTest: false }));
      sprite.position.set(axis.dir[0] * 1.3, axis.dir[1] * 1.3, axis.dir[2] * 1.3);
      sprite.scale.setScalar(0.55);
      this.scene.add(sprite);
      this.disposables.push(texture, sprite.material);
    }
  }

  /** Draws the gizmo over what the renderer drew last, oriented like `main`. */
  render(renderer: WebGLRenderer, main: Camera): void {
    this.camera.position.copy(new Vector3(0, 0, 3).applyQuaternion(main.quaternion));
    this.camera.quaternion.copy(main.quaternion);
    this.camera.updateMatrixWorld();
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    const y = GIZMO_MARGIN;
    renderer.setViewport(GIZMO_MARGIN, y, GIZMO_SIZE, GIZMO_SIZE);
    renderer.setScissor(GIZMO_MARGIN, y, GIZMO_SIZE, GIZMO_SIZE);
    renderer.setScissorTest(true);
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.setScissorTest(false);
    const size = renderer.getSize(new Vector2());
    renderer.setViewport(0, 0, size.x, size.y);
    renderer.autoClear = autoClear;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function labelTexture(text: string, color: string): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.font = 'bold 44px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, 32, 34);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
