import { ValidationError } from './errors';

/**
 * The physical parameters of a diorama, all in millimetres (DESIGN.md §4.2). Field names are the file format's
 * (snake_case), so the file reader and writer map them one to one. A set is immutable: changing a field builds and
 * validates a whole new set ({@link withChange}).
 */
export interface Parameters {
  /** Flat-to-flat width of a hex. */
  readonly hex_width_mm: number;
  /** Rise per level. */
  readonly hex_height_mm: number;
  /** Solid thickness under a level-0 hex. */
  readonly plate_min_thickness_mm: number;
  /** Width of the channel between two equal-level hexes. */
  readonly groove_width_mm: number;
  /** How far the channel cuts below the hex's own top. */
  readonly groove_depth_mm: number;
}

export type ParamName = keyof Parameters;

/** Every parameter name, in the order the file and the settings panel list them. */
export const PARAM_NAMES: readonly ParamName[] = Object.freeze([
  'hex_width_mm',
  'hex_height_mm',
  'plate_min_thickness_mm',
  'groove_width_mm',
  'groove_depth_mm',
] as const);

/** §4.2 defaults (PLAN.md D1 keeps them all, plate 2.0 mm). */
export const DEFAULT_PARAMETERS: Parameters = Object.freeze({
  hex_width_mm: 8.0,
  hex_height_mm: 5.5,
  plate_min_thickness_mm: 2.0,
  groove_width_mm: 0.5,
  groove_depth_mm: 0.4,
});

export function isParamName(name: string): name is ParamName {
  return (PARAM_NAMES as readonly string[]).includes(name);
}

/**
 * The first §4.2 rule `p` breaks, as a message naming the field, or null when the set is valid. Unlike the Python
 * check, NaN and ±Infinity are rejected too (§4.2 [IMPL], PLAN.md D17).
 */
export function validateParameters(p: Parameters): string | null {
  for (const name of PARAM_NAMES) {
    const value: unknown = p[name];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return `${name} must be a finite number > 0, got ${String(value)}`;
    }
    if (value <= 0) return `${name} must be > 0, got ${value}`;
  }
  if (p.groove_width_mm >= p.hex_width_mm) {
    return `groove_width_mm must be < hex_width_mm (${p.groove_width_mm} >= ${p.hex_width_mm})`;
  }
  if (p.groove_depth_mm >= p.plate_min_thickness_mm) {
    return `groove_depth_mm must be < plate_min_thickness_mm (${p.groove_depth_mm} >= ${p.plate_min_thickness_mm})`;
  }
  return null;
}

/**
 * A validated, frozen parameter set: `values` over the defaults. Unknown names and broken rules throw
 * {@link ValidationError}.
 */
export function makeParameters(values: Partial<Record<ParamName, number>> = {}): Parameters {
  const unknown = Object.keys(values).filter((k) => !isParamName(k));
  if (unknown.length > 0) throw new ValidationError(`unknown parameter(s): ${unknown.sort().join(', ')}`);
  const p: Parameters = Object.freeze({ ...DEFAULT_PARAMETERS, ...values });
  const problem = validateParameters(p);
  if (problem !== null) throw new ValidationError(problem);
  return p;
}

/**
 * A new frozen set with `name` replaced by `value`, validated as a whole. `p` itself never changes, so a rejected
 * value leaves the caller's set as it was.
 */
export function withChange(p: Parameters, name: string, value: number): Parameters {
  if (!isParamName(name)) throw new ValidationError(`unknown parameter: ${name}`);
  const next: Parameters = Object.freeze({ ...pick(p), [name]: value });
  const problem = validateParameters(next);
  if (problem !== null) throw new ValidationError(problem);
  return next;
}

/** Only the five parameter fields, so stray keys on an input object never ride along into a new set. */
function pick(p: Parameters): Parameters {
  return {
    hex_width_mm: p.hex_width_mm,
    hex_height_mm: p.hex_height_mm,
    plate_min_thickness_mm: p.plate_min_thickness_mm,
    groove_width_mm: p.groove_width_mm,
    groove_depth_mm: p.groove_depth_mm,
  };
}
