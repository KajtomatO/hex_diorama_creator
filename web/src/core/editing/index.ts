/** The editing engine's public API (DESIGN.md §6): import from here rather than from the individual files. */
export { grooveRefForPaletteClick, refForPaletteClick, validActiveRef } from './activeColor';
export {
  AddColor,
  AdjustLevels,
  ChangeParameter,
  MoveColor,
  PaintFaceRef,
  PaintWallRef,
  RemoveColor,
  RenameColor,
  RenameProject,
  SetColorImport,
  SetColorRgb,
  SetGrooveColorDepth,
  SetGrooveColorEnabled,
  SetGrooveRef,
  SetLevels,
} from './commands';
export {
  type EditContext,
  SET_LEVEL_MAX,
  SET_LEVEL_MIN,
  lowerSelection,
  paintSelection,
  raiseSelection,
  setSelectionLevel,
} from './groupOps';
export { type Command, UndoStack } from './history';
export { type ImportMergeResult, mergeImportedColors } from './importMerge';
export {
  DRAG_THRESHOLD_PX,
  type HexIds,
  type ProjectedPoint,
  type ScreenPoint,
  Selection,
  boxSelect,
  isDrag,
} from './selection';
export { type StrokeButton, StrokeController, type StrokeOptions, type StrokeRelease, type StrokeTool } from './stroke';
