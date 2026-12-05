import { effect } from '@preact/signals';
import { ViewControls } from '../view/controls';
import { ViewScene } from '../view/scene';
import { StlExportClient } from '../workers/exportClient';
import { type SaveBytes, saveBytes } from './download';
import { Store, type StoreDeps } from './store';
import { StrokeInput } from './strokes';
import { type RecordedDownload, installTestHooks } from './testHooks';
import { bindView } from './viewBinding';

export interface BootOptions {
  /** Install `window.__hdc` (?test=1), keep frames readable, record downloads, and offer no New Project dialog. */
  readonly test?: boolean;
  /** Overrides for the store's dependencies. */
  readonly deps?: StoreDeps;
}

/** The viewport, made before the UI so the UI can place its canvas; null where WebGL could not start. */
export interface ViewHandle {
  readonly canvas: HTMLCanvasElement;
  readonly scene: ViewScene;
  /**
   * Puts the canvas into `host` (which should be `position: relative` and sized by the layout), wires the mouse
   * scheme and the strokes, and returns the function that takes it out again.
   */
  mount(host: HTMLElement): () => void;
  /** The mounted controls, or null while not mounted. */
  readonly controls: ViewControls | null;
}

export interface AppRuntime {
  readonly store: Store;
  readonly view: ViewHandle | null;
  /** Why the 3D view could not start (§8.1: the window still opens and says so), or null. */
  readonly viewError: string | null;
}

/**
 * Starts the app: the store (with the STL worker client and browser storage), the 3D view if WebGL works, the
 * bindings between them, the document title and theme, the unload guard and autosave flush (D30), and the launch
 * restore or New Project offer. The UI then renders against `store` and mounts `view`, and installs the shortcuts
 * and drag-and-drop opening (D33, D38), which pause while one of its modals is open.
 */
export function bootApp(options: BootOptions = {}): AppRuntime {
  const test = options.test ?? false;
  const downloads: RecordedDownload[] = [];
  const save: SaveBytes = test
    ? (fileName, bytes, mime = 'application/octet-stream') => {
        downloads.push({ fileName, mime, bytes: bytes.slice() });
        saveBytes(fileName, bytes, mime);
      }
    : saveBytes;
  const store = new Store({ exporter: new StlExportClient(), save, ...options.deps });

  effect(() => {
    document.title = store.windowTitle.value;
  });
  effect(() => {
    document.documentElement.dataset.theme = store.theme.value;
  });

  let view: ViewHandle | null = null;
  let viewError: string | null = null;
  const canvas = document.createElement('canvas');
  canvas.className = 'viewport-canvas';
  try {
    const scene = new ViewScene(canvas, { preserveDrawingBuffer: test });
    bindView(store, scene);
    let controls: ViewControls | null = null;
    view = {
      canvas,
      scene,
      get controls() {
        return controls;
      },
      mount(host) {
        host.append(canvas);
        const input = new StrokeInput(store, {
          projectCentroids: () => scene.projectCentroids(),
          showBand: (x0, y0, x1, y1) => controls?.band.show(x0, y0, x1, y1),
          hideBand: () => controls?.band.hide(),
        });
        controls = new ViewControls(canvas, host, scene, input);
        scene.resize();
        return () => {
          controls?.dispose();
          controls = null;
          canvas.remove();
        };
      },
    };
  } catch (error) {
    // The renderer's own message may end in a period already.
    const why = (error instanceof Error ? error.message : String(error)).replace(/\.+$/, '');
    viewError = `The 3D view could not start: ${why}. Editing in the viewport needs WebGL; files can still be opened, saved and exported.`;
  }

  window.addEventListener('beforeunload', (e) => {
    store.flushAutosave();
    if (store.dirty.value) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  window.addEventListener('pagehide', () => store.flushAutosave());

  store.start({ offerNewProject: !test });
  if (test) installTestHooks(store, view?.scene ?? null, downloads);
  return { store, view, viewError };
}
