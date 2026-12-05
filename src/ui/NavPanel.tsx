import { useState } from 'preact/hooks';
import type { ViewScene } from '../view/scene';
import { Chevron, Fit, TurnArrow } from './icons';
import { MOUSE_LEGEND } from './logic';

/**
 * §8.1 the navigation panel, always over the viewport's top-right: the view presets (Top / Iso / Front / Fit),
 * the four 90° steps in a cross around Fit (§7.3: relative to the camera), and the mouse legend, which folds.
 */
export function NavPanel({ scene }: { scene: ViewScene }) {
  const [legend, setLegend] = useState(true);
  const presets: readonly [string, string, () => void, string][] = [
    ['Top', 'view-top', () => scene.viewTop(), 'Look straight down'],
    ['Iso', 'view-iso', () => scene.viewIso(), 'Look from the front-right corner, above'],
    ['Front', 'view-front', () => scene.viewFront(), 'Look from the front'],
  ];
  return (
    <div class="card nav-card" data-testid="nav-panel" role="toolbar" aria-label="View">
      <div class="nav-head">
        <h2>View</h2>
      </div>
      <div class="segmented presets">
        {presets.map(([label, testid, run, title]) => (
          <button key={testid} type="button" data-testid={testid} title={title} onClick={run}>
            {label}
          </button>
        ))}
      </div>
      <div class="nav-cross">
        <button type="button" class="mini up" data-testid="tilt-up" aria-label="Tilt up 90°" title="Tilt up 90°: the camera goes over the model" onClick={() => scene.tiltUp()}>
          <TurnArrow to="up" />
        </button>
        <button type="button" class="mini left" data-testid="rotate-left" aria-label="Rotate left 90°" title="Rotate left 90°" onClick={() => scene.rotateLeft()}>
          <TurnArrow to="left" />
        </button>
        <button type="button" class="mini fit" data-testid="zoom-fit" aria-label="Zoom to fit" title="Zoom to fit the whole model" onClick={() => scene.zoomToFit()}>
          <Fit />
        </button>
        <button type="button" class="mini right" data-testid="rotate-right" aria-label="Rotate right 90°" title="Rotate right 90°" onClick={() => scene.rotateRight()}>
          <TurnArrow to="right" />
        </button>
        <button type="button" class="mini down" data-testid="tilt-down" aria-label="Tilt down 90°" title="Tilt down 90°: the camera goes under the model" onClick={() => scene.tiltDown()}>
          <TurnArrow to="down" />
        </button>
      </div>
      <button type="button" class="legend-toggle" data-testid="mouse-legend-toggle" aria-expanded={legend} onClick={() => setLegend(!legend)}>
        <span class="fold">
          <Chevron />
        </span>
        Mouse
      </button>
      {legend ? (
        <dl class="legend" data-testid="mouse-legend">
          {MOUSE_LEGEND.map(([input, action]) => (
            <div key={input}>
              <dt>{input}</dt>
              <dd>{action}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}
