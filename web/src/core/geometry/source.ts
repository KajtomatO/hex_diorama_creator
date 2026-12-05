import { type Parameters, type RGB, ValidationError, validateGrid, validateParameters } from '../model';

/**
 * What the export geometry reads from a project: the grid, the parameters and the levels (hex-id order). A
 * {@link Project} satisfies it, and so does the plain data the export worker receives.
 */
export interface GeometrySource {
  readonly cols: number;
  readonly rows: number;
  readonly params: Parameters;
  readonly levels: ArrayLike<number>;
}

/** What the display mesh reads in addition: the groove spill depth and the resolved colors (§4.4). A Project fits. */
export interface DisplaySource extends GeometrySource {
  readonly grooveColorDepthMm: number;
  faceRgb(hexId: number): RGB;
  wallRgb(hexId: number): RGB;
  grooveRgb(hexId: number): RGB;
}

/**
 * Checks a source that did not come from a {@link Project} (the worker's message): grid, parameters, and one safe,
 * non-negative integer level per hex. Throws ValidationError, so a malformed request fails with a clear message
 * instead of producing a mesh of NaNs.
 */
export function checkGeometrySource(src: GeometrySource): void {
  validateGrid(src.cols, src.rows);
  const problem = validateParameters(src.params);
  if (problem !== null) throw new ValidationError(problem);
  const n = src.cols * src.rows;
  if (src.levels === null || typeof src.levels !== 'object' || src.levels.length !== n) {
    throw new ValidationError(`levels must have ${n} entries (cols × rows)`);
  }
  for (let i = 0; i < n; i++) {
    const v = src.levels[i];
    if (!Number.isSafeInteger(v) || v < 0) throw new ValidationError(`level of hex ${i} must be a safe integer >= 0, got ${String(v)}`);
  }
}
