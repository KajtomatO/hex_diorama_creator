import { rgbToHex } from '../../core/model';
import { useStore } from '../context';
import { Brush, RaiseLower, SelectBox } from '../icons';
import { TOOLS } from '../logic';

const ICONS = { raise: <RaiseLower />, paint: <Brush />, select: <SelectBox /> } as const;

/**
 * §8.4: the three tools, one pressed, each with a tooltip on what the mouse does; "Paint walls" switches the paint
 * target (W). Under them, what painting uses now: the active color and its target.
 */
export function ToolsSection() {
  const store = useStore();
  const tool = store.tool.value;
  const walls = store.paintWalls.value;
  void store.colorsRevision.value;
  const palette = store.project.value.palette;
  const active = palette.find(store.activeColorId.value) ?? palette.defaultColor();
  return (
    <div class="tools">
      <div class="segmented tool-switch" role="group" aria-label="Tool">
        {TOOLS.map((info) => (
          <button key={info.tool} type="button" data-testid={`tool-${info.tool}`} aria-pressed={tool === info.tool} title={info.title} onClick={() => store.setTool(info.tool)}>
            {ICONS[info.tool]}
            <span>{info.label}</span>
          </button>
        ))}
      </div>
      <div class="tool-options">
        <label class="check" title="Paint the walls of the hexes instead of their tops (W). Right-click clears the walls, so they follow the top again.">
          <input type="checkbox" data-testid="paint-walls" checked={walls} onChange={(event) => store.setPaintWalls(event.currentTarget.checked)} />
          Paint walls
        </label>
        <span class="active-paint" data-testid="active-paint" title="What Paint and Paint Selection use: pick another color in Colors.">
          <i class="swatch" style={{ background: rgbToHex(active.rgb) }} />
          {active.name || rgbToHex(active.rgb)}
          <span class="muted">{walls ? ' · walls' : ' · tops'}</span>
        </span>
      </div>
    </div>
  );
}
