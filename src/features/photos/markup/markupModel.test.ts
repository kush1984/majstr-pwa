import { describe, it, expect } from 'vitest';
import {
  type MarkupLayer,
  MARKUP_VERSION,
  emptyLayer,
  formatLength,
  isNewer,
  parseLayer,
  parseLength,
  pointCounts,
  pointNumbers,
  snapAxis,
  usedColors,
} from './markupModel.ts';
import { approxMeasure, baseSize, buildScene, markSize, footerHeight, hitTest, readableAngle, type SceneLabels } from './markupScene.ts';

const labels: SceneLabels = {
  colors: { green: 'Розміри', blue: 'Холодна вода', red: 'Гаряча вода', yellow: 'Електрика', orange: 'Опалення', gray: 'Каналізація', black: 'Інше' },
  pointCount: (type, n) => `${type}: ${n}`,
  routeType: (type) => ({ sockets: 'Кабель розеток', cold: 'Холодна вода' } as Record<string, string>)[type] ?? type,
  missing: '?',
};

const layer = (over: Partial<MarkupLayer> = {}): MarkupLayer => ({ ...emptyLayer(2000, 1500), ...over });

describe('lengths', () => {
  it('cm is the default unit; a comma and a point both work; stored as millimetres', () => {
    expect(parseLength('245', 'cm')).toBe(2450);
    expect(parseLength('245,5', 'cm')).toBe(2455);
    expect(parseLength('2.45', 'm')).toBe(2450);
    expect(parseLength(' 1 200 ', 'cm')).toBe(12000);
  });

  it('nonsense, zero and a wall longer than 100 m are refused, not drawn', () => {
    expect(parseLength('', 'cm')).toBeNull();
    expect(parseLength('abc', 'cm')).toBeNull();
    expect(parseLength('0', 'cm')).toBeNull();
    expect(parseLength('100001', 'cm')).toBeNull();
  });

  it('shows with the decimal comma and no unit', () => {
    expect(formatLength(2455, 'cm')).toBe('245,5');
    expect(formatLength(2450, 'cm')).toBe('245');
    expect(formatLength(2455, 'm')).toBe('2,455');
  });
});

describe('snapping', () => {
  it('a line within 6° of level or plumb snaps to it; a real diagonal stays', () => {
    expect(snapAxis({ x: 0, y: 0 }, { x: 100, y: 5 })).toEqual({ x: 100, y: 0 });
    expect(snapAxis({ x: 0, y: 0 }, { x: -4, y: 100 })).toEqual({ x: 0, y: 100 });
    expect(snapAxis({ x: 0, y: 0 }, { x: 100, y: 60 })).toEqual({ x: 100, y: 60 });
  });
});

describe('points', () => {
  it('numbered per type in placing order, and counted per type', () => {
    const items = [
      { id: 'a', kind: 'point', p: { x: 1, y: 1 }, type: 'socket', color: 'yellow' },
      { id: 'b', kind: 'point', p: { x: 2, y: 2 }, type: 'switch', color: 'yellow' },
      { id: 'c', kind: 'point', p: { x: 3, y: 3 }, type: 'socket', color: 'yellow' },
    ] as MarkupLayer['items'];
    expect([...pointNumbers(items)]).toEqual([['a', 1], ['b', 1], ['c', 2]]);
    expect(pointCounts(items).get('socket')).toBe(2);
  });
});

describe('parseLayer', () => {
  it('round-trips through JSON', () => {
    const l = layer({
      unit: 'm',
      items: [
        { id: 'd', kind: 'dim', a: { x: 10, y: 10 }, b: { x: 500, y: 10 }, mm: 2450, source: 'manual', color: 'green' },
        { id: 'o', kind: 'opening', a: { x: 1, y: 1 }, b: { x: 9, y: 9 }, widthMm: 900, heightMm: 2100, count: 2, color: 'green' },
        { id: 'p', kind: 'point', p: { x: 5, y: 5 }, type: 'water', color: 'blue' },
        { id: 't', kind: 'label', p: { x: 7, y: 7 }, text: 'Стояк', color: 'black' },
      ],
    });
    expect(parseLayer(JSON.parse(JSON.stringify(l)))).toEqual(l);
  });

  it('drops what it cannot draw instead of drawing it wrong', () => {
    const parsed = parseLayer({
      v: 1, w: 100, h: 100, unit: 'cm',
      items: [
        { id: 'x', kind: 'dim', a: { x: 1, y: 1 }, b: { x: 'oops' }, mm: 1, source: 'manual', color: 'green' },
        { id: 'y', kind: 'point', p: { x: 1, y: 1 }, type: 'rocket', color: 'green' },
        { id: 'z', kind: 'label', p: { x: 1, y: 1 }, text: '   ', color: 'green' },
        { id: 'w', kind: 'dim', a: { x: 1, y: 1 }, b: { x: 2, y: 2 }, mm: null, source: 'laser', color: 'purple' },
        { id: 'ok', kind: 'dim', a: { x: 1, y: 1 }, b: { x: 2, y: 2 }, mm: null, source: 'laser', color: 'green' },
      ],
    });
    expect(parsed?.items.map((i) => i.id)).toEqual(['ok']);
    // `source` survives — the future Bluetooth meter's value is not turned into a typed one.
    expect(parsed?.items[0]).toMatchObject({ source: 'laser', mm: null });
  });

  it('a broken document is null; a newer one is kept but recognised', () => {
    expect(parseLayer(null)).toBeNull();
    expect(parseLayer({ v: 1, w: 0, h: 1, items: [] })).toBeNull();
    const newer = parseLayer({ v: MARKUP_VERSION + 1, w: 1, h: 1, items: [] });
    expect(newer && isNewer(newer)).toBe(true);
  });
});

describe('scene', () => {
  it('sizes follow the PHOTO, not the screen', () => {
    expect(baseSize({ w: 2000, h: 1500 })).toBe(68);
    expect(baseSize({ w: 1000, h: 750 })).toBe(34);
  });

  it('the marks take the size the master chose; a layer saved before the choice reads as medium', () => {
    expect(markSize({ w: 2000, h: 1500, size: 'l' })).toBe(68);
    expect(markSize({ w: 2000, h: 1500, size: 'm' })).toBe(54);
    expect(markSize({ w: 2000, h: 1500, size: 's' })).toBe(31);
    expect(markSize({ w: 2000, h: 1500 })).toBe(54);
    expect(parseLayer({ v: 1, w: 10, h: 10, items: [] })?.size).toBe('m');
    expect(parseLayer({ v: 1, w: 10, h: 10, size: 's', items: [] })?.size).toBe('s');
    expect(parseLayer({ v: 1, w: 10, h: 10, size: 'xl', items: [] })?.size).toBe('m');
  });

  it('a dimension number is drawn at the chosen size', () => {
    const dim = { id: 'd', kind: 'dim' as const, a: { x: 100, y: 100 }, b: { x: 900, y: 100 }, mm: 2450,
      source: 'manual' as const, color: 'green' as const };
    const plateFont = (size: 's' | 'l') => {
      const ops = buildScene(layer({ size, items: [dim] }), { labels });
      const plate = ops.find((o) => o.op === 'plate');
      return plate?.op === 'plate' ? plate.font : 0;
    };
    expect(plateFont('s')).toBeLessThan(plateFont('l') / 2);
  });

  it('a number along a line is never upside down', () => {
    const right = readableAngle({ x: 0, y: 0 }, { x: 100, y: 0 });
    const left = readableAngle({ x: 100, y: 0 }, { x: 0, y: 0 });
    expect(right).toBeCloseTo(0);
    expect(Math.abs(left)).toBeLessThan(1e-9);
    const down = readableAngle({ x: 0, y: 0 }, { x: -50, y: 100 });
    expect(down).toBeGreaterThan(-Math.PI / 2);
    expect(down).toBeLessThanOrEqual(Math.PI / 2);
  });

  it('a dimension is a haloed line, two heads and its value on a plate', () => {
    const ops = buildScene(layer({ items: [
      { id: 'd', kind: 'dim', a: { x: 100, y: 100 }, b: { x: 900, y: 100 }, mm: 2455, source: 'manual', color: 'green' },
    ] }), { labels });
    expect(ops.filter((o) => o.op === 'line')).toHaveLength(2);
    expect(ops.filter((o) => o.op === 'poly')).toHaveLength(2);
    expect(ops.find((o) => o.op === 'plate')).toMatchObject({ text: '245,5', c: { x: 500, y: 100 } });
  });

  it('a number on a line along the edge is pulled inside the photo, not cut by the frame', () => {
    const ops = buildScene(layer({ items: [
      { id: 'd', kind: 'dim', a: { x: 100, y: 0 }, b: { x: 900, y: 0 }, mm: 2450, source: 'manual', color: 'green' },
    ] }), { labels });
    const plate = ops.find((o) => o.op === 'plate') as { c: { x: number; y: number }; font: number };
    expect(plate.c.x).toBe(500);
    expect(plate.c.y).toBeGreaterThanOrEqual(plate.font * 0.7);
  });

  it('an unfilled value shows the «missing» mark; an opening shows W × H and its count', () => {
    const ops = buildScene(layer({ items: [
      { id: 'd', kind: 'dim', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, mm: null, source: 'manual', color: 'green' },
      { id: 'o', kind: 'opening', a: { x: 0, y: 0 }, b: { x: 10, y: 10 }, widthMm: 900, heightMm: 2100, count: 2, color: 'green' },
    ] }), { labels });
    const plates = ops.filter((o) => o.op === 'plate').map((o) => (o as { text: string }).text);
    expect(plates).toContain('?');
    expect(plates).toContain('90 × 210  ×2');
  });

  it('the legend names only the colours on the photo, counts the points, and the stamp closes it', () => {
    const l = layer({ items: [
      { id: 'p1', kind: 'point', p: { x: 1, y: 1 }, type: 'socket', color: 'yellow' },
      { id: 'p2', kind: 'point', p: { x: 2, y: 2 }, type: 'socket', color: 'yellow' },
    ] });
    expect(usedColors(l.items)).toEqual(['yellow']);
    const texts = buildScene(l, { labels, stamp: { title: 'Приховані роботи', lines: ['03.12.2026'] } })
      .filter((o) => o.op === 'text')
      .map((o) => (o as { text: string }).text);
    expect(texts).toEqual(['1', '2', 'Електрика', 'socket: 2', 'Приховані роботи', '03.12.2026']);
  });

  it('nothing to name, no stamp → no footer at all', () => {
    expect(buildScene(layer(), { labels })).toEqual([]);
  });

  it('the legend and the stamp sit in a band UNDER the photo — they never cover a mark', () => {
    const l = layer({ items: [{ id: 'p1', kind: 'point', p: { x: 40, y: 1480 }, type: 'socket', color: 'yellow' }] });
    const opts = { labels, stamp: { title: 'Приховані роботи', lines: ['03.12.2026', 'Квартира', 'Андрій'] } };
    const band = footerHeight(l, opts);
    expect(band).toBeGreaterThan(0);
    const footer = buildScene(l, opts).filter((o) => o.op === 'text' && (o as { text: string }).text !== '1');
    for (const o of footer) expect((o as { p: { y: number } }).p.y).toBeGreaterThan(1500);
    expect(footerHeight(layer(), { labels })).toBe(0);
  });

  it('a stamp line too wide for its column wraps — the object and the master are never cut with «…»', () => {
    // A portrait photo with a legend beside the stamp: the stamp's column is half the width.
    const l = layer({ w: 900, h: 1600, items: [{ id: 'p1', kind: 'point', p: { x: 1, y: 1 }, type: 'socket', color: 'yellow' }] });
    const object = 'Обʼєкт: Квартира на вулиці Тараса Шевченка, будинок 12, квартира 45';
    const opts = { labels, stamp: { title: 'Приховані роботи', lines: ['Знято 03.12.2026', object, 'Майстер: Андрій'] }, measure: approxMeasure };
    const texts = buildScene(l, opts).filter((o) => o.op === 'text').map((o) => o as { text: string; font: number; p: { x: number } });
    const stampRows = texts.filter((t) => t.p.x >= 450);
    expect(stampRows.some((t) => t.text.endsWith('…'))).toBe(false);
    expect(stampRows.map((t) => t.text).join(' ')).toContain(object);
    for (const t of stampRows) expect(t.p.x + approxMeasure(t.text, t.font)).toBeLessThanOrEqual(900);
    // The band grows to hold the extra rows.
    const short = footerHeight(l, { ...opts, stamp: { title: 'Приховані роботи', lines: ['Знято 03.12.2026', 'Обʼєкт: Дім', 'Майстер: Андрій'] } }, approxMeasure);
    expect(footerHeight(l, opts, approxMeasure)).toBeGreaterThan(short);
  });

  it('one word too long for its column is shortened, never run into the next one', () => {
    const l = layer({ w: 400, h: 300, items: [] });
    const ops = buildScene(l, { labels, stamp: { title: 'x'.repeat(200), lines: [] }, measure: approxMeasure });
    const panel = ops.find((o) => o.op === 'rect') as { x: number; w: number };
    expect(panel.x + panel.w).toBeLessThanOrEqual(400);
    const title = ops.find((o) => o.op === 'text') as { text: string; font: number; p: { x: number } };
    expect(title.text.endsWith('…')).toBe(true);
    expect(title.p.x + approxMeasure(title.text, title.font)).toBeLessThanOrEqual(400);
  });
});

describe('hitTest', () => {
  const l = layer({ items: [
    { id: 'd', kind: 'dim', a: { x: 100, y: 100 }, b: { x: 900, y: 100 }, mm: 1000, source: 'manual', color: 'green' },
    { id: 'p', kind: 'point', p: { x: 500, y: 600 }, type: 'socket', color: 'yellow' },
  ] });

  it('the selected element’s ends win, so they can be dragged', () => {
    expect(hitTest(l, { x: 105, y: 98 }, 30, 'd')).toEqual({ id: 'd', part: 'a' });
    expect(hitTest(l, { x: 895, y: 104 }, 30, 'd')).toEqual({ id: 'd', part: 'b' });
  });

  it('otherwise the element whose NUMBER is under the finger, or nothing', () => {
    expect(hitTest(l, { x: 480, y: 110 }, 30)).toEqual({ id: 'd', part: 'body' });
    // Near the line's end but not its number: a new dimension may start here («ланцюжок»).
    expect(hitTest(l, { x: 120, y: 100 }, 30)).toBeNull();
    expect(hitTest(l, { x: 510, y: 590 }, 30)).toEqual({ id: 'p', part: 'body' });
    expect(hitTest(l, { x: 1500, y: 1400 }, 30)).toBeNull();
  });
});
