import { describe, it, expect } from 'vitest';
import {
  MARKUP_COLORS,
  type MarkupColor,
  type MarkupLayer,
  type PlaneItem,
  type RouteItem,
  isConvexQuad,
  openingOnPlane,
  orderCorners,
  parseLayer,
  planeFrame,
  planeFrames,
  planeGrid,
  routeLength,
  routeTotals,
  storedVersion,
} from './markupModel.ts';
import { aim } from './markupAim.ts';
import { guessKind, readSurface } from './toMeasurements.ts';
import { editorReducer, initialState, type EditorAction, type EditorState } from './editorState.ts';
import { buildScene, hitTest } from './markupScene.ts';

/**
 * «Еталон стіни» (owner, 2026-12-12, after ImageMeter's Perspective Reference): a 4 m × 2,5 m wall shot at
 * an angle — its far (right) side is shorter on the photo than its near (left) one.
 */
const wall: PlaneItem = {
  id: 'w', kind: 'plane', color: 'green', widthMm: 4000, heightMm: 2500,
  pts: [{ x: 100, y: 100 }, { x: 900, y: 250 }, { x: 900, y: 650 }, { x: 100, y: 800 }],
};
const layer = (items: MarkupLayer['items']): MarkupLayer => ({ v: 2, w: 1000, h: 900, unit: 'cm', items });
const route = (pts: { x: number; y: number }[]): RouteItem =>
  ({ id: 'r', kind: 'route', type: 'sockets', pts, mm: null, source: 'manual', color: 'yellow' });

describe('the wall read as if square-on', () => {
  it('its corners map to the wall\'s own corners in millimetres, and back', () => {
    const f = planeFrame(wall)!;
    const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
      expect(a.x).toBeCloseTo(b.x, 3);
      expect(a.y).toBeCloseTo(b.y, 3);
    };
    near(f.toWall(wall.pts[0]), { x: 0, y: 0 });
    near(f.toWall(wall.pts[1]), { x: 4000, y: 0 });
    near(f.toWall(wall.pts[2]), { x: 4000, y: 2500 });
    near(f.toWall(wall.pts[3]), { x: 0, y: 2500 });
    near(f.toPhoto(f.toWall({ x: 420, y: 377 })), { x: 420, y: 377 });
  });

  it('the far side is as long as the near one on the wall, though shorter on the photo', () => {
    const f = planeFrame(wall)!;
    expect(f.pathMm([wall.pts[3], wall.pts[0]])).toBeCloseTo(2500, 3); // near side: 700 px
    expect(f.pathMm([wall.pts[1], wall.pts[2]])).toBeCloseTo(2500, 3); // far side: 400 px
  });

  it('is no frame until both sizes are typed and the corners can be a rectangle', () => {
    expect(planeFrame({ ...wall, widthMm: null })).toBeNull();
    const bent = { ...wall, pts: [wall.pts[0], { x: 300, y: 400 }, wall.pts[2], wall.pts[3]] };
    expect(isConvexQuad(bent.pts)).toBe(false);
    expect(planeFrame(bent)).toBeNull();
  });

  it('corners tapped in any order go round from the top-left', () => {
    const shuffled = [wall.pts[2], wall.pts[0], wall.pts[3], wall.pts[1]];
    expect(orderCorners(shuffled)).toEqual(wall.pts);
  });

  it('its grid steps in round centimetres, about ten lines across', () => {
    const lines = planeGrid(planeFrame(wall)!);
    // 4000 × 2500 at 500 mm: 7 across + 4 down.
    expect(lines).toHaveLength(11);
  });
});

describe('a route on the wall is measured on the wall', () => {
  it('along the far side it is 2,5 m — not the photo scale\'s guess', () => {
    const r = route([{ x: 890, y: 260 }, { x: 890, y: 640 }]);
    const len = routeLength(r, 10, planeFrames(layer([wall, r])))!;
    expect(len.estimated).toBe(true);
    expect(len.mm).toBeGreaterThan(2300);
    expect(len.mm).toBeLessThan(2500);
    expect(routeLength(r, 10)!.mm).toBe(3800); // without the reference: 380 px × 10
  });

  it('a route leaving the wall keeps the photo\'s scale; his own figure wins over both', () => {
    const off = route([{ x: 500, y: 400 }, { x: 990, y: 880 }]);
    expect(routeLength(off, 2, planeFrames(layer([wall, off])))!.mm).toBe(Math.round(Math.hypot(490, 480) * 2));
    expect(routeLength({ ...off, mm: 1234 }, 2, planeFrames(layer([wall])))).toEqual({ mm: 1234, estimated: false });
  });

  it('the legend sums it the same way', () => {
    const r = route([{ x: 890, y: 260 }, { x: 890, y: 640 }]);
    const t = routeTotals(layer([wall, r])).get('sockets')!;
    expect(t.mm).toBe(routeLength(r, null, planeFrames(layer([wall])))!.mm);
  });
});

describe('«Рівно» on the wall follows the wall', () => {
  it('a level leg runs along the wall\'s level, slanting on the photo', () => {
    const l = layer([wall]);
    const start = { x: 100, y: 250 }; // high on the near side: the wall's level slants down to the right
    const a = aim(l, [start], { x: 880, y: 270 }, 30, { straight: true, corner: true });
    const f = planeFrame(wall)!;
    expect(f.toWall(a.p).y).toBeCloseTo(f.toWall(start).y, 3);
    expect(a.p.y).not.toBeCloseTo(start.y, 0); // not screen-level: the wall's level slants
  });

  it("a leg that overshoots the wall's edge by a finger still runs level on the wall it started on", () => {
    const l = layer([wall]);
    const start = { x: 100, y: 250 };
    const a = aim(l, [start], { x: 940, y: 300 }, 30, { straight: true, corner: true }); // 40 px past the far side
    const f = planeFrame(wall)!;
    expect(f.toWall(a.p).y).toBeCloseTo(f.toWall(start).y, 3);
  });
});

describe('the reference as an element', () => {
  const run = (s: EditorState, ...as: EditorAction[]) => as.reduce(editorReducer, s);
  const corner = (x: number, y: number, id = 'w1'): EditorAction => ({ type: 'routeAdd', p: { x, y }, tolerance: 20, id });

  it('four corners at the crosshair place it, ordered, and ask for its size; «↶» takes a corner back', () => {
    let s = run(initialState(layer([]), false), { type: 'setTool', tool: 'plane' });
    s = run(s, corner(900, 650), corner(100, 100), corner(100, 800));
    expect(s.route).toHaveLength(3);
    s = run(s, { type: 'undo' });
    expect(s.route).toHaveLength(2);
    s = run(s, corner(100, 800), corner(900, 250));
    const placed = s.layer.items[0] as PlaneItem;
    expect(placed.kind).toBe('plane');
    expect(placed.pts).toEqual(wall.pts);
    expect(s.panel).toEqual({ kind: 'plane', id: 'w1' });
    expect(s.route).toBeNull();
    s = run(s, { type: 'setPlane', id: 'w1', widthMm: 4000, heightMm: 2500 });
    expect(s.layer.items[0]).toMatchObject({ widthMm: 4000, heightMm: 2500 });
  });

  it('its corners drag one at a time, one undo step', () => {
    let s = initialState(layer([wall]), false);
    s = run(s, { type: 'dragStart', id: 'w' }, { type: 'drag', id: 'w', part: 1, p: { x: 880, y: 240 } },
      { type: 'drag', id: 'w', part: 1, p: { x: 870, y: 230 } });
    expect((s.layer.items[0] as PlaneItem).pts[1]).toEqual({ x: 870, y: 230 });
    s = run(s, { type: 'undo' });
    expect((s.layer.items[0] as PlaneItem).pts[1]).toEqual(wall.pts[1]);
  });

  it('is picked by its side or its size plate — never by its inside, where routes and points are', () => {
    const l = layer([wall]);
    expect(hitTest(l, { x: 500, y: 176 }, 20)).toEqual({ id: 'w', part: 'body' }); // the top side, at its plate
    expect(hitTest(l, { x: 500, y: 450 }, 20)).toBeNull(); // the middle of the wall
  });

  it('is drawn with its size, «?» until typed, «⚠» when the corners cannot be a rectangle', () => {
    const labels = { colors: Object.fromEntries(MARKUP_COLORS.map((c) => [c, c])) as Record<MarkupColor, string>,
      pointCount: () => '', routeType: () => '', missing: '?' };
    const plates = (it: PlaneItem) => buildScene({ ...layer([it]), unit: 'm' }, { labels })
      .filter((o) => o.op === 'plate').map((o) => (o as { text: string }).text);
    expect(plates(wall)).toEqual(['4 × 2,5']);
    expect(plates({ ...wall, widthMm: null })).toEqual(['? × 2,5']);
    expect(plates({ ...wall, pts: [wall.pts[0], { x: 300, y: 400 }, wall.pts[2], wall.pts[3]] })).toEqual(['⚠']);
  });
});

describe('stored as 3 only when it holds a reference', () => {
  it('so a phone still on the previous app keeps editing every other photo', () => {
    expect(storedVersion(layer([]))).toBe(2);
    expect(storedVersion(layer([wall]))).toBe(3);
    expect(storedVersion({ v: 4, items: [] })).toBe(4); // a newer app's layer keeps its own
    const back = parseLayer(JSON.parse(JSON.stringify({ ...layer([wall]), v: 3 })))!;
    expect(back.items[0]).toEqual(wall);
    expect(back.v).toBe(3);
  });

  it('a malformed reference is dropped, not drawn wrong', () => {
    const bad = { ...wall, pts: wall.pts.slice(0, 3) };
    expect(parseLayer({ ...layer([bad]), v: 3 })!.items).toEqual([]);
  });
});

describe('openings and «В обміри» read the reference (2026-12-12)', () => {
  // A square-on 4 × 2,5 m wall, 1 px = 5 mm, so the sizes are easy to check.
  const flat: PlaneItem = { ...wall, pts: [{ x: 100, y: 100 }, { x: 900, y: 100 }, { x: 900, y: 600 }, { x: 100, y: 600 }] };
  const door = { id: 'o', kind: 'opening', a: { x: 200, y: 200 }, b: { x: 380, y: 600 }, widthMm: null, heightMm: null, count: 1, color: 'green' } as const;

  it('an opening on the wall is offered its size from it, to 10 mm', () => {
    expect(openingOnPlane(door, planeFrames(layer([flat])))).toEqual({ w: 900, h: 2000 });
  });

  it('on the angled wall it is the same door: the near and far sides agree', () => {
    const f = planeFrame(wall)!;
    const at = (x: number, y: number) => f.toPhoto({ x, y });
    // A 900 × 2000 door 500 mm from the left, drawn as the screen rectangle round its photo corners.
    const c = [at(500, 500), at(1400, 500), at(1400, 2500), at(500, 2500)];
    const onAngle = { ...door, a: { x: Math.min(...c.map((q) => q.x)), y: Math.min(...c.map((q) => q.y)) },
      b: { x: Math.max(...c.map((q) => q.x)), y: Math.max(...c.map((q) => q.y)) } };
    const got = openingOnPlane(onAngle, planeFrames(layer([wall])))!;
    expect(got.w).toBeGreaterThan(800); // a screen rectangle round a slanted door is a little larger
    expect(got.w).toBeLessThan(1100);
    expect(got.h).toBeGreaterThan(1900);
    expect(got.h).toBeLessThan(2300);
  });

  it('off every reference, or on one with no size, nothing is offered', () => {
    expect(openingOnPlane(door, [])).toBeNull();
    expect(openingOnPlane(door, planeFrames(layer([{ ...flat, heightMm: null }])))).toBeNull();
  });

  it('«В обміри»: a wall with no typed size takes the reference\'s; a typed one wins', () => {
    expect(guessKind(layer([flat]))).toBe('wall');
    expect(readSurface(layer([flat]), 'wall')).toMatchObject({ a: 4000, b: 2500 });
    const typedWidth = { id: 'd', kind: 'dim', a: { x: 100, y: 650 }, b: { x: 900, y: 650 }, mm: 3950, source: 'manual', color: 'green' } as const;
    expect(readSurface(layer([flat, typedWidth]), 'wall')).toMatchObject({ a: 3950, b: 2500 });
    expect(readSurface(layer([typedWidth]), 'wall')).toMatchObject({ a: 3950, b: null }); // no reference: as before
  });
});
