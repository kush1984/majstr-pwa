import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import '@/lib/i18n.ts';
import { measurementsApi } from '@/api/measurements.ts';
import type { MeasurementsResponse } from '@/api/types.ts';
import { type MarkupLayer, emptyLayer } from './markupModel.ts';
import { PhotoToMeasurementsSheet } from './PhotoToMeasurementsSheet.tsx';

vi.mock('@/api/measurements.ts', () => ({
  measurementsApi: { tree: vi.fn(), addRoom: vi.fn(), addItem: vi.fn() },
}));
vi.mock('@/hooks/useToast.ts', () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

const room = (id: string, name: string) => ({ id, name, floor: null, sortOrder: 0, items: [], areaTotal: 0, linearTotal: 0, pieceTotal: 0 });
const tree = (...rooms: ReturnType<typeof room>[]): MeasurementsResponse => ({ rooms, areaTotal: 0, linearTotal: 0, pieceTotal: 0 });

const wall: MarkupLayer = {
  ...emptyLayer(2000, 1500),
  items: [
    { id: 'w1', kind: 'dim', a: { x: 100, y: 100 }, b: { x: 900, y: 100 }, mm: 1200, source: 'manual', color: 'green' },
    { id: 'w2', kind: 'dim', a: { x: 900, y: 100 }, b: { x: 1500, y: 100 }, mm: 1250, source: 'manual', color: 'green' },
    { id: 'h', kind: 'dim', a: { x: 100, y: 100 }, b: { x: 100, y: 900 }, mm: 2700, source: 'manual', color: 'green' },
    { id: 'door', kind: 'opening', a: { x: 1, y: 1 }, b: { x: 5, y: 5 }, widthMm: 800, heightMm: 2000, count: 1, color: 'green' },
  ],
};

function renderSheet(layer: MarkupLayer = wall, onClose = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
  render(<PhotoToMeasurementsSheet open projectId="p1" layer={layer} onClose={onClose} />, { wrapper });
  return onClose;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(measurementsApi.tree).mockResolvedValue(tree(room('k', 'Кухня'), room('b', 'Ванна')));
  vi.mocked(measurementsApi.addItem).mockResolvedValue(tree(room('k', 'Кухня'), room('b', 'Ванна')));
});

describe('«В обміри»', () => {
  it('a wall: the pieces summed, the height, the door taken off — into the last room', async () => {
    const onClose = renderSheet();
    expect(await screen.findByRole('option', { name: 'Ванна' })).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Ширина стіни, см').value).toBe('245');
    expect(screen.getByLabelText<HTMLInputElement>('Висота, см').value).toBe('270');
    expect(screen.getByText('Площа: 5,02 м²')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Зберегти в обміри' }));
    await waitFor(() => expect(measurementsApi.addItem).toHaveBeenCalled());
    const [objectId, roomId, req] = vi.mocked(measurementsApi.addItem).mock.calls[0];
    expect([objectId, roomId]).toEqual(['p1', 'b']);
    expect(req).toEqual({
      name: 'Стіна', type: 'SURFACE',
      payload: { unit: 'MM', segments: [{ shape: 'rect', mode: 'd', values: { a: 2450, b: 2700 } }], openings: [{ w: 800, h: 2000, n: 1 }] },
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('an opening unticked is not taken off; a figure typed over the photo\'s wins', async () => {
    renderSheet();
    await screen.findByRole('option', { name: 'Ванна' });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.change(screen.getByLabelText('Висота, см'), { target: { value: '250' } });
    expect(screen.getByText('Площа: 6,13 м²')).toBeTruthy();
  });

  it('a floor: the longest each way, no openings; switching resets what he typed', async () => {
    renderSheet();
    await screen.findByRole('option', { name: 'Ванна' });
    fireEvent.change(screen.getByLabelText('Висота, см'), { target: { value: '999' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Підлога / план' }));
    expect(screen.getByLabelText<HTMLInputElement>('Довжина, см').value).toBe('125');
    expect(screen.getByLabelText<HTMLInputElement>('Ширина, см').value).toBe('270');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('a new room is created first, and the surface goes into it', async () => {
    vi.mocked(measurementsApi.tree).mockResolvedValue(tree());
    vi.mocked(measurementsApi.addRoom).mockResolvedValue(tree(room('new', 'Коридор')));
    renderSheet();
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Зберегти в обміри' });
    expect(save.disabled).toBe(false); // an unnamed room is «Приміщення», never a grey button
    fireEvent.change(screen.getByLabelText('Назва приміщення'), { target: { value: 'Коридор' } });
    fireEvent.click(save);
    await waitFor(() => expect(measurementsApi.addItem).toHaveBeenCalled());
    expect(vi.mocked(measurementsApi.addRoom).mock.calls[0][1]).toEqual({ name: 'Коридор' });
    expect(vi.mocked(measurementsApi.addItem).mock.calls[0][1]).toBe('new');
  });

  it('a new room left unnamed is «Приміщення»', async () => {
    vi.mocked(measurementsApi.tree).mockResolvedValue(tree());
    vi.mocked(measurementsApi.addRoom).mockResolvedValue(tree(room('new', 'Приміщення')));
    renderSheet();
    fireEvent.click(await screen.findByRole('button', { name: 'Зберегти в обміри' }));
    await waitFor(() => expect(measurementsApi.addItem).toHaveBeenCalled());
    expect(vi.mocked(measurementsApi.addRoom).mock.calls[0][1]).toEqual({ name: 'Приміщення' });
  });

  it('nothing typed one way: says so, and waits for the figure', async () => {
    renderSheet({ ...emptyLayer(10, 10), items: [wall.items[0]] });
    await screen.findByRole('option', { name: 'Ванна' });
    expect(screen.getByText(/впишіть його тут/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Зберегти в обміри' }).disabled).toBe(true);
  });
});
