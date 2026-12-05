/**
 * One color read from a slicer 3MF (DESIGN.md §11.3). Shared by the pure reader (threemfRead.ts) and the
 * palette merge (editing/importMerge.ts), so neither imports the other.
 */
export interface ImportedColor {
  /** 0–255 each. */
  rgb: readonly [number, number, number];
  /** "Extruder 3", "Virtual 7", "Filament 2". */
  name: string;
  /** Position in the slicer's own list (holes kept, PLAN.md D23); extruder = slot + 1. */
  slot: number;
}
