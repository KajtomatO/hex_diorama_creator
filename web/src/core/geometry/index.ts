/** Geometry (DESIGN.md §5): hex math, per-hex solids, the display mesh, the export union and its check. */
export { type Bounds, boundsOf, sizeOf } from './bounds';
export { DisplayMesh, type DisplayUpdate, type ExpandedColorOptions, triangleHex } from './displayMesh';
export { GeometryError } from './errors';
export { type ExportMesh, type ExportSolids, buildExportSolids, dropToPlate, exportSolid, unionExport } from './exportMesh';
export {
  type HexHeights,
  type HexMetrics,
  allCellCenters,
  capZ,
  cellCenter,
  centeringOffset,
  grooveFloorZ,
  hexCornerOffsets,
  hexHeights,
  hexMetrics,
  insetRadius,
} from './hexmath';
export { type MeshReport, checkMesh, isPrintable, meshDiagnostics, signedVolume, weldByPosition } from './meshCheck';
export {
  CAP_TRIANGLE_COUNT,
  type ColorSlot,
  type CornerRings,
  DISPLAY_RING,
  DISPLAY_TRIANGLES,
  DISPLAY_TRIANGLE_SLOT,
  DISPLAY_TRIS_PER_HEX,
  DISPLAY_VERTS_PER_HEX,
  EXPANDED_VERTS_PER_HEX,
  EXPORT_RING,
  EXPORT_TRIANGLES,
  EXPORT_TRIS_PER_HEX,
  EXPORT_VERTS_PER_HEX,
  type IndexedSolid,
  SLOT_FACE,
  SLOT_GROOVE,
  SLOT_WALL,
  cornerRings,
  singleHexSolid,
  writeDisplayHex,
  writeExportHex,
} from './solids';
export { type DisplaySource, type GeometrySource, checkGeometrySource } from './source';
