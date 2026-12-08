import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@/lib/i18n.ts';
import { type MarkupItem, type MarkupLayer, emptyLayer } from './markupModel.ts';
import { MarkupNextSheet } from './MarkupNextSheet.tsx';
import { keepRouteType, startingRouteType } from './routePrefs.ts';

/** «Що далі?» after «Готово», and the route kind that follows him from photo to photo. */

const layer = (items: MarkupItem[]): MarkupLayer => ({ ...emptyLayer(2000, 1500), items });
const sockets: MarkupItem[] = [
  { id: 'a', kind: 'point', p: { x: 1, y: 1 }, type: 'socket', color: 'yellow' },
  { id: 'b', kind: 'point', p: { x: 2, y: 2 }, type: 'socket', color: 'yellow' },
  { id: 'r', kind: 'route', type: 'sockets', pts: [{ x: 0, y: 0 }, { x: 10, y: 0 }], mm: 7400, source: 'manual', color: 'yellow' },
];
const wall: MarkupItem[] = [
  { id: 'w', kind: 'dim', a: { x: 100, y: 100 }, b: { x: 900, y: 100 }, mm: 2450, source: 'manual', color: 'green' },
  { id: 'h', kind: 'dim', a: { x: 100, y: 100 }, b: { x: 100, y: 900 }, mm: 2700, source: 'manual', color: 'green' },
];

function renderNext(items: MarkupItem[], over: Partial<Parameters<typeof MarkupNextSheet>[0]> = {}) {
  const props = {
    open: true, layer: layer(items), measurementsAllowed: true, done: { estimate: false, measurements: false },
    onEstimate: vi.fn(), onMeasurements: vi.fn(), onLeave: vi.fn(), ...over,
  };
  render(<MarkupNextSheet {...props} />);
  return props;
}

describe('«Що далі?»', () => {
  it('each step says WHAT it would take — the figure is the reason to tap', () => {
    const p = renderNext([...sockets, ...wall]);
    expect(screen.getByText('Розеток: 2 · Кабель розеток 7,4 м')).toBeTruthy();
    expect(screen.getByText('Стіна 2,45 × 2,7 м')).toBeTruthy();
    fireEvent.click(screen.getByText('Додати в кошторис'));
    expect(p.onEstimate).toHaveBeenCalled();
    fireEvent.click(screen.getByText('Зберегти в обміри'));
    expect(p.onMeasurements).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Повернутись до фото' }));
    expect(p.onLeave).toHaveBeenCalled();
  });

  it('only the steps this photo can feed; measurements only where the plan allows them', () => {
    renderNext(sockets);
    expect(screen.queryByText('Зберегти в обміри')).toBeNull();
    expect(screen.getByText('Додати в кошторис')).toBeTruthy();
  });

  it('measurements hidden when the plan has none', () => {
    renderNext(wall, { measurementsAllowed: false });
    expect(screen.queryByText('Зберегти в обміри')).toBeNull();
  });

  it('a done step says so and stays tappable', () => {
    renderNext([...sockets, ...wall], { done: { estimate: true, measurements: false } });
    expect(screen.getByText(/Вже додано ✓/)).toBeTruthy();
  });

  it('a photo changed since it was taken warns that taking again adds it all once more', () => {
    renderNext([...sockets, ...wall], { earlier: { estimate: true, measurements: false } });
    expect(screen.getByText(/З цього фото вже додавали/)).toBeTruthy();
    expect(screen.queryByText(/З цього фото вже зберігали/)).toBeNull();
  });

  it('a single typed side says the other one will be asked', () => {
    renderNext([wall[0]]);
    expect(screen.getByText('Стіна: 2,45 м — другий розмір впишете')).toBeTruthy();
  });
});

describe('the route kind «Траса» starts on', () => {
  beforeEach(() => localStorage.clear());

  it('his last one; the very first by his trades', () => {
    expect(startingRouteType(['ELECTRICAL'])).toBe('sockets');
    expect(startingRouteType(['PLUMBING'])).toBe('cold');
    expect(startingRouteType(['PLUMBING', 'ELECTRICAL'])).toBe('sockets');
    expect(startingRouteType(undefined)).toBe('sockets');
    keepRouteType('drain');
    expect(startingRouteType(['ELECTRICAL'])).toBe('drain');
    localStorage.setItem('majstr.markup.routeType.v1', 'rocket');
    expect(startingRouteType(['PLUMBING'])).toBe('cold');
  });
});
