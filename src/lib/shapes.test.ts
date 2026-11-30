import { describe, it, expect } from 'vitest';
import {
  buildPlane,
  planeAreaM2,
  planeFromLegacy,
  planesAreaM2,
  shoelace,
  toDraft,
  toPlane,
  type Plane,
} from './shapes.ts';

const plane = (shape: Plane['shape'], mode: string, values: Record<string, number>): Plane => ({
  shape,
  mode,
  values,
});

describe('shoelace', () => {
  it('measures a unit square', () => {
    expect(shoelace([[0, 0], [1, 0], [1, 1], [0, 1]])).toBe(1);
  });

  it('is orientation-independent (clockwise = counter-clockwise)', () => {
    const cw = shoelace([[0, 1], [1, 1], [1, 0], [0, 0]]);
    expect(cw).toBe(shoelace([[0, 0], [1, 0], [1, 1], [0, 1]]));
  });
});

describe('rectangle', () => {
  it('area = a × b (the Excel 5.31 × 3.69 case, in metres)', () => {
    expect(planeAreaM2(plane('rect', 'd', { a: 5.31, b: 3.69 }), 'M')).toBe(19.594);
  });

  it('a legacy {l, w} segment reads back as the same rectangle', () => {
    expect(planeAreaM2(planeFromLegacy(5.31, 3.69), 'M')).toBe(19.594);
  });

  it('needs both sides to be a figure', () => {
    expect(buildPlane(plane('rect', 'd', { a: 5, b: 0 })).ok).toBe(false);
    expect(planeAreaM2(plane('rect', 'd', { a: 5, b: 0 }), 'M')).toBe(0);
  });
});

describe('planes sum', () => {
  it('sums several planes (the two-segment Excel case)', () => {
    // 2.71×3.44 + 3.69×4.14 = 9.322 + 15.277
    expect(
      planesAreaM2(
        [plane('rect', 'd', { a: 2.71, b: 3.44 }), plane('rect', 'd', { a: 3.69, b: 4.14 })],
        'M',
      ),
    ).toBe(24.599);
  });

  it('rounds once at the end, not per plane (the backend clamps once)', () => {
    // Two planes of 0.0005 m² each: rounding per plane would give 0.001+0.001 = 0.002.
    const p = plane('rect', 'd', { a: 0.001, b: 0.5 });
    expect(planesAreaM2([p, p], 'M')).toBe(0.001);
  });

  it('mixes shapes — a mansard ceiling is 2 rectangles + a triangle', () => {
    const total = planesAreaM2(
      [
        plane('rect', 'd', { a: 2, b: 3 }),
        plane('rect', 'd', { a: 2, b: 3 }),
        plane('tri', 'bh', { b: 4, h: 1.5 }),
      ],
      'M',
    );
    expect(total).toBe(15); // 6 + 6 + 3
  });
});

describe('units', () => {
  it('converts cm² to m² (300 × 250 cm = 7.5 m²)', () => {
    expect(planeAreaM2(plane('rect', 'd', { a: 300, b: 250 }), 'CM')).toBe(7.5);
  });

  it('converts mm² to m² (1000 × 2000 mm = 2 m²)', () => {
    expect(planeAreaM2(plane('rect', 'd', { a: 1000, b: 2000 }), 'MM')).toBe(2);
  });
});

describe('trapezoid', () => {
  it('area = (a + b) / 2 × h', () => {
    // (180 + 300) / 2 × 200 = 48000 cm² = 4.8 m²
    expect(planeAreaM2(plane('trap', 'd', { a: 180, b: 300, h: 200 }), 'CM')).toBe(4.8);
  });

  it('notes that equal sides make it a rectangle', () => {
    expect(buildPlane(plane('trap', 'd', { a: 200, b: 200, h: 100 })).noteKey).toBe(
      'shape.note.trapIsRect',
    );
  });

  it('draws a dashed height with the h tag', () => {
    expect(buildPlane(plane('trap', 'd', { a: 180, b: 300, h: 200 })).height?.tag).toBe('h');
  });
});

describe('mansard', () => {
  it('symmetric: area = a × (b + h) / 2', () => {
    // 300 × (150 + 260) / 2 = 61500 cm² = 6.15 m²
    expect(planeAreaM2(plane('attic', 'sym', { a: 300, b: 150, h: 260 }), 'CM')).toBe(6.15);
  });

  it('asymmetric: trapezoid + triangle', () => {
    // 62250 cm² = 6.225 m²
    expect(planeAreaM2(plane('attic', 'asym', { a: 300, b: 120, c: 190, h: 260 }), 'CM')).toBe(
      6.225,
    );
  });

  it('rejects an apex below the wall', () => {
    const built = buildPlane(plane('attic', 'sym', { a: 300, b: 200, h: 150 }));
    expect(built.ok).toBe(false);
    expect(built.warnKey).toBe('shape.warn.apexBelowWall');
  });

  it('allows a flat top (h = b)', () => {
    expect(buildPlane(plane('attic', 'sym', { a: 300, b: 150, h: 150 })).ok).toBe(true);
  });
});

describe('triangle', () => {
  it('base + height: area = b × h / 2', () => {
    // 300 × 200 / 2 = 30000 cm² = 3 m²
    expect(planeAreaM2(plane('tri', 'bh', { b: 300, h: 200 }), 'CM')).toBe(3);
  });

  it('three sides: the 3-4-5 triangle has area 6', () => {
    expect(planeAreaM2(plane('tri', 'sss', { a: 3, b: 4, c: 5 }), 'M')).toBe(6);
  });

  it('three sides: warns when the triangle inequality fails', () => {
    const built = buildPlane(plane('tri', 'sss', { a: 1, b: 2, c: 5 }));
    expect(built.ok).toBe(false);
    expect(built.warnKey).toBe('shape.warn.triImpossible');
    expect(built.area).toBe(0);
  });

  it('three sides: stays silent until all three are entered', () => {
    expect(buildPlane(plane('tri', 'sss', { a: 3, b: 0, c: 0 })).warnKey).toBeUndefined();
  });
});

describe('cut corner', () => {
  it('area = a × b − (a−c)(b−d) / 2', () => {
    // 88×88 − 40.8×40.8/2 = 7744 − 832.32 = 6911.68 cm² = 0.691 m²
    expect(planeAreaM2(plane('cut', 'd', { a: 88, b: 88, c: 47.2, d: 47.2 }), 'CM')).toBe(0.691);
  });

  it('reports the slope to cross-check with a tape', () => {
    const built = buildPlane(plane('cut', 'd', { a: 88, b: 88, c: 47.2, d: 47.2 }));
    expect(built.diag).toBeCloseTo(57.7, 1); // hypot(40.8, 40.8)
  });

  it('rejects a top side longer than the bottom', () => {
    const built = buildPlane(plane('cut', 'd', { a: 50, b: 88, c: 60, d: 40 }));
    expect(built.ok).toBe(false);
    expect(built.warnKey).toBe('shape.warn.cutTopLonger');
  });

  it('rejects a right side longer than the left', () => {
    expect(buildPlane(plane('cut', 'd', { a: 88, b: 50, c: 40, d: 60 })).warnKey).toBe(
      'shape.warn.cutRightLonger',
    );
  });
});

describe('toDraft mode normalisation', () => {
  it('an empty/unknown stored mode becomes the variant default (no «shape.direct..hint» keys)', () => {
    expect(toDraft({ shape: 'direct', mode: '', values: { s: 30 } }).mode).toBe('d');
    expect(toDraft({ shape: 'rect', mode: 'nope', values: {} }).mode).toBe('d');
  });
});

describe('lshape', () => {
  it('area = A·B − a·b, and the perimeter is the bounding rectangle\'s', () => {
    // 5×4 with a 1.5×2 corner cut: 20 − 3 = 17
    const built = buildPlane(plane('lshape', 'd', { A: 500, B: 400, a: 150, b: 200 }));
    expect(built.ok).toBe(true);
    expect(built.area).toBe(170000); // cm² → 17 m²
    // The cut removes segments a and b from the outline and adds two identical ones
    // inside, so walls/skirting are computed on 2(A+B) — same as a plain rectangle.
    const perimeter = built.pts.reduce((s, p, i) => {
      const q = built.pts[(i + 1) % built.pts.length];
      return s + Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]);
    }, 0);
    expect(perimeter).toBe(2 * (500 + 400));
  });

  it('rejects a cut bigger than the room', () => {
    expect(buildPlane(plane('lshape', 'd', { A: 500, B: 400, a: 600, b: 200 })).ok).toBe(false);
  });

  it('prints every letter on a side exactly as long as that field', () => {
    // «a» and «b» were swapped on the drawing: the step's width carried «b», its depth «a».
    const values = { A: 950, B: 600, a: 90, b: 280 };
    const built = buildPlane(plane('lshape', 'd', values));
    for (const e of built.edges) {
      const [p, q] = [built.pts[e.i], built.pts[e.j]];
      expect(Math.hypot(q[0] - p[0], q[1] - p[1]), e.tag).toBeCloseTo(values[e.tag as keyof typeof values]);
    }
  });
});

describe('direct', () => {
  it('returns the entered area EXACTLY (no sqrt round-trip drift)', () => {
    const built = buildPlane(plane('direct', 'd', { s: 30.33 }));
    expect(built.ok).toBe(true);
    expect(built.area).toBe(30.33);
  });

  it('zero/negative area is not a figure', () => {
    expect(buildPlane(plane('direct', 'd', { s: 0 })).ok).toBe(false);
  });
});

describe('drafts', () => {
  it('parses comma decimals and treats blanks/garbage as zero', () => {
    expect(toPlane({ shape: 'rect', mode: 'd', values: { a: '5,31', b: '3.69' } }).values).toEqual({
      a: 5.31,
      b: 3.69,
    });
    expect(toPlane({ shape: 'rect', mode: 'd', values: { a: '', b: 'abc' } }).values).toEqual({
      a: 0,
      b: 0,
    });
  });
});

describe('poly — a contour walked side by side (mirrors Shapes.poly)', () => {
  const poly = (mode: string, sides: number[]) => ({
    shape: 'poly' as const, mode, values: Object.fromEntries(sides.map((v, i) => [`s${i + 1}`, v])),
  });

  it('walks the sides and shoelaces the area — the server test\'s 11 m²', () => {
    const b = buildPlane(poly('RDLDLU', [4, 2, 1, 1, 3, 3]));
    expect(b.ok).toBe(true);
    expect(b.area).toBeCloseTo(11, 6);
    expect(b.perimeter).toBe(14);
    expect(b.edges).toHaveLength(6);
  });

  it('scales by the unit like every shape', () => {
    expect(planeAreaM2(poly('RDLU', [420, 360, 420, 360]), 'CM')).toBe(15.12);
  });

  it('a walk that does not come back is refused and says by how much; a tape rounding is not', () => {
    const open = buildPlane(poly('RDLDLU', [4.5, 2, 1, 1, 3, 3]));
    expect(open.ok).toBe(false);
    expect(open.warnKey).toBe('shape.warn.polyOpen');
    expect(open.gap).toBeCloseTo(0.5, 6);
    expect(buildPlane(poly('RDLDLU', [4.03, 2, 1, 1, 3, 3])).ok).toBe(true);
  });

  it('an unmeasured side is not yet a figure, and says nothing about closing', () => {
    const b = buildPlane(poly('RDLU', [4, 0, 4, 3]));
    expect(b.ok).toBe(false);
    expect(b.warnKey).toBeUndefined();
  });

  it('keeps its walk through the draft round trip, a bad walk falls back to a rectangle', () => {
    expect(toDraft(poly('RDLDLU', [4, 2, 1, 1, 3, 3])).mode).toBe('RDLDLU');
    expect(toDraft({ shape: 'poly', mode: 'XYZ', values: {} }).mode).toBe('RDLU');
  });
});
