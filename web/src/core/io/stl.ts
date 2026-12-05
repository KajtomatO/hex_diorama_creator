/**
 * Binary STL (DESIGN.md §10): an 80-byte header, a little-endian uint32 triangle count, then 50 bytes per triangle
 * (normal, three vertices as float32 x, y, z, and a zero uint16 attribute). Millimetres, Z up, no color.
 */

/** Bytes a binary STL of `triangles` triangles takes. */
export function stlByteLength(triangles: number): number {
  return 84 + 50 * triangles;
}

const DEFAULT_HEADER = 'Hex Diorama Creator binary STL, millimetres, Z up';

/**
 * Writes an indexed mesh (positions x, y, z interleaved; 3 indices per triangle) as binary STL. Each facet normal is
 * computed in double precision from the winding; a zero-area triangle gets (0, 0, 0). The header never starts with
 * "solid", so no reader mistakes the file for ASCII STL.
 */
export function writeBinaryStl(positions: ArrayLike<number>, triangles: ArrayLike<number>, header: string = DEFAULT_HEADER): ArrayBuffer {
  const count = Math.floor(triangles.length / 3);
  const buffer = new ArrayBuffer(stlByteLength(count));
  const view = new DataView(buffer);
  let text = header.slice(0, 80);
  if (/^\s*solid/i.test(text)) text = `STL ${text}`.slice(0, 80);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    view.setUint8(i, code < 128 ? code : 63); // ASCII only; anything else becomes '?'
  }
  view.setUint32(80, count, true);
  let o = 84;
  for (let t = 0; t < count; t++) {
    const a = 3 * triangles[3 * t];
    const b = 3 * triangles[3 * t + 1];
    const c = 3 * triangles[3 * t + 2];
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len > 0) {
      nx /= len;
      ny /= len;
      nz /= len;
    } else {
      nx = ny = nz = 0;
    }
    view.setFloat32(o, nx, true);
    view.setFloat32(o + 4, ny, true);
    view.setFloat32(o + 8, nz, true);
    o += 12;
    for (const v of [a, b, c]) {
      view.setFloat32(o, positions[v], true);
      view.setFloat32(o + 4, positions[v + 1], true);
      view.setFloat32(o + 8, positions[v + 2], true);
      o += 12;
    }
    view.setUint16(o, 0, true);
    o += 2;
  }
  return buffer;
}

/** A binary STL read back as a triangle soup: 9 position floats and 3 normal floats per triangle. */
export interface StlMesh {
  readonly header: string;
  readonly triangleCount: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** `0, 1, 2, …`: the soup as an indexed mesh, for checks that take one. */
  readonly triangles: Uint32Array;
}

/** Reads a binary STL. Throws when the size does not match the triangle count it declares. */
export function readBinaryStl(data: ArrayBuffer | Uint8Array): StlMesh {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.byteLength < 84) throw new Error(`not a binary STL: ${bytes.byteLength} bytes is shorter than the 84-byte header`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(80, true);
  if (bytes.byteLength !== stlByteLength(count)) {
    throw new Error(`not a binary STL: ${count} triangles need ${stlByteLength(count)} bytes, the file has ${bytes.byteLength}`);
  }
  let header = '';
  for (let i = 0; i < 80 && bytes[i] !== 0; i++) header += String.fromCharCode(bytes[i]);
  const positions = new Float32Array(9 * count);
  const normals = new Float32Array(3 * count);
  const triangles = new Uint32Array(3 * count);
  let o = 84;
  for (let t = 0; t < count; t++) {
    for (let i = 0; i < 3; i++) normals[3 * t + i] = view.getFloat32(o + 4 * i, true);
    o += 12;
    for (let i = 0; i < 9; i++) positions[9 * t + i] = view.getFloat32(o + 4 * i, true);
    o += 38; // 36 bytes of vertices and the 2-byte attribute
  }
  for (let i = 0; i < triangles.length; i++) triangles[i] = i;
  return { header: header.trimEnd(), triangleCount: count, positions, normals, triangles };
}
