import { useEffect, useState } from 'preact/hooks';
import { scaleNote } from '../../app/format';
import { rgbToHex } from '../../core/model';
import { useStore } from '../context';
import { CommitNumberField } from '../NumberBox';
import { humanizeMessage, PARAM_FIELDS, SPILL_SPEC } from '../logic';

/** The project's name: typing commits on Enter or focus-out as one undo step (D5); Esc puts the name back. */
function NameField() {
  const store = useStore();
  const name = store.projectName.value;
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => setDraft(null), [name]);
  const commit = (): void => {
    if (draft === null) return;
    setDraft(null);
    if (draft.trim() !== name) store.renameProject(draft);
  };
  return (
    <div class="row name-row">
      <label for="project-name">Name</label>
      <input
        id="project-name"
        class="text"
        type="text"
        data-testid="project-name"
        value={draft ?? name}
        maxLength={200}
        onInput={(e) => setDraft(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setDraft(null);
          }
        }}
        onBlur={commit}
      />
    </div>
  );
}

/**
 * §8.6 Project settings: the name (D5), the five parameters (stepping commits at once; typing on Enter or
 * focus-out; an invalid value shows in red and the field snaps back), the BattleTech scale under the hex width
 * (live while typing), the fixed grid size, and the groove color with its spill depth (D4).
 */
export function ProjectSection() {
  const store = useStore();
  void store.paramsRevision.value;
  void store.colorsRevision.value;
  const params = store.params.value;
  const [widthDraft, setWidthDraft] = useState<number | null>(null);
  const grooveOn = store.grooveColorEnabled.value;
  const project = store.project.value;
  const groove = project.palette.rgbOf(store.grooveRef.value);
  const grooveColor = project.palette.find(project.palette.resolveId(store.grooveRef.value));
  // §8.6: a red message goes once the project is replaced or any parameter change is applied (settings_panel.py).
  const resetKey = `${store.projectRevision.value}:${store.paramsRevision.value}`;

  return (
    <div class="project">
      <NameField />
      {PARAM_FIELDS.map((field) => (
        <div class="row param" key={field.name} data-param={field.name} title={field.title}>
          <label for={`param-${field.name}`}>
            {field.label}
            <span class="unit">mm</span>
          </label>
          <CommitNumberField
            id={`param-${field.name}`}
            testid={`param-${field.name}`}
            label={field.label}
            unit="mm"
            value={params[field.name]}
            spec={field.spec}
            commit={(v) => {
              const refused = store.setParameter(field.name, v);
              return refused === null ? null : humanizeMessage(refused);
            }}
            onDraft={field.name === 'hex_width_mm' ? setWidthDraft : undefined}
            resetKey={resetKey}
          />
          {field.name === 'hex_width_mm' ? (
            <p class="hint scale" data-testid="scale-note">
              {scaleNote(widthDraft ?? params.hex_width_mm)}
            </p>
          ) : null}
        </div>
      ))}
      <div class="row">
        <span class="label">Grid</span>
        <span class="value" data-testid="grid-size" title="The grid size is fixed when the project is created (File → New Project…).">
          {store.gridText.value}
        </span>
      </div>

      <h3>Groove color</h3>
      <div class="row flag">
        <label for="groove-color-on" title="Color the grooves between hexes with the groove color. Off: each groove takes its hex's top color.">
          Color the grooves
        </label>
        <span class="flag-value">
          <input id="groove-color-on" type="checkbox" data-testid="groove-color-enabled" checked={grooveOn} onChange={(e) => store.setGrooveColorEnabled(e.currentTarget.checked)} />
          <span class="groove-swatch" title="The groove color; change it with Colors → Groove → selected">
            <i class="swatch" style={{ background: rgbToHex(groove) }} />
            {grooveColor?.name || rgbToHex(groove)}
          </span>
        </span>
      </div>
      <div class="row param" title="How far the groove color runs down each hex's outer wall below the groove floor. 0 keeps it in the groove.">
        <label for="groove-depth">
          Spill depth
          <span class="unit">mm</span>
        </label>
        <CommitNumberField
          id="groove-depth"
          testid="groove-color-depth"
          label="Spill depth"
          unit="mm"
          value={store.grooveColorDepthMm.value}
          spec={SPILL_SPEC}
          disabled={!grooveOn}
          commit={(v) => store.setGrooveColorDepth(v)}
          resetKey={resetKey}
        />
      </div>
    </div>
  );
}
