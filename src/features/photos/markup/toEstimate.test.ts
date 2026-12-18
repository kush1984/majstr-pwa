import { describe, it, expect, beforeEach } from 'vitest';
import type { CatalogItemResponse, EstimateItemResponse, Unit } from '@/api/types.ts';
import { type MarkupItem, type MarkupLayer, emptyLayer } from './markupModel.ts';
import {
  type PhotoQuantity,
  candidates,
  photoQuantities,
  pickList,
  planAdd,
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

  // Owner, 2026-12-18: a socket proposed «на дин-рейку», «RJ45», «для електроплити» and never the plain
  // position — «розетк» missed its plural «розеток», and a special-purpose name tied with the plain one.
  // Every name below is the library's own (catalog_templates), the ones that used to win or crowd it.
  describe('the library, all trades — the plain position, never a special one or a neighbour', () => {
    const P = 'PIECE', M = 'LINEAR_METER';
    const lib = [
      ['sock', 'Установка та підключення розеток та вимикачів', P],
      ['surf', 'Установка накладних розетки, вимикача, розподільчої коробки', P],
      ['din', 'Установка розетки на дин-рейку', P],
      ['rj45', 'Установка інтернет-розетки RJ45', P],
      ['tvS', 'Установка розетки для ТВ, розгалуджувача або підсилювача ТВ', P],
      ['cook', 'Установка силової розетки для електроплити (32/40 А)', P],
      ['ip44', 'Установка та підключення вологозахищеної розетки IP44', P],
      ['fac', 'Установка та підключення промислової розетки на фасаді', P],
      ['tile', 'Виготовлення прихованої розетки/вимикача з плитки', P],
      ['muff', 'Поклейка гідроізоляційних муфт на водорозетки', P],
      ['pass', 'Установка та підключення прохідних, перехресних вимикачів', P],
      ['hook', 'Монтаж гака для люстри', P],
      ['land', 'Установка ландшафтних світильників', P],
      ['track', 'Установка та підключення трекового світильника', P],
      ['spot', 'Установка та підключення точкового світильника софіта', P],
      ['drill', 'Свердління під точковий світильник в гіпсокартоні', P],
      ['cabOut', 'Вивід кабелю під світильник або техніку з клемником', P],
      ['water', 'Виводи по точках з кінцевим елементом', 'POINT'],
      ['drain', 'Виводи каналізації по точках', 'POINT'],
      ['valve', 'Монтаж зворотного клапана каналізації Ø50', P],
      ['comp', 'Установка компенсатора каналізаційного', P],
      ['c25', 'Прокладка кабелю перерізом до 2,5 мм² в гофрованій трубі', M],
      ['cab', 'Прокладка кабелю', M],
      ['duct', 'Монтаж кабель каналу', M],
      ['tray', 'Монтаж кабельного лотка', M],
      ['power', 'Прокладка силового кабелю', M],
      ['trench', 'Прокладання кабелю в траншеї в захисній трубі (ПНД)', M],
      ['insul', 'Монтаж теплоізоляції на трубопровід', M],
      ['clamp', 'Прокладання труб на хомутах', M],
      ['pp', 'Монтаж поліпропіленових труб Ø16–40 мм', M],
      ['sewer', 'Прокладка труб каналізації', M],
      ['sewClamp', 'Прокладання труб на хомутах (каналізація)', M],
      ['heat', 'Прокладання труб з ізоляцією (опалення)', M],
      ['heatChase', 'Штроблення в бетоні (опалення)', M],
    ].map(([id, name, unit]) => item(id, name, unit as Unit));
    const plumbing = lib.filter((i) => ['water', 'drain', 'valve', 'comp', 'insul', 'clamp', 'pp', 'sewer', 'sewClamp', 'heat', 'heatChase'].includes(i.id));
    const electrical = lib.filter((i) => !plumbing.includes(i));
    const ids = (key: PhotoQuantity['key'], cat = lib) => candidates(q(key), cat, 9).map((i) => i.id);

    it('a socket and a switch: the plain «розеток та вимикачів», pre-filled', () => {
      expect(suggest(q('point:socket'), lib, undefined)?.item.id).toBe('sock');
      expect(suggest(q('point:switch'), lib, undefined)?.item.id).toBe('sock');
      expect(ids('point:socket')).toEqual(['sock', 'surf']);
      expect(ids('point:switch')).toEqual(['sock', 'surf']);
    });

    it('a light: the fitting, or the cable outlet for it — no hook, no landscape lamp, no drilling', () => {
      expect(ids('point:light')).toEqual(['spot', 'cabOut']);
    });

    it('a water outlet is a water outlet, a drain point is «вивід каналізації», not a valve on the sewer', () => {
      expect(suggest(q('point:water'), lib, undefined)?.item.id).toBe('water');
      expect(suggest(q('point:drain'), lib, undefined)?.item.id).toBe('drain');
      expect(ids('point:water', electrical)).toEqual([]); // «вивід кабелю» is not water
    });

    it('cable runs: laying a cable — not its duct, tray, trench or a «трубопровід»', () => {
      expect(suggest(q('route:sockets'), lib, undefined)?.item.id).toBe('c25');
      expect(ids('route:lighting')).toEqual(['cab', 'c25']);
      expect(ids('route:power')[0]).toBe('power');
      expect(ids('route:sockets', plumbing)).toEqual([]);
    });

    it('pipe runs: water is not the sewer, the heating or a cable in a pipe; heating is not its chase', () => {
      expect(ids('route:cold')).toEqual(['clamp', 'pp']);
      expect(ids('route:hot', electrical)).toEqual([]);
      expect(ids('route:drain')).toEqual(['sewer', 'sewClamp']);
      expect(ids('route:heating')).toEqual(['heat']);
    });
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

describe('planAdd — one line per position (owner, 2026-12-11: «треба все зливати»)', () => {
  const sock = { id: 'sock', name: 'Встановлення розетки', unit: 'PIECE', type: 'WORK', hidden: false } as CatalogItemResponse;
  const cable = { id: 'c25', name: 'Прокладання кабелю 3×2,5', unit: 'M', type: 'WORK', hidden: false } as CatalogItemResponse;
  const line = (o: Partial<EstimateItemResponse>) =>
    ({ id: 'l1', name: 'Встановлення розетки', unit: 'PIECE', type: 'WORK', quantity: 6, room: null,
      measurementRefs: [], quantityManual: false, ...o }) as EstimateItemResponse;

  it("the second wall grows the first wall's line; what the estimate lacks is a new line", () => {
    const { adds, merges } = planAdd([{ item: sock, quantity: 4 }, { item: cable, quantity: 12.3 }], [line({ name: ' встановлення РОЗЕТКИ ' })]);
    expect(merges.map((m) => [m.line.id, m.added, m.quantity])).toEqual([['l1', 4, 10]]);
    expect(adds).toEqual([{ item: cable, quantity: 12.3 }]);
  });

  it('one position picked for two kinds is one quantity', () => {
    const { adds } = planAdd([{ item: cable, quantity: 7.4 }, { item: cable, quantity: 2.2 }], []);
    expect(adds).toEqual([{ item: cable, quantity: 9.6 }]);
  });

  it('never grows a line of another unit or type, or one the measurements compute', () => {
    for (const other of [line({ unit: 'POINT' }), line({ type: 'MATERIAL' }), line({ measurementRefs: [{}] as never })]) {
      expect(planAdd([{ item: sock, quantity: 4 }], [other]).merges).toEqual([]);
    }
    // A measured line he typed over is his figure — it grows.
    expect(planAdd([{ item: sock, quantity: 4 }], [line({ measurementRefs: [{}] as never, quantityManual: true })]).merges).toHaveLength(1);
  });

  it('a line outside every room first', () => {
    const { merges } = planAdd([{ item: sock, quantity: 1 }], [line({ id: 'k', room: 'Кухня' }), line({ id: 'free' })]);
    expect(merges[0].line.id).toBe('free');
  });
});
