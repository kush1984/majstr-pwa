import { describe, it, expect } from 'vitest';
import { editorReducer, initialState, type EditorAction, type EditorState } from './editorState.ts';
import {
  type MarkupLayer,
  type PlaneItem,
  type RouteItem,
  emptyLayer,
  formatLength,
  lengthDraft,
  mmPerPx,
  parseLayer,
  parseLength,
  routeLength,
} from './markupModel.ts';

/** Owner, 2026-12-17: millimetres, a route that ends where he is looking, and a scale from the wall reference. */

const run = (s: EditorState, ...actions: EditorAction[]) => actions.reduce(editorReducer, s);
const corner = (x: number, y: number): EditorAction => ({ type: 'routeAdd', p: { x, y }, tolerance: 30 });
const routeTool = () => run(initialState(emptyLayer(2000, 1500), false), { type: 'setTool', tool: 'route' });
const placed = (s: EditorState) => s.layer.items.find((i): i is RouteItem => i.kind === 'route');

describe('millimetres', () => {
  it('a whole number is millimetres, shown back the same', () => {
    expect(parseLength('2455', 'mm')).toBe(2455);
    expect(formatLength(2455, 'mm')).toBe('2455');
    expect(lengthDraft(2455, 'mm')).toBe('2455');
    // The same 2455 mm in the other two units, unchanged.
    expect(formatLength(2455, 'cm')).toBe('245,5');
    expect(formatLength(2455, 'm')).toBe('2,455');
  });

  it('a layer kept in mm reads back in mm', () => {
    const raw: unknown = { ...emptyLayer(100, 100), unit: 'mm' };
    expect(parseLayer(raw)?.unit).toBe('mm');
  });
});

describe('«✓ Завершити» ends the route where the crosshair is', () => {
  it('the dashed leg he was looking at becomes the last leg', () => {
    const s = run(routeTool(), corner(100, 100), corner(500, 100),
      { type: 'finishRoute', id: 'r', p: { x: 500, y: 600 }, tolerance: 30 });
    expect(placed(s)?.pts).toEqual([{ x: 100, y: 100 }, { x: 500, y: 100 }, { x: 500, y: 600 }]);
  });

  it('with the crosshair on the last corner nothing is added twice', () => {
    const s = run(routeTool(), corner(100, 100), corner(500, 100),
      { type: 'finishRoute', id: 'r', p: { x: 505, y: 102 }, tolerance: 30 });
    expect(placed(s)?.pts).toHaveLength(2);
  });

  it('one corner and the crosshair somewhere else is a two-corner route', () => {
    const s = run(routeTool(), corner(100, 100), { type: 'finishRoute', id: 'r', p: { x: 100, y: 700 }, tolerance: 30 });
    expect(placed(s)?.pts).toHaveLength(2);
  });

  it('no crosshair (the mouse left the photo, Enter, a double click): it ends on its last corner', () => {
    const s = run(routeTool(), corner(100, 100), corner(500, 100), { type: 'finishRoute', id: 'r' });
    expect(placed(s)?.pts).toEqual([{ x: 100, y: 100 }, { x: 500, y: 100 }]);
  });
});

describe('«↶» takes the last corner back', () => {
  it('one at a time, and the first one gone is no route', () => {
    let s = run(routeTool(), corner(100, 100), corner(500, 100), corner(500, 600));
    s = run(s, { type: 'routeUndo' });
    expect(s.route).toEqual([{ x: 100, y: 100 }, { x: 500, y: 100 }]);
    s = run(s, { type: 'routeUndo' }, { type: 'routeUndo' });
    expect(s.route).toBeNull();
    expect(s.layer.items).toHaveLength(0);
  });
});

describe('a wall reference gives the photo its scale', () => {
  // A plan shot square-on: a 4 m × 2 m room is 800 × 400 px → 5 mm a pixel.
  const reference: PlaneItem = {
    id: 'w', kind: 'plane', color: 'green', widthMm: 4000, heightMm: 2000,
    pts: [{ x: 100, y: 100 }, { x: 900, y: 100 }, { x: 900, y: 500 }, { x: 100, y: 500 }],
  };
  const layer = (items: MarkupLayer['items']): MarkupLayer => ({ ...emptyLayer(2000, 1500), items });

  it('with no typed dimension', () => {
    expect(mmPerPx(layer([reference]))).toBeCloseTo(5, 6);
  });

  it('so a route running past its edge is ≈ metres, not «?»', () => {
    const outside: RouteItem = { id: 'r', kind: 'route', type: 'sockets', mm: null, source: 'manual', color: 'yellow',
      pts: [{ x: 500, y: 300 }, { x: 1500, y: 300 }] };
    expect(routeLength(outside, mmPerPx(layer([reference, outside])))).toEqual({ mm: 5000, estimated: true });
  });

  it('a reference with no sizes typed gives nothing', () => {
    expect(mmPerPx(layer([{ ...reference, widthMm: null }]))).toBeNull();
  });
});
