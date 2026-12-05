/** The domain model's public API (DESIGN.md §4): import from here rather than from the individual files. */
export { type Cell, type CellsArg, MAX_GRID_DIM, cellOf, hexId, isSingleCell, normalizeCellIds, normalizeCells } from './cells';
export { ValidationError } from './errors';
export type { ChangeEvent, ChangeKind, ChangeListener } from './events';
export {
  type ColorSource,
  DEFAULT_REF,
  INHERIT_REF,
  MAX_COLOR_ID,
  Palette,
  type PaletteColor,
  type RGB,
  type ReadonlyPalette,
  STARTING_PALETTE,
  makeColor,
  normRgb,
  parseHexColor,
  rgbToHex,
  sameRgb,
} from './palette';
export {
  DEFAULT_PARAMETERS,
  PARAM_NAMES,
  type ParamName,
  type Parameters,
  isParamName,
  makeParameters,
  validateParameters,
  withChange,
} from './params';
export {
  type CreateProjectOptions,
  DEFAULT_GROOVE_COLOR_DEPTH_MM,
  DEFAULT_PROJECT_NAME,
  Project,
  type ProjectSnapshot,
  type ProjectState,
  type RemovedColor,
  type RestoredRefs,
  validateGrid,
} from './project';
