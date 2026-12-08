import { describe, it, expect, beforeEach } from 'vitest';
import type { CatalogItemResponse, Unit } from '@/api/types.ts';
import { type MarkupItem, type MarkupLayer, emptyLayer } from './markupModel.ts';
import {
  type PhotoQuantity,
  candidates,
  photoQuantities,
  pickList,
  rememberChoices,
  rememberedChoices,
  suggest,
  unitFits,
} from './toEstimate.ts';

/** «В кошторис з фото»: what a photo counts, and which of HIS positions it would become. */

const item = (id: string, name: string, unit: Unit, over: Partial<CatalogItemResponse> = {}): CatalogItemResponse => ({
  id, name, unit, type: 'WORK', defaultPrice: 100, category: null, trade: null, customTradeId: null, customTradeName: null,
  ...over,
} as CatalogItemResponse);

const layer = (items: MarkupItem[]): MarkupLayer => ({ ...emptyLayer(2000, 1500), items });
const point = (id: string, type: 'socket' | 'switch' | 'water'): MarkupItem =>
  ({ id, kind: 'point', p: { x: 1, y: 1 }, type, color: 'yellow' });
const q = (key: PhotoQuantity['key'], kind: 'point' | 'route' = key.startsWith('point') ? 'point' : 'route'): PhotoQuantity =>
  ({ key, kind, type: key.split(':')[1] as PhotoQuantity['type'], qty: 1, estimated: false, unknown: 0 });

describe('what the photo counts', () => {
  it('points by type, routes by type in metres to 0,1 — estimated ones say so', () => {
    const l = layer([
      point('a', 'socket'), point('b', 'socket'), point('c', 'switch'),
      { id: 'd', kind: 'dim', a: { x: 0, y: 0 }, b: { x: 500, y: 0 }, mm: 2500, source: 'manual', color: 'green' },
      { id: 'r', kind: 'route', type: 'sockets', pts: [{ x: 0, y: 0 }, { x: 1234, y: 0 }], mm: null, source: 'manual', color: 'yellow' },
      { id: 'w', kind: 'route', type: 'cold', pts: [{ x: 0, y: 0 }, { x: 9, y: 0 }], mm: 3550, source: 'manual', color: 'blue' },
    ]);
    expect(photoQuantities(l)).toEqual([
      { key: 'point:socket', kind: 'point', type: 'socket', qty: 2, estimated: false, unknown: 0 },
      { key: 'point:switch', kind: 'point', type: 'switch', qty: 1, estimated: false, unknown: 0 },
      { key: 'route:sockets', kind: 'route', type: 'sockets', qty: 6.2, estimated: true, unknown: 0 },
      { key: 'route:cold', kind: 'route', type: 'cold', qty: 3.6, estimated: false, unknown: 0 },
    ]);
  });

  it('a route with no length is still listed — as something to measure, at 0', () => {
    const l = layer([{ id: 'r', kind: 'route', type: 'drain', pts: [{ x: 0, y: 0 }, { x: 9, y: 0 }], mm: null, source: 'manual', color: 'gray' }]);
    expect(photoQuantities(l)).toEqual([{ key: 'route:drain', kind: 'route', type: 'drain', qty: 0, estimated: false, unknown: 1 }]);
  });

  it('dimensions, openings and labels count nothing here', () => {
    expect(photoQuantities(layer([{ id: 'l', kind: 'label', p: { x: 1, y: 1 }, text: 'x', color: 'black' }]))).toEqual([]);
  });
});

describe('which position', () => {
  const catalog = [
    item('s1', 'Встановлення розетки', 'PIECE'),
    item('s2', 'Розетка подвійна', 'PIECE', { type: 'MATERIAL' }),
    item('c25', 'Прокладання кабелю 3×2,5', 'M'),
    item('c15', 'Прокладання кабелю 3×1,5', 'LINEAR_METER'),
    item('pipe', 'Монтаж труби водопроводу', 'M'),
    item('drainPt', 'Вивід каналізації', 'POINT'),
    item('hidden', 'Встановлення розетки (старе)', 'PIECE', { hidden: true }),
  ];

  it('a point takes pieces, a route metres', () => {
    expect(unitFits({ kind: 'point' }, 'POINT')).toBe(true);
    expect(unitFits({ kind: 'point' }, 'M')).toBe(false);
    expect(unitFits({ kind: 'route' }, 'LINEAR_METER')).toBe(true);
    expect(unitFits({ kind: 'route' }, 'M2')).toBe(false);
  });

  it('by name and unit — the WORK over the material; the cable by its cross-section', () => {
    expect(suggest(q('point:socket'), catalog, undefined)).toMatchObject({ item: { id: 's1' }, why: 'byName' });
    expect(suggest(q('route:sockets'), catalog, undefined)?.item.id).toBe('c25');
    expect(suggest(q('route:lighting'), catalog, undefined)?.item.id).toBe('c15');
    expect(suggest(q('route:cold'), catalog, undefined)?.item.id).toBe('pipe');
    expect(suggest(q('point:drain'), catalog, undefined)?.item.id).toBe('drainPt');
  });

  it('nothing fitting, or a tie, is no suggestion — he picks', () => {
    expect(suggest(q('route:heating'), catalog, undefined)).toBeNull();
    expect(suggest(q('point:other'), catalog, undefined)).toBeNull();
    const tie = [item('a', 'Прокладання кабелю', 'M'), item('b', 'Прокладання проводу', 'M')];
    expect(suggest(q('route:power'), tie, undefined)).toBeNull();
  });

  it('his last choice wins, while it is still in his catalog and fits', () => {
    expect(suggest(q('route:sockets'), catalog, 'c15')).toMatchObject({ item: { id: 'c15' }, why: 'remembered' });
    expect(suggest(q('route:sockets'), catalog, 'gone')?.why).toBe('byName');
    expect(suggest(q('route:sockets'), catalog, 's1')?.item.id).toBe('c25'); // pieces: not for a route
  });

  it('the real library: taking out, finding or an automatic breaker is never what a drawn mark means', () => {
    const lib = [
      item('inst', 'Встановлення розетки', 'PIECE'),
      item('demo', 'Демонтаж розетки, вимикача або світильника', 'PIECE'),
      item('auto', 'Заміна пробок на автоматичні вимикачі', 'PIECE'),
      item('find', 'Пошук прихованої проводки (детектором)', 'PIECE'),
    ];
    expect(suggest(q('point:socket'), lib, undefined)?.item.id).toBe('inst');
    expect(suggest(q('point:switch'), lib, undefined)).toBeNull();
    expect(candidates(q('point:switch'), lib)).toEqual([]);
  });

  it('a tie is not guessed — but the closest few are offered for one tap, plainest first', () => {
    const lib = [
      item('long', 'Прокладка кабелю перерізом до 2,5 мм² в гофрованій трубі', 'LINEAR_METER'),
      item('short', 'Прокладання кабелю 3×2,5', 'M'),
      item('thin', 'Прокладання кабелю 3×1,5', 'M'),
      item('tv', 'Монтаж ТВ-кабелю', 'LINEAR_METER'),
    ];
    expect(suggest(q('route:sockets'), lib, undefined)).toBeNull();
    expect(candidates(q('route:sockets'), lib).map((i) => i.id)).toEqual(['short', 'long', 'thin']);
  });

  it('a hidden position is never offered', () => {
    expect(pickList({ kind: 'point' }, catalog, 'старе')).toEqual([]);
  });

  it('picking by hand: fitting units first, then by name; «%» never', () => {
    const list = pickList({ kind: 'route' }, [...catalog, item('pct', 'Відсоток', 'PERCENT')], '');
    expect(list.slice(0, 3).map((i) => i.id)).toEqual(['pipe', 'c15', 'c25']);
    expect(list.some((i) => i.id === 'pct')).toBe(false);
    expect(pickList({ kind: 'route' }, catalog, 'КАБЕЛ').map((i) => i.id)).toEqual(['c15', 'c25']);
  });
});

describe('his choices on this phone', () => {
  beforeEach(() => localStorage.clear());

  it('are kept and merged; broken storage reads as none', () => {
    rememberChoices({ 'route:sockets': 'c25' });
    rememberChoices({ 'point:socket': 's1' });
    expect(rememberedChoices()).toEqual({ 'route:sockets': 'c25', 'point:socket': 's1' });
    localStorage.setItem('majstr.markupToEstimate.v1', '{oops');
    expect(rememberedChoices()).toEqual({});
  });
});
