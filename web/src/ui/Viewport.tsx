import { useEffect, useRef, useState } from 'preact/hooks';
import { useStore, useView } from './context';
import { SetLevelDialog } from './dialogs/SetLevelDialog';
import { Cross } from './icons';
import { NavPanel } from './NavPanel';
import { SelectionPanel } from './SelectionPanel';
import { Toasts } from './Toasts';

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software/i;

/** Whether a drag carries files (a .hexdio or .3mf for D38), not text or a link. */
function carriesFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

/**
 * The 3D view (§8.1) with its floating cards: the navigation panel, the selection panel while Select is active,
 * the toasts, a warning when the browser draws in software, and the dashed drop frame while a file is dragged
 * over the window (app/files.ts opens it). Without WebGL it shows the reason in the view's place.
 */
export function Viewport({ viewError }: { viewError: string | null }) {
  const store = useStore();
  const view = useView();
  const host = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [renderer, setRenderer] = useState('');
  const [softwareSeen, setSoftwareSeen] = useState(false);
  const [setLevel, setSetLevel] = useState<number | null>(null);

  useEffect(() => {
    if (!view || !host.current) return;
    const unmount = view.mount(host.current);
    try {
      setRenderer(view.scene.rendererName());
    } catch {
      setRenderer('');
    }
    return unmount;
  }, [view]);

  // The toasts stay below the navigation panel (§8.1: it is always usable): --nav-bottom caps their column.
  useEffect(() => {
    const element = host.current;
    const card = element?.querySelector<HTMLElement>('.nav-card');
    if (!element || !card) return;
    const place = (): void => element.style.setProperty('--nav-bottom', `${card.offsetTop + card.offsetHeight}px`);
    place();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(place);
    observer.observe(card);
    return () => observer.disconnect();
  }, [view]);

  // The drop frame follows file drags over the whole window, where the drop is taken (D38).
  useEffect(() => {
    let depth = 0;
    const enter = (event: DragEvent): void => {
      if (!carriesFiles(event)) return;
      depth++;
      setDragging(true);
    };
    const leave = (event: DragEvent): void => {
      if (!carriesFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const end = (): void => {
      depth = 0;
      setDragging(false);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', end);
    window.addEventListener('dragend', end);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', end);
      window.removeEventListener('dragend', end);
    };
  }, []);

  const software = softwareSeen ? null : (SOFTWARE.exec(renderer)?.[0] ?? null);
  const tool = store.tool.value;

  const openSetLevel = (): void => {
    const project = store.project.value;
    const first = store.selection.values()[0];
    setSetLevel(first === undefined ? 0 : project.level(first));
  };

  return (
    <div ref={host} class={`viewport tool-${tool}${dragging ? ' dragging' : ''}`} data-testid="viewport">
      {view ? (
        <>
          <NavPanel scene={view.scene} />
          <SelectionPanel onSetLevel={openSetLevel} />
        </>
      ) : (
        <div class="no-gl" data-testid="no-gl" role="alert">
          <div>
            <h2>3D view unavailable</h2>
            <p>{viewError ?? 'The 3D view could not start.'}</p>
          </div>
        </div>
      )}
      <Toasts
        extra={
          software ? (
            <div class="card toast warning renderer-card" data-testid="renderer-card">
              <div class="toast-head">
                <strong>Drawing in software</strong>
                <button type="button" class="mini" aria-label="Dismiss" title="Dismiss" onClick={() => setSoftwareSeen(true)}>
                  <Cross />
                </button>
              </div>
              <div class="toast-body">
                <p>The browser renders 3D with {software === 'SwiftShader' ? 'SwiftShader' : software}, without the graphics card, so the view may feel slow. Turn on hardware acceleration in its settings.</p>
              </div>
            </div>
          ) : null
        }
      />
      {dragging ? (
        <div class="drop-hint" data-testid="drop-hint">
          <p>Drop a .hexdio project to open it, or a .3mf to import its colors</p>
        </div>
      ) : null}
      {setLevel !== null ? <SetLevelDialog initial={setLevel} onClose={() => setSetLevel(null)} /> : null}
    </div>
  );
}
