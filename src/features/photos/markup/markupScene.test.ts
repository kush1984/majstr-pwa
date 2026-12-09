import { describe, it, expect } from 'vitest';
import { grabTest, hitTest } from './markupScene.ts';
import type { MarkupLayer } from './markupModel.ts';

const layer = (items: MarkupLayer['items']): MarkupLayer => ({ v: 2, w: 2000, h: 1500, unit: 'm', items });

describe('grabTest — what a pressed finger can drag, selected or not', () => {
  const l = layer([
    { id: 'd1', kind: 'dim', a: { x: 100, y: 100 }, b: { x: 900, y: 100 }, mm: null, source: 'manual', color: 'green' },
    { id: 'p1', kind: 'point', p: { x: 500, y: 600 }, type: 'socket', color: 'blue' },
    { id: 'r1', kind: 'route', type: 'sockets', pts: [{ x: 100, y: 1000 }, { x: 800, y: 1000 }, { x: 800, y: 1300 }], mm: null, source: 'manual', color: 'red' },
  ] as MarkupLayer['items']);

  it('an end of a dimension, a point and a route corner — nothing selected', () => {
    expect(grabTest(l, { x: 905, y: 95 }, 30)).toEqual({ id: 'd1', part: 'b' });
    expect(grabTest(l, { x: 510, y: 590 }, 30)).toEqual({ id: 'p1', part: 'p' });
    expect(grabTest(l, { x: 800, y: 1010 }, 30)).toEqual({ id: 'r1', part: 1 });
  });

  it('the middle of a line or empty photo grabs nothing — a swipe there moves the photo', () => {
    expect(grabTest(l, { x: 500, y: 100 }, 30)).toBeNull();
    expect(grabTest(l, { x: 1500, y: 300 }, 30)).toBeNull();
  });
});

describe('hitTest — the nearest element wins, not the topmost', () => {
  it('a tap on a socket picks the socket even with a dimension drawn later right below it', () => {
    const l = layer([
      { id: 'p1', kind: 'point', p: { x: 1000, y: 1200 }, type: 'socket', color: 'blue' },
      { id: 'd2', kind: 'dim', a: { x: 300, y: 1400 }, b: { x: 1700, y: 1400 }, mm: 3200, source: 'manual', color: 'green' },
    ] as MarkupLayer['items']);
    expect(hitTest(l, { x: 1000, y: 1200 }, 149)).toEqual({ id: 'p1', part: 'body' });
    expect(hitTest(l, { x: 1000, y: 1395 }, 149)).toEqual({ id: 'd2', part: 'body' });
  });
});
