import { describe, it, expect, beforeEach } from 'vitest';
import { type MarkupItem, type MarkupLayer, emptyLayer } from './markupModel.ts';
import { markTaken, takenState } from './markupTaken.ts';

/** What a photo already gave — «Готово» asks only about what is new (owner, 2026-12-08). */

const layer = (items: MarkupItem[]): MarkupLayer => ({ ...emptyLayer(2000, 1500), items });
const socket = (id: string): MarkupItem => ({ id, kind: 'point', p: { x: 1, y: 1 }, type: 'socket', color: 'yellow' });
const wall: MarkupItem = { id: 'w', kind: 'dim', a: { x: 100, y: 100 }, b: { x: 900, y: 100 }, mm: 2450, source: 'manual', color: 'green' };

beforeEach(() => localStorage.clear());

describe('markupTaken', () => {
  it('a photo nothing was taken from asks both steps', () => {
    expect(takenState('ph', layer([socket('a'), wall]))).toEqual({
      estimate: { done: false, earlier: false },
      measurements: { done: false, earlier: false },
    });
  });

  it('the same counts and sizes again are done — moving a mark does not ask again', () => {
    markTaken('ph', 'estimate', layer([socket('a'), wall]));
    markTaken('ph', 'measurements', layer([socket('a'), wall]));
    const moved: MarkupItem = { ...socket('a'), p: { x: 500, y: 500 } } as MarkupItem;
    expect(takenState('ph', layer([moved, wall]))).toEqual({
      estimate: { done: true, earlier: false },
      measurements: { done: true, earlier: false },
    });
  });

  it('one more socket asks the estimate again and says it was taken before; the sizes stay done', () => {
    markTaken('ph', 'estimate', layer([socket('a'), wall]));
    markTaken('ph', 'measurements', layer([socket('a'), wall]));
    expect(takenState('ph', layer([socket('a'), socket('b'), wall]))).toEqual({
      estimate: { done: false, earlier: true },
      measurements: { done: true, earlier: false },
    });
  });

  it('is per photo', () => {
    markTaken('one', 'estimate', layer([socket('a')]));
    expect(takenState('two', layer([socket('a')])).estimate.done).toBe(false);
  });

  it('broken storage asks, never throws', () => {
    localStorage.setItem('majstr.markupTaken.v1', '{not json');
    expect(takenState('ph', layer([socket('a')])).estimate.done).toBe(false);
  });
});
