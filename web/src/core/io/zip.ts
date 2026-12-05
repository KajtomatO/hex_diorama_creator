/**
 * The ZIP container under 3MF (DESIGN.md §11), over fflate. Pure: bytes in, bytes out.
 *
 * Reading refuses an entry whose declared size is implausible before inflating it, because fflate allocates what
 * the central directory declares; an entry that inflates to another size than declared, or whose CRC-32 differs
 * from the directory's (fflate checks neither: it cuts an entry at its declared size), is damaged. Writing keeps
 * the entry order it is given (fflate's `zipSync` takes an object, whose integer-like keys would be reordered).
 */
import { Zip, ZipDeflate, strFromU8, unzipSync } from 'fflate';

/** Largest entry this app inflates. A 50×50 PrusaSlicer project is a few MB; this leaves room for far bigger templates. */
export const MAX_ENTRY_BYTES = 512 * 1024 * 1024;

/** DEFLATE cannot expand by more than about 1032:1, so a larger declared ratio means a damaged or hostile archive. */
const MAX_RATIO = 1100;

/** Why an archive could not be read; the caller turns it into a message for the user. */
export type ZipErrorKind = 'empty' | 'not-zip' | 'damaged' | 'too-large';

export class ZipError extends Error {
  constructor(
    readonly kind: ZipErrorKind,
    message: string,
    /** The entry concerned, when there is one. */
    readonly entry?: string,
  ) {
    super(message);
    this.name = 'ZipError';
  }
}

/** One entry of the central directory, before inflating anything. */
export interface ZipEntryInfo {
  readonly name: string;
  /** Compressed size. */
  readonly size: number;
  /** Declared uncompressed size. */
  readonly originalSize: number;
}

/** Whether the bytes start like a ZIP archive: a local file header, or the end record of an empty archive. */
export function looksLikeZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && ((bytes[2] === 3 && bytes[3] === 4) || (bytes[2] === 5 && bytes[3] === 6));
}

/** The entries of an archive in archive order, inflating nothing. Throws {@link ZipError}. */
export function listZip(bytes: Uint8Array): ZipEntryInfo[] {
  checkMagic(bytes);
  const entries: ZipEntryInfo[] = [];
  try {
    unzipSync(bytes, {
      filter: (f) => {
        entries.push({ name: f.name, size: f.size, originalSize: f.originalSize });
        return false;
      },
    });
  } catch (error) {
    throw damaged(error);
  }
  return entries;
}

/**
 * Inflates the entries `want` accepts (all when omitted). The map iterates in archive order. Throws
 * {@link ZipError} for anything that is not a well-formed archive of plausible size.
 */
export function readZip(bytes: Uint8Array, want: (name: string) => boolean = () => true): Map<string, Uint8Array> {
  checkMagic(bytes);
  const order: string[] = [];
  const declared = new Map<string, number>();
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        if (!want(f.name)) return false;
        if (f.originalSize > MAX_ENTRY_BYTES) {
          throw new ZipError('too-large', `${f.name} unpacks to ${megabytes(f.originalSize)}, more than the ${megabytes(MAX_ENTRY_BYTES)} this app reads`, f.name);
        }
        if (f.size > bytes.length || f.originalSize > f.size * MAX_RATIO + 1024) {
          throw new ZipError('damaged', `${f.name} declares ${f.originalSize} bytes from ${f.size} packed, which no ZIP can hold`, f.name);
        }
        if (!declared.has(f.name)) order.push(f.name);
        declared.set(f.name, f.originalSize);
        return true;
      },
    });
  } catch (error) {
    if (error instanceof ZipError) throw error;
    throw damaged(error);
  }
  const crcs = centralCrcs(bytes);
  const out = new Map<string, Uint8Array>();
  for (const name of order) {
    const data = files[name];
    // fflate cuts an entry at its declared size, or leaves a short one in a buffer of that size.
    if (data === undefined || data.length !== declared.get(name)) {
      throw new ZipError('damaged', `${name} does not unpack to the ${declared.get(name)} bytes the archive declares`, name);
    }
    const crc = crcs.get(name);
    if (crc !== undefined && crc32(data) !== crc) throw new ZipError('damaged', `${name} fails its CRC check`, name);
    out.set(name, data);
  }
  return out;
}

/**
 * CRC-32 of each entry as the central directory records it, by name (the first record of a repeated name, as
 * fflate keeps). Empty when the directory cannot be walked here (ZIP64), in which case nothing is checked.
 */
function centralCrcs(bytes: Uint8Array): Map<string, number> {
  const crcs = new Map<string, number>();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return crcs;
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  if (count === 0xffff || p === 0xffffffff) return crcs;
  for (let k = 0; k < count && p + 46 <= bytes.length; k++) {
    if (view.getUint32(p, true) !== 0x02014b50) return new Map();
    const flags = view.getUint16(p + 8, true);
    const crc = view.getUint32(p + 16, true);
    const nameLength = view.getUint16(p + 28, true);
    const skip = nameLength + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
    // Names are UTF-8 when flag bit 11 is set and CP437/latin1 otherwise, as fflate decodes them.
    const name = strFromU8(bytes.subarray(p + 46, p + 46 + nameLength), (flags & 0x800) === 0);
    if (!crcs.has(name)) crcs.set(name, crc);
    p += 46 + skip;
  }
  return crcs;
}

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** The ZIP / PNG CRC-32 (polynomial 0xEDB88320). */
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface WriteZipOptions {
  /** Modification time stored on every entry (default: now). Fix it for byte-identical output. */
  readonly mtime?: Date;
  /** DEFLATE level 0–9 (default 6). */
  readonly level?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
}

/** Writes a DEFLATE archive holding `entries` in the given order. A repeated name keeps its first occurrence. */
export function writeZip(entries: Iterable<readonly [string, Uint8Array]>, options: WriteZipOptions = {}): Uint8Array {
  const chunks: Uint8Array[] = [];
  const state: { failure: Error | null } = { failure: null };
  const zip = new Zip((error, chunk) => {
    if (error) state.failure = error;
    else chunks.push(chunk);
  });
  const mtime = options.mtime ?? new Date();
  const seen = new Set<string>();
  for (const [name, data] of entries) {
    if (seen.has(name)) continue;
    seen.add(name);
    const file = new ZipDeflate(name, { level: options.level ?? 6 });
    file.mtime = mtime;
    zip.add(file);
    // ZipDeflate is synchronous: the archive callback has received this entry's bytes when push returns.
    file.push(data, true);
  }
  zip.end();
  if (state.failure !== null) throw state.failure;
  let length = 0;
  for (const c of chunks) length += c.length;
  const out = new Uint8Array(length);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function checkMagic(bytes: Uint8Array): void {
  if (bytes.length === 0) throw new ZipError('empty', 'the file is empty');
  if (!looksLikeZip(bytes)) throw new ZipError('not-zip', 'the file is not a ZIP archive');
}

function damaged(error: unknown): ZipError {
  return new ZipError('damaged', error instanceof Error ? error.message : String(error));
}

function megabytes(bytes: number): string {
  return `${Math.ceil(bytes / (1024 * 1024))} MB`;
}
