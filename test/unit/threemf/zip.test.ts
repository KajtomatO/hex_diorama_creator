// The ZIP layer under 3MF (src/core/io/zip.ts): order-preserving writes, size checks before inflating, and
// errors with a kind the 3MF reader turns into a message (PLAN.md D22).
import { strFromU8, strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { MAX_ENTRY_BYTES, ZipError, crc32, listZip, looksLikeZip, readZip, writeZip } from '../../../src/core/io/zip';
import { makeZip, testFile, unzipAll } from '../../fixtures/threemf/helpers';

function zipError(op: () => unknown): ZipError {
  try {
    op();
  } catch (error) {
    expect(error).toBeInstanceOf(ZipError);
    return error as ZipError;
  }
  throw new Error('expected a ZipError');
}

/** Rewrites the declared uncompressed size of every central-directory record (signature PK\1\2, field at +24). */
function declareSize(bytes: Uint8Array, size: number): Uint8Array {
  const out = bytes.slice();
  const view = new DataView(out.buffer);
  for (let i = 0; i + 46 <= out.length; i++) {
    if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, size, true);
  }
  return out;
}

describe('writeZip', () => {
  it('keeps the given entry order, integer-like names included (zipSync would reorder those)', () => {
    const names = ['b.txt', '10', 'a/x.model', '2', '[Content_Types].xml'];
    const bytes = writeZip(names.map((n) => [n, strToU8(`data of ${n}`)]));
    const entries = unzipAll(bytes);
    expect([...entries.keys()]).toEqual(names);
    for (const n of names) expect(strFromU8(entries.get(n) as Uint8Array)).toBe(`data of ${n}`);
  });

  it('round-trips binary and empty entries, and keeps the first of a repeated name', () => {
    const blob = new Uint8Array(70_000).map((_, i) => (i * 31) % 256);
    const bytes = writeZip([
      ['blob.bin', blob],
      ['empty', new Uint8Array(0)],
      ['blob.bin', new Uint8Array([1])],
    ]);
    const back = readZip(bytes);
    expect([...back.keys()]).toEqual(['blob.bin', 'empty']);
    expect(back.get('blob.bin')).toEqual(blob);
    expect(back.get('empty')).toEqual(new Uint8Array(0));
  });

  it('a fixed mtime gives byte-identical archives', () => {
    const mtime = new Date(2023, 4, 6, 7, 8, 10);
    const a = writeZip([['x', strToU8('hello')]], { mtime });
    const b = writeZip([['x', strToU8('hello')]], { mtime });
    expect(a).toEqual(b);
  });

  it('an empty archive is still a readable ZIP', () => {
    const bytes = writeZip([]);
    expect(looksLikeZip(bytes)).toBe(true);
    expect(listZip(bytes)).toEqual([]);
  });
});

describe('readZip / listZip', () => {
  it('lists entries in archive order without inflating, and reads only the wanted ones', () => {
    const bytes = testFile('mini_test.3mf');
    const names = listZip(bytes).map((e) => e.name);
    expect(names).toEqual([
      '[Content_Types].xml',
      'Metadata/thumbnail.png',
      '_rels/.rels',
      '3D/3dmodel.model',
      'Metadata/Prusa_Slicer_wipe_tower_information.xml',
      'Metadata/Slic3r_PE.config',
      'Metadata/Slic3r_PE_model.config',
      'Metadata/Prusa_Slicer_full_spectrum.json',
    ]);
    const some = readZip(bytes, (n) => n.endsWith('.json'));
    expect([...some.keys()]).toEqual(['Metadata/Prusa_Slicer_full_spectrum.json']);
    expect(readZip(bytes).size).toBe(names.length);
  });

  it('refuses empty input and non-ZIP bytes by kind', () => {
    expect(zipError(() => listZip(new Uint8Array(0))).kind).toBe('empty');
    expect(zipError(() => readZip(strToU8('<model/>'))).kind).toBe('not-zip');
    expect(looksLikeZip(strToU8('PK'))).toBe(false);
  });

  it('a truncated archive is damaged', () => {
    const bytes = makeZip({ a: 'x'.repeat(1000), b: 'y' });
    expect(zipError(() => readZip(bytes.slice(0, bytes.length - 10))).kind).toBe('damaged');
  });

  it('an entry declaring more than MAX_ENTRY_BYTES is refused before inflating', () => {
    const bytes = declareSize(makeZip({ 'big.model': 'x'.repeat(100) }), MAX_ENTRY_BYTES + 1);
    const e = zipError(() => readZip(bytes));
    expect(e.kind).toBe('too-large');
    expect(e.entry).toBe('big.model');
    // Not wanted → not checked, not inflated.
    expect(readZip(bytes, () => false).size).toBe(0);
  });

  it('an implausible compression ratio is damaged', () => {
    const bytes = declareSize(makeZip({ 'a.txt': 'abc' }), 50_000_000);
    expect(zipError(() => readZip(bytes)).kind).toBe('damaged');
  });

  it('an entry inflating to another size than declared is damaged', () => {
    const bytes = declareSize(makeZip({ 'a.txt': 'x'.repeat(5000) }), 4000);
    const e = zipError(() => readZip(bytes));
    expect(e.kind).toBe('damaged');
    expect(e.entry).toBe('a.txt');
  });
});

describe('CRC-32', () => {
  it('crc32 matches the standard check value', () => {
    expect(crc32(strToU8('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });

  it('an entry whose stored data was altered fails its CRC check', () => {
    // Stored (level 0), so flipping a content byte inflates fine and only the CRC can tell. The byte is found
    // inside the stored text: the headers hold a DOS date and time, any byte of which may equal the one sought.
    const text = 'hello world, hello world';
    const bytes = zipSync({ 'a.txt': [strToU8(text), { mtime: new Date(2020, 0, 1) }] }, { level: 0 });
    const at = Buffer.from(bytes).indexOf(text) + text.indexOf('w');
    expect(at).toBeGreaterThan(30); // past the local header
    const broken = bytes.slice();
    broken[at] = 'W'.charCodeAt(0);
    const e = zipError(() => readZip(broken));
    expect(e.kind).toBe('damaged');
    expect(e.message).toMatch(/CRC/);
    expect(readZip(bytes).get('a.txt')).toEqual(strToU8(text));
  });

  it('every entry of both PrusaSlicer files passes', () => {
    expect(readZip(testFile('hex_zestaw_kolorow.3mf')).size).toBe(8);
  });
});
