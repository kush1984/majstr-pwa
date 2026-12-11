import { describe, it, expect } from 'vitest';
import { editorReducer, initialState, type EditorAction, type EditorState } from './editorState.ts';
import {
  type DimensionItem,
  type MarkupLayer,
  type RouteItem,
  MARKUP_VERSION,
  emptyLayer,
  formatMetres,
  mmPerPx,
  parseLayer,
  routeLength,
  routeTotals,
} from './markupModel.ts';
import { buildScene, hitTest, type SceneLabels } from './markupScene.ts';

/** «Траса» — a cable or a pipe as it runs, and its metres per trade (owner, 2026-12-07). */

const labels: SceneLabels = {
  colors: { green: 'Розміри', blue: 'Холодна вода', red: 'Гаряча вода', yellow: 'Електрика', orange: 'Опалення', gray: 'Каналізація', black: 'Інше' },
  pointCount: (type, n) => `${type}: ${n}`,
  routeType: (type) => ({ sockets: 'Кабель розеток', cold: 'Холодна вода' } as Record<string, string>)[type] ?? type,
  missing: '?',
};
const layer = (over: Partial<MarkupLayer> = {}): MarkupLayer => ({ ...emptyLayer(2000, 1500), ...over });
const dim = (id: string, px: number, mm: number | null): DimensionItem =>
  ({ id, kind: 'dim', a: { x: 0, y: 10 }, b: { x: px, y: 10 }, mm, source: 'manual', color: 'green' });
const route = (id: string, pts: [number, number][], over: Partial<RouteItem> = {}): RouteItem =>
  ({ id, kind: 'route', type: 'sockets', pts: pts.map(([x, y]) => ({ x, y })), mm: null, source: 'manual', color: 'yellow', ...over });

const run = (s: EditorState, ...actions: EditorAction[]) => actions.reduce(editorReducer, s);
const tap = (x: number, y: number, id = `n${x}-${y}`): EditorAction => ({ type: 'tap', p: { x, y }, tolerance: 30, id });
/** A route corner placed at the crosshair (redesign 2026-12-09: corners come from the button, not a tap). */
const corner = (x: number, y: number): EditorAction => ({ type: 'routeAdd', p: { x, y }, tolerance: 30 });
const routeTool = (l: MarkupLayer = emptyLayer(2000, 1500)) =>
  run(initialState(l, false), { type: 'setTool', tool: 'route' });

describe('the scale of the photo', () => {
  it('comes from the typed dimensions — the median, so one far wall does not drag the rest', () => {
    expect(mmPerPx(layer())).toBeNull();
    expect(mmPerPx(layer({ items: [dim('a', 500, null)] }))).toBeNull();
    expect(mmPerPx(layer({ items: [dim('a', 500, 2500)] }))).toBe(5);
    expect(mmPerPx(layer({ items: [dim('a', 500, 2500), dim('b', 100, 600), dim('c', 1000, 4000)] }))).toBe(5);
  });

  it('a dimension a few pixels long says nothing about the scale', () => {
    expect(mmPerPx(layer({ items: [dim('a', 5, 2500)] }))).toBeNull();
  });
});

describe('a route\'s length', () => {
  const r = route('r', [[0, 0], [300, 0], [300, 400]]); // 700 px along its corners

  it('is estimated from the photo — never silently a typed one', () => {
    expect(routeLength(r, 10)).toEqual({ mm: 7000, estimated: true });
    expect(routeLength(r, null)).toBeNull();
  });

  it('his own figure wins over the estimate, and the meter\'s is kept as the meter\'s', () => {
    expect(routeLength({ ...r, mm: 7450 }, 10)).toEqual({ mm: 7450, estimated: false });
    const parsed = parseLayer({ ...layer(), items: [{ ...r, mm: 7450, source: 'laser' }] });
    expect(parsed?.items[0]).toMatchObject({ kind: 'route', mm: 7450, source: 'laser' });
  });

  it('reads in metres whatever unit the dimensions use', () => {
    expect(formatMetres(7450)).toBe('7,5 м');
    expect(formatMetres(18600)).toBe('18,6 м');
  });

  it('a route of one corner, or with a broken corner, is not drawn', () => {
    const parsed = parseLayer({ ...layer(), items: [
      route('one', [[0, 0]]),
      { ...route('bad', [[0, 0], [1, 1]]), pts: [{ x: 0, y: 0 }, { x: 'x' }] },
      route('ok', [[0, 0], [1, 1]]),
    ] });
    expect(parsed?.items.map((i) => i.id)).toEqual(['ok']);
  });
});

describe('metres per route type', () => {
  it('sums each type\'s routes; one with no length yet is counted as unknown', () => {
    const l = layer({ items: [
      dim('d', 500, 2500), // 5 mm per px
      route('e1', [[0, 0], [1000, 0]]), // 5 m, estimated
      route('e2', [[0, 0], [10, 0]], { mm: 3600 }), // 3,6 m, typed
      route('w1', [[0, 0], [400, 0]], { type: 'cold', color: 'blue', mm: 2000 }),
    ] });
    const totals = routeTotals(l);
    expect(totals.get('sockets')).toEqual({ mm: 8600, estimated: true, routes: 2, unknown: 0, color: 'yellow' });
    expect(totals.get('cold')).toEqual({ mm: 2000, estimated: false, routes: 1, unknown: 0, color: 'blue' });
    const noScale = routeTotals(layer({ items: [route('x', [[0, 0], [100, 0]]), route('y', [[0, 0], [1, 0]], { mm: 1000 })] }));
    expect(noScale.get('sockets')).toEqual({ mm: 1000, estimated: false, routes: 2, unknown: 1, color: 'yellow' });
  });

  it('the legend names each route type with its metres; a colour only routes use is not listed twice', () => {
    const l = layer({ items: [dim('d', 500, 2500), route('e1', [[0, 0], [1000, 0]]), route('e2', [[0, 0], [10, 0]], { mm: 3600 })] });
    const texts = buildScene(l, { labels }).flatMap((o) => (o.op === 'text' ? [o.text] : []));
    expect(texts).toContain('Кабель розеток — ≈ 8,6 м');
    expect(texts).toContain('Розміри');
    expect(texts).not.toContain('Електрика');
  });

  it('a route\'s own plate says «≈» when estimated, «?» when nothing is known', () => {
    const plates = (l: MarkupLayer) => buildScene(l, { labels }).flatMap((o) => (o.op === 'plate' ? [o.text] : []));
    expect(plates(layer({ items: [dim('d', 500, 2500), route('r', [[0, 100], [1000, 100]])] }))).toContain('≈ 5 м');
    expect(plates(layer({ items: [route('r', [[0, 100], [1000, 100]])] }))).toEqual(['?']);
  });

  it('a tap on that plate (half-way along the route) finds the route', () => {
    const l = layer({ items: [route('r', [[0, 100], [1000, 100], [1000, 900]])] });
    expect(hitTest(l, { x: 900, y: 100 }, 30)).toEqual({ id: 'r', part: 'body' });
  });
});

describe('drawing a route', () => {
  it('each «＋» a corner (kept level when close to it); «Завершити» ends it and puts the tool down', () => {
    let s = run(routeTool(), corner(100, 100), corner(900, 108), corner(900, 700));
    expect(s.route).toEqual([{ x: 100, y: 100 }, { x: 900, y: 100 }, { x: 900, y: 700 }]);
    expect(s.layer.items).toHaveLength(0);
    s = run(s, corner(905, 702)); // the same spot again is not a corner
    expect(s.route).toHaveLength(3);
    s = run(s, { type: 'finishRoute', id: 'r1' });
    expect(s.route).toBeNull();
    expect(s.armed).toBe(false);
    expect(s.layer.items[0]).toMatchObject({ id: 'r1', kind: 'route', mm: null, source: 'manual', color: 'yellow' });
    expect((s.layer.items[0] as RouteItem).pts).toHaveLength(3);
  });

  it('a tap on the photo while laying a route adds nothing', () => {
    const s = run(routeTool(), corner(100, 100), tap(600, 600));
    expect(s.route).toEqual([{ x: 100, y: 100 }]);
  });

  it('«Завершити» ends it too; a single corner is no route', () => {
    expect(run(routeTool(), corner(100, 100), corner(900, 400), { type: 'finishRoute', id: 'r1' }).layer.items).toHaveLength(1);
    const one = run(routeTool(), corner(100, 100), { type: 'finishRoute', id: 'r1' });
    expect(one.layer.items).toHaveLength(0);
    expect(one.route).toBeNull();
  });

  it('a corner placed on a socket lands ON it, and does not open the socket', () => {
    const l = { ...emptyLayer(2000, 1500), items: [{ id: 's', kind: 'point' as const, p: { x: 500, y: 500 }, type: 'socket' as const, color: 'yellow' as const }] };
    const s = run(routeTool(l), corner(100, 100), corner(515, 490));
    expect(s.route?.[1]).toEqual({ x: 500, y: 500 });
    expect(s.panel).toBeNull();
    const start = run(routeTool(l), corner(510, 510));
    expect(start.route).toEqual([{ x: 500, y: 500 }]);
  });

  it('«↶» takes back the last corner, one at a time', () => {
    let s = run(routeTool(), corner(100, 100), corner(900, 400));
    s = run(s, { type: 'undo' });
    expect(s.route).toEqual([{ x: 100, y: 100 }]);
    expect(run(s, { type: 'undo' }).route).toBeNull();
  });

  it('with no typed dimension the length is asked for; with one it is already on the plate', () => {
    const asked = run(routeTool(), corner(100, 100), corner(900, 400), { type: 'finishRoute', id: 'r1' });
    expect(asked.panel).toEqual({ kind: 'route', id: 'r1' });
    const scaled = run(routeTool(layer({ items: [dim('d', 500, 2500)] })), corner(100, 300), corner(900, 600), { type: 'finishRoute', id: 'r1' });
    expect(scaled.panel).toBeNull();
    expect(scaled.selectedId).toBe('r1');
  });

  it('the type chosen brings its colour; a route is retyped from its panel', () => {
    let s = run(routeTool(), { type: 'setColor', color: 'black' }, { type: 'setRouteType', routeType: 'drain' },
      corner(100, 100), corner(900, 400), { type: 'finishRoute', id: 'r1' });
    expect(s.layer.items[0]).toMatchObject({ type: 'drain', color: 'gray' });
    s = run(s, { type: 'setRouteType', routeType: 'hot', id: 'r1' });
    expect(s.layer.items[0]).toMatchObject({ type: 'hot', color: 'red' });
    expect(run(s, { type: 'undo' }).layer.items[0]).toMatchObject({ type: 'drain' });
  });

  it('a route saved without a type is read by its colour', () => {
    const parsed = parseLayer({ ...layer(), items: [
      { id: 'r', kind: 'route', pts: [{ x: 0, y: 0 }, { x: 9, y: 9 }], mm: null, source: 'manual', color: 'blue' },
    ] });
    expect(parsed?.items[0]).toMatchObject({ type: 'cold' });
  });

  it('a corner of the selected route is dragged; one undo step', () => {
    let s = run(routeTool(layer({ items: [dim('d', 500, 2500)] })), corner(100, 300), corner(900, 600), { type: 'finishRoute', id: 'r1' });
    s = run(s, { type: 'dragStart' }, { type: 'drag', id: 'r1', part: 1, p: { x: 950, y: 650 } }, { type: 'drag', id: 'r1', part: 1, p: { x: 1000, y: 700 } });
    expect((s.layer.items[1] as RouteItem).pts[1]).toEqual({ x: 1000, y: 700 });
    s = run(s, { type: 'undo' });
    expect((s.layer.items[1] as RouteItem).pts[1]).toEqual({ x: 900, y: 600 });
  });

  it('his figure is stored as typed; the meter\'s as the meter\'s; empty = from the photo again', () => {
    let s = run(routeTool(), corner(100, 100), corner(900, 400), { type: 'finishRoute', id: 'r1' });
    s = run(s, { type: 'setRoute', id: 'r1', mm: 7450 });
    expect(s.layer.items[0]).toMatchObject({ mm: 7450, source: 'manual' });
    s = run(s, { type: 'setRoute', id: 'r1', mm: 7462, source: 'laser' });
    expect(s.layer.items[0]).toMatchObject({ mm: 7462, source: 'laser' });
    s = run(s, { type: 'setRoute', id: 'r1', mm: null });
    expect(s.layer.items[0]).toMatchObject({ mm: null, source: 'manual' });
  });

  it('a dimension takes the meter\'s reading the same way', () => {
    const s = run(initialState(emptyLayer(2000, 1500), false), { type: 'setTool', tool: 'dim' }, tap(100, 100), tap(900, 100, 'd1'),
      { type: 'setDim', id: 'd1', mm: 2451, source: 'laser' });
    expect(s.layer.items[0]).toMatchObject({ mm: 2451, source: 'laser' });
  });
});

describe('a layer with routes is version 2', () => {
  it('an older layer is read as 2, so the app saves back what it understands — and 3 only with a wall reference', () => {
    expect(MARKUP_VERSION).toBe(3);
    expect(parseLayer({ v: 1, w: 10, h: 10, items: [] })?.v).toBe(2);
    expect(emptyLayer(10, 10).v).toBe(2);
  });
});
