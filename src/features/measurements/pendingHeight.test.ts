import { describe, it, expect } from 'vitest';
import { isOpenContour, isPartialRect, isToMeasure, missingHeight, withHeight } from './pendingHeight.ts';
import type { SurfacePayload } from '@/api/types.ts';

const rect = (values: Record<string, number>): SurfacePayload => ({
  unit: 'M', segments: [{ shape: 'rect', mode: 'd', values }], openings: [],
});

describe('pendingHeight — a wall the sketch gave a length but no height', () => {
  it('is a single rect with its length and no height', () => {
    expect(missingHeight({ type: 'SURFACE', payload: rect({ a: 4.2 }) })).toBe(true);
    expect(missingHeight({ type: 'SURFACE', payload: rect({ a: 4.2, b: 0 }) })).toBe(true);
  });

  it('is not a measured wall, an empty one, a non-rect or another type', () => {
    expect(missingHeight({ type: 'SURFACE', payload: rect({ a: 4.2, b: 2.7 }) })).toBe(false);
    expect(missingHeight({ type: 'SURFACE', payload: rect({}) })).toBe(false);
    expect(missingHeight({ type: 'SURFACE', payload: { unit: 'M', segments: [{ shape: 'tri', mode: 'bh', values: { b: 4 } }], openings: [] } })).toBe(false);
    expect(missingHeight({ type: 'PARTITION', payload: { height: 0, width: 3, depth: 0.1, faces: { left: true, right: true, end: false, top: false } } })).toBe(false);
  });

  it('takes the height into the rect and keeps everything else', () => {
    const p = withHeight({ ...rect({ a: 4.2 }), openings: [{ w: 1.5, h: 1.4, n: 1 }] }, 2.7);
    expect(p.segments[0].values).toEqual({ a: 4.2, b: 2.7 });
    expect(p.openings).toHaveLength(1);
  });

  it('a saved element with no area is still to measure', () => {
    expect(isToMeasure({ result: 0 })).toBe(true);
    expect(isToMeasure({ result: 11.34 })).toBe(false);
  });
});

describe('isOpenContour — a sketch contour saved to be finished in «Заміри»', () => {
  it('is a single «poly» plane; a rectangle or another type is not', () => {
    const poly = { unit: 'M' as const, openings: [], segments: [{ shape: 'poly' as const, mode: 'RDLU', values: { s1: 4, s2: 3, s3: 4.4, s4: 3 } }] };
    expect(isOpenContour({ type: 'SURFACE', payload: poly })).toBe(true);
    expect(isOpenContour({ type: 'SURFACE', payload: rect({ a: 4, b: 3 }) })).toBe(false);
  });
});

describe('isPartialRect — a wall with one of its two sizes', () => {
  it('a length without a height, or a height without a length; not both, not neither', () => {
    expect(isPartialRect({ type: 'SURFACE', payload: rect({ a: 4.2 }) })).toBe(true);
    expect(isPartialRect({ type: 'SURFACE', payload: rect({ a: 0, b: 2.7 }) })).toBe(true);
    expect(isPartialRect({ type: 'SURFACE', payload: rect({ a: 4.2, b: 2.7 }) })).toBe(false);
    expect(isPartialRect({ type: 'SURFACE', payload: rect({}) })).toBe(false);
  });
});

