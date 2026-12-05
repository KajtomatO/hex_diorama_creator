import { useState } from 'preact/hooks';
import { LAUNCH_GRID } from '../../app/store';
import { DEFAULT_PARAMETERS, DEFAULT_PROJECT_NAME, type ParamName } from '../../core/model';
import { useStore } from '../context';
import { NumberBox } from '../NumberBox';
import { formatNumber, GRID_SPEC, humanizeMessage, type NumberSpec, PARAM_FIELDS, parseNumberEntry } from '../logic';
import { Dialog, DialogButtons } from './Dialog';

type FieldName = 'cols' | 'rows' | ParamName;

const GRID_FIELDS: readonly { name: 'cols' | 'rows'; label: string }[] = [
  { name: 'cols', label: 'Columns' },
  { name: 'rows', label: 'Rows' },
];

function initialTexts(): Record<FieldName, string> {
  const texts = { cols: String(LAUNCH_GRID), rows: String(LAUNCH_GRID) } as Record<FieldName, string>;
  for (const f of PARAM_FIELDS) texts[f.name] = formatNumber(DEFAULT_PARAMETERS[f.name], f.spec.decimals);
  return texts;
}

/**
 * §8.3 New Project: name ("Untitled" when blank), columns and rows (1–50, default 8 × 8, fixed after creation) and
 * the five parameters (0.01–1000 mm, 2 decimals, the model's defaults). Every field is checked on Create; the
 * messages show inline and the dialog stays open. Cancel keeps the project on screen (on launch: the default one).
 */
export function NewProjectDialog() {
  const store = useStore();
  const [name, setName] = useState(DEFAULT_PROJECT_NAME);
  const [texts, setTexts] = useState(initialTexts);
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [error, setError] = useState<string | null>(null);

  const setText = (field: FieldName, text: string): void => {
    setTexts((t) => ({ ...t, [field]: text }));
    setErrors((e) => ({ ...e, [field]: undefined }));
    setError(null);
  };

  const submit = (): void => {
    const values: Partial<Record<FieldName, number>> = {};
    const found: Partial<Record<FieldName, string>> = {};
    const check = (field: FieldName, spec: NumberSpec): void => {
      const parsed = parseNumberEntry(texts[field], spec);
      if ('error' in parsed) found[field] = parsed.error;
      else values[field] = parsed.value;
    };
    for (const f of GRID_FIELDS) check(f.name, GRID_SPEC);
    for (const f of PARAM_FIELDS) check(f.name, f.spec);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setError('Correct the fields marked in red.');
      return;
    }
    const params: Partial<Record<ParamName, number>> = {};
    for (const f of PARAM_FIELDS) params[f.name] = values[f.name]!;
    const refused = store.submitNewProject({ name, cols: values.cols!, rows: values.rows!, params });
    setError(refused === null ? null : humanizeMessage(refused));
  };

  const numberRow = (field: FieldName, label: string, spec: NumberSpec, unit?: string, title?: string) => (
    <div class="form-row" key={field} title={title}>
      <label for={`np-${field}`}>{label}</label>
      <NumberBox
        id={`np-${field}`}
        testid={`new-${field}`}
        label={label}
        unit={unit}
        spec={spec}
        text={texts[field]}
        invalid={errors[field] !== undefined}
        onText={(t) => setText(field, t)}
        onStep={(v) => setText(field, formatNumber(v, spec.decimals))}
      />
      {errors[field] ? (
        <p class="note error" data-testid={`new-${field}-error`}>
          {errors[field]}
        </p>
      ) : null}
    </div>
  );

  return (
    <Dialog title="New Project" testid="new-project-dialog" onCancel={() => store.cancelNewProjectDialog()} onSubmit={submit} wide>
      <div class="form-row name-row">
        <label for="np-name">Name</label>
        <input id="np-name" class="text" type="text" data-testid="new-name" data-autofocus value={name} placeholder={DEFAULT_PROJECT_NAME} onInput={(e) => setName(e.currentTarget.value)} />
      </div>
      <div class="form-columns">
        <fieldset class="form-group">
          <legend>
            Grid <span class="muted">fixed after creation</span>
          </legend>
          {GRID_FIELDS.map((f) => numberRow(f.name, f.label, GRID_SPEC, undefined, `${f.label}: 1 to 50. The grid cannot be resized later.`))}
          <p class="hint">Hexes in flat-top columns; up to 50 × 50.</p>
        </fieldset>
        <fieldset class="form-group">
          <legend>
            Parameters <span class="muted">mm, editable later</span>
          </legend>
          {PARAM_FIELDS.map((f) => numberRow(f.name, f.label, f.spec, 'mm', f.title))}
        </fieldset>
      </div>
      {error ? (
        <p class="note error" role="alert" data-testid="new-project-error">
          {error}
        </p>
      ) : null}
      <DialogButtons>
        <button type="button" class="btn" data-testid="new-project-cancel" onClick={() => store.cancelNewProjectDialog()}>
          Cancel
        </button>
        <button type="submit" class="btn primary" data-testid="new-project-ok">
          Create
        </button>
      </DialogButtons>
    </Dialog>
  );
}
