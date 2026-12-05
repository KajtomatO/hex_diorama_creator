/** How long a saved file's object URL lives. A browser that asks where to save keeps reading it until then. */
export const REVOKE_MS = 10_000;

/** What the store calls to hand a file to the user; tests and the test hooks pass their own. */
export type SaveBytes = (fileName: string, bytes: Uint8Array, mime?: string) => void;

/**
 * Saves bytes through a Blob and a temporary anchor (PLAN.md D29, D38). The File System Access API is not used:
 * it needs a secure context, which plain http on a LAN address is not, and Firefox lacks it.
 */
export function saveBytes(fileName: string, bytes: Uint8Array, mime = 'application/octet-stream'): void {
  // The Blob copies; only a view into a buffer it cannot take (a SharedArrayBuffer) needs a copy first.
  const part = bytes.buffer instanceof ArrayBuffer ? (bytes as Uint8Array<ArrayBuffer>) : new Uint8Array(bytes);
  const url = URL.createObjectURL(new Blob([part], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_MS);
}

/** Characters Windows refuses in a file name, and control characters, which the user's browser may run there. */
const UNSAFE = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;

/**
 * A download name from a project or file name: "Castle Hill" and ".stl" give "Castle Hill.stl"; a name that
 * already ends in the extension keeps it once; unsafe characters become an underscore; nothing left gives
 * "Untitled".
 */
export function downloadName(name: string, extension: string): string {
  let stem = name.replace(UNSAFE, '_').trim();
  if (stem.toLowerCase().endsWith(extension.toLowerCase())) stem = stem.slice(0, -extension.length).trim();
  // A leading dot would hide the file on Unix-like systems.
  stem = stem.replace(/^\.+/, '').trim();
  return `${stem || 'Untitled'}${extension}`;
}

/** A file name without its last extension: "castle.hexdio" gives "castle". */
export function fileStem(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}
