import { useEffect, useMemo } from 'preact/hooks';
import { importFromDisk } from '../app/files';
import { isPrusaLayout } from '../core/io/threemfRead';
import { useStore } from './context';
import { Cross, Download, Palette } from './icons';
import { templateStatus } from './logic';
import { MessageBody } from './MessageBody';

/**
 * The export block, pinned at the foot of the sidebar as the sibling project's: Export STL (the fused, printable
 * solid, made in a worker) and Export 3MF (color), Import colors from 3MF, the template the colored export will
 * reuse (D7, D25), the running export, and the outcome of the last export (D26, D28).
 */
export function ExportBox() {
  const store = useStore();
  void store.colorsRevision.value;
  const busy = store.busy.value;
  const template = store.template.value;
  const last = store.lastExport.value;
  const imported = store.paletteColors.value.some((c) => c.source === 'imported');
  const prusaLayout = useMemo(() => (template ? isPrusaLayout(template.bytes) : false), [template]);
  const status = templateStatus(imported, prusaLayout);
  // A summary shown here needs no toast as well; warnings and errors keep their dialog, as they must be read.
  useEffect(() => {
    if (last?.kind === 'info') store.dismissMessage(last.id);
  }, [last]);
  return (
    <div class="export" data-testid="export-box">
      <h2>Export</h2>
      <div class="export-buttons">
        <button type="button" class="btn primary" data-testid="export-stl" disabled={busy !== null} title="One fused, watertight solid for single-color printing" onClick={() => void store.exportStl()}>
          <Download />
          Export STL
        </button>
        <button type="button" class="btn primary secondary" data-testid="export-3mf" disabled={busy !== null} title="A multi-color 3MF for PrusaSlicer: one part per color, mapped to extruders" onClick={() => void store.export3mf()}>
          <Download />
          Export 3MF (color)
        </button>
      </div>
      <div class="import-row">
        <button type="button" class="btn small" data-testid="import-colors" title="Read the filament colors of a PrusaSlicer 3MF into the palette; its printer setup becomes the 3MF export's template" onClick={() => void importFromDisk(store)}>
          <Palette />
          Import colors from 3MF…
        </button>
      </div>
      {template ? (
        <p class="template-line" data-testid="template-status" title={status.title}>
          Template: <b>{template.fileName}</b>
          {status.unused === null ? null : <span class="muted"> ({status.unused})</span>}
        </p>
      ) : null}
      {busy ? (
        <p class="export-note busy" data-testid="export-busy" role="status">
          <span class="spinner" />
          {busy}
        </p>
      ) : last ? (
        <div class={`export-note ${last.kind === 'info' ? 'done' : last.kind}`} data-testid="export-summary" role="status">
          <div class="export-note-head">
            <strong>{last.title}</strong>
            <button type="button" class="mini" aria-label="Hide the export summary" title="Hide" onClick={() => (store.lastExport.value = null)}>
              <Cross />
            </button>
          </div>
          <MessageBody lines={last.lines} />
        </div>
      ) : null}
    </div>
  );
}
