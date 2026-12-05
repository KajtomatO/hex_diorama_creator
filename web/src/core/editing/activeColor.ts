import { DEFAULT_REF, type ReadonlyPalette } from '../model';

/**
 * The reference a click on palette row `colorId` stands for (§6.2): `DEFAULT_REF` for the color at position 0,
 * so the hexes painted with it keep tracking whatever color is the default; the id itself otherwise.
 */
export function refForPaletteClick(project: { readonly palette: ReadonlyPalette }, colorId: number): number {
  return project.palette.indexOf(colorId) === 0 ? DEFAULT_REF : colorId;
}

/** "Groove → selected" (§8.5) stores the color the same way as painting does. */
export function grooveRefForPaletteClick(project: { readonly palette: ReadonlyPalette }, colorId: number): number {
  return refForPaletteClick(project, colorId);
}

/** The active color after a palette change: `DEFAULT_REF` once its color is gone (§6.2), otherwise unchanged. */
export function validActiveRef(project: { readonly palette: ReadonlyPalette }, ref: number): number {
  return ref === DEFAULT_REF || project.palette.contains(ref) ? ref : DEFAULT_REF;
}
