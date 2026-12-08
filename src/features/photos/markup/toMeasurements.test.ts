import { describe, it, expect } from 'vitest';
import { computeMeasurementResult } from '@/lib/measurementCalc.ts';
import { type MarkupItem, type MarkupLayer, emptyLayer } from './markupModel.ts';
import { areaM2, guessKind, readSurface, surfaceRequest } from './toMeasurements.ts';

/** «В обміри»: the sizes typed on a photo as one surface of the object's measurements. */

const layer = (items: MarkupItem[]): MarkupLayer => ({ ...emptyLayer(2000, 1500), items });
const across = (id: string, mm: number | null, y = 100): MarkupItem =>
  ({ id, kind: 'dim', a: { x: 100, y }, b: { x: 900, y }, mm, source: 'manual', color: 'green' });
const up = (id: string, mm: number | null, x = 100): MarkupItem =>
  ({ id, kind: 'dim', a: { x, y: 100 }, b: { x, y: 900 }, mm, source: 'manual', color: 'green' });
const opening = (id: string, w: number | null, h: number | null, n = 1): MarkupItem =>
  ({ id, kind: 'opening', a: { x: 1, y: 1 }, b: { x: 5, y: 5 }, widthMm: w, heightMm: h, count: n, color: 'green' });

describe('a wall', () => {
  it('width = the horizontal pieces summed, height = the longest vertical, openings with both sides', () => {
    const l = layer([across('a', 1200), across('b', 1250, 200), up('h', 2700), up('h2', 900, 300),
      opening('door', 800, 2000), opening('half', 600, null), across('blank', null)]);
    expect(readSurface(l, 'wall')).toEqual({ a: 2450, b: 2700, openings: [{ id: 'door', w: 800, h: 2000, n: 1 }] });
  });

  it('nothing typed one way is null — the sheet asks for it', () => {
    expect(readSurface(layer([across('a', 3000)]), 'wall')).toEqual({ a: 3000, b: null, openings: [] });
  });

  it('a slanted line counts by where it mostly runs', () => {
    const slant: MarkupItem = { id: 's', kind: 'dim', a: { x: 0, y: 0 }, b: { x: 100, y: 30 }, mm: 1500, source: 'manual', color: 'green' };
    expect(readSurface(layer([slant]), 'wall').a).toBe(1500);
  });
});

describe('a floor / plan', () => {
  it('the longest each way — a plan\'s chain of walls is not summed', () => {
    const l = layer([across('a', 4200), across('b', 1800, 300), up('c', 3100), up('d', 900, 400), opening('o', 800, 2000)]);
    expect(readSurface(l, 'floor')).toEqual({ a: 4200, b: 3100, openings: [] });
  });
});

describe('what the photo is', () => {
  it('an opening or a single height says wall; lengths both ways with no opening say plan', () => {
    expect(guessKind(layer([across('a', 1), up('b', 1), opening('o', 1, 1)]))).toBe('wall');
    expect(guessKind(layer([across('a', 1), up('b', 1)]))).toBe('wall');
    expect(guessKind(layer([across('a', 1), across('a2', 1, 300), up('b', 1), up('b2', 1, 300)]))).toBe('floor');
  });
});

describe('the element written', () => {
  it('is the tile layout\'s SURFACE shape, and the app\'s own calculator agrees with the preview', () => {
    const req = surfaceRequest('Стіна', 2450, 2700, [{ id: 'door', w: 800, h: 2000, n: 1 }]);
    expect(req).toEqual({
      name: 'Стіна',
      type: 'SURFACE',
      payload: { unit: 'MM', segments: [{ shape: 'rect', mode: 'd', values: { a: 2450, b: 2700 } }], openings: [{ w: 800, h: 2000, n: 1 }] },
    });
    expect(areaM2(2450, 2700, [{ id: 'door', w: 800, h: 2000, n: 1 }])).toBe(5.02);
    expect(computeMeasurementResult(req.type, req.payload)).toBeCloseTo(5.02, 2);
  });

  it('openings never take the area below zero', () => {
    expect(areaM2(1000, 1000, [{ id: 'o', w: 2000, h: 2000, n: 1 }])).toBe(0);
  });
});
