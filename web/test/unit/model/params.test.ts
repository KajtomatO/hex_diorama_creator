// Port of tests/model/test_parameters.py, plus the NaN/Infinity rule (§4.2 [IMPL], PLAN.md D17).
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PARAMETERS,
  PARAM_NAMES,
  type ParamName,
  isParamName,
  makeParameters,
  validateParameters,
  ValidationError,
  withChange,
} from '../../../src/core/model';

describe('Parameters', () => {
  it('defaults match §4.2 (PLAN.md D1)', () => {
    expect(DEFAULT_PARAMETERS).toEqual({
      hex_width_mm: 8.0,
      hex_height_mm: 5.5,
      plate_min_thickness_mm: 2.0,
      groove_width_mm: 0.5,
      groove_depth_mm: 0.4,
    });
    expect(validateParameters(DEFAULT_PARAMETERS)).toBeNull();
    expect(PARAM_NAMES).toEqual(['hex_width_mm', 'hex_height_mm', 'plate_min_thickness_mm', 'groove_width_mm', 'groove_depth_mm']);
  });

  it('is frozen', () => {
    expect(Object.isFrozen(DEFAULT_PARAMETERS)).toBe(true);
    expect(() => {
      (DEFAULT_PARAMETERS as { hex_width_mm: number }).hex_width_mm = 9;
    }).toThrow(TypeError);
    expect(Object.isFrozen(withChange(DEFAULT_PARAMETERS, 'hex_width_mm', 9))).toBe(true);
  });

  for (const field of PARAM_NAMES) {
    for (const bad of [0, -1.0]) {
      it(`rejects ${field} = ${bad}`, () => {
        expect(() => makeParameters({ [field]: bad })).toThrow(ValidationError);
        expect(() => makeParameters({ [field]: bad })).toThrow(field);
        expect(validateParameters({ ...DEFAULT_PARAMETERS, [field]: bad })).toBe(`${field} must be > 0, got ${bad}`);
      });
    }
    for (const bad of [NaN, Infinity, -Infinity]) {
      it(`rejects non-finite ${field} = ${bad}`, () => {
        expect(validateParameters({ ...DEFAULT_PARAMETERS, [field]: bad })).toMatch(new RegExp(`^${field} must be a finite number`));
        expect(() => withChange(DEFAULT_PARAMETERS, field, bad)).toThrow(ValidationError);
      });
    }
  }

  it('rejects a non-number value', () => {
    expect(validateParameters({ ...DEFAULT_PARAMETERS, hex_width_mm: '8' as unknown as number })).toMatch(/hex_width_mm/);
  });

  it('rejects groove_width_mm >= hex_width_mm', () => {
    expect(() => makeParameters({ hex_width_mm: 2.0, groove_width_mm: 2.0 })).toThrow('groove_width_mm');
    expect(() => makeParameters({ hex_width_mm: 2.0, groove_width_mm: 3.0 })).toThrow('groove_width_mm');
    expect(validateParameters({ ...DEFAULT_PARAMETERS, hex_width_mm: 2, groove_width_mm: 2 })).toBe(
      'groove_width_mm must be < hex_width_mm (2 >= 2)',
    );
  });

  it('rejects groove_depth_mm >= plate_min_thickness_mm', () => {
    expect(() => makeParameters({ plate_min_thickness_mm: 0.5, groove_depth_mm: 0.5 })).toThrow('groove_depth_mm');
    expect(() => makeParameters({ plate_min_thickness_mm: 0.5, groove_depth_mm: 1.0 })).toThrow('groove_depth_mm');
    expect(validateParameters({ ...DEFAULT_PARAMETERS, groove_depth_mm: 2 })).toBe(
      'groove_depth_mm must be < plate_min_thickness_mm (2 >= 2)',
    );
  });

  it('withChange returns a validated copy and leaves the original untouched', () => {
    const p = DEFAULT_PARAMETERS;
    const q = withChange(p, 'groove_width_mm', 0.7);
    expect(q.groove_width_mm).toBe(0.7);
    expect(p.groove_width_mm).toBe(0.5);
    expect(q).not.toBe(p);
  });

  it('withChange rejects an invalid combination', () => {
    expect(() => withChange(DEFAULT_PARAMETERS, 'groove_depth_mm', 999)).toThrow(ValidationError);
    expect(DEFAULT_PARAMETERS.groove_depth_mm).toBe(0.4);
  });

  it('withChange rejects an unknown field', () => {
    expect(() => withChange(DEFAULT_PARAMETERS, 'nonexistent_mm', 1.0)).toThrow(/unknown/);
    expect(() => makeParameters({ nonexistent_mm: 1 } as Partial<Record<ParamName, number>>)).toThrow(/unknown/);
    expect(isParamName('hex_width_mm')).toBe(true);
    expect(isParamName('nonexistent_mm')).toBe(false);
  });

  it('withChange drops stray keys of its input', () => {
    const withExtra = { ...DEFAULT_PARAMETERS, extra: 1 };
    expect(Object.keys(withChange(withExtra, 'hex_width_mm', 9)).sort()).toEqual([...PARAM_NAMES].sort());
  });

  it('makeParameters fills missing fields with defaults', () => {
    expect(makeParameters({ hex_width_mm: 10 })).toEqual({ ...DEFAULT_PARAMETERS, hex_width_mm: 10 });
    expect(makeParameters()).toEqual(DEFAULT_PARAMETERS);
  });
});
