import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { catalogApi } from '@/api/catalog.ts';
import { estimatesApi } from '@/api/estimates.ts';
import { planApi } from '@/api/plan.ts';
import { projectsApi } from '@/api/projects.ts';
import { toast } from '@/hooks/useToast.ts';
import type { CatalogItemResponse, EstimateSummary } from '@/api/types.ts';
import { anEstimate } from '@/test/factories.ts';
import type { PlanLimits, ProjectResponse } from '@/api/types.ts';
import { type MarkupLayer, emptyLayer } from './markupModel.ts';
import { PhotoToEstimateSheet } from './PhotoToEstimateSheet.tsx';
import { PLAN_LIMITS_KEY } from '@/features/plan/usePlanLimits.ts';

vi.mock('@/api/catalog.ts', () => ({
  catalogApi: { list: vi.fn(), create: vi.fn(), categories: vi.fn(), search: vi.fn() },
}));
vi.mock('@/api/estimates.ts', () => ({
  estimatesApi: { addItemsFromCatalogBatch: vi.fn(), listForProject: vi.fn(), createForProject: vi.fn(), get: vi.fn(), updateItem: vi.fn() },
}));
vi.mock('@/api/projects.ts', () => ({
  projectsApi: { get: vi.fn() },
}));
vi.mock('@/api/plan.ts', () => ({
  planApi: { limits: vi.fn() },
}));
vi.mock('@/hooks/useToast.ts', () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

const pos = (id: string, name: string, unit: CatalogItemResponse['unit'], price: number): CatalogItemResponse =>
  ({ id, name, category: null, trade: 'ELECTRICAL', customTradeId: null, customTradeName: null, type: 'WORK', unit,
    defaultPrice: price, sortOrder: 0, createdAt: '' });

const catalog = [
  pos('sock', 'Встановлення розетки', 'PIECE', 180),
  pos('c25', 'Прокладання кабелю 3×2,5', 'M', 45),
  pos('pipe', 'Монтаж труби водопроводу', 'M', 120),
];

const estimate = (id: string, status: EstimateSummary['status'], name: string, updatedAt: string): EstimateSummary =>
  ({ id, projectId: 'p1', name, status, validUntil: null, createdAt: updatedAt, updatedAt, countInEconomy: true });

const layer: MarkupLayer = {
  ...emptyLayer(2000, 1500),
  items: [
    { id: 'a', kind: 'point', p: { x: 1, y: 1 }, type: 'socket', color: 'yellow' },
    { id: 'b', kind: 'point', p: { x: 2, y: 2 }, type: 'socket', color: 'yellow' },
    { id: 'r', kind: 'route', type: 'sockets', pts: [{ x: 0, y: 0 }, { x: 10, y: 0 }], mm: 7400, source: 'manual', color: 'yellow' },
    { id: 'h', kind: 'route', type: 'heating', pts: [{ x: 0, y: 0 }, { x: 10, y: 0 }], mm: 2000, source: 'manual', color: 'orange' },
  ],
};

function renderSheet(l: MarkupLayer = layer, onClose = vi.fn(), limits: Partial<PlanLimits> = { maxEstimatesPerProject: null },
  photoId?: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(PLAN_LIMITS_KEY, limits);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>
  );
  render(<PhotoToEstimateSheet open projectId="p1" photoId={photoId} layer={l} onClose={onClose} />, { wrapper });
  return onClose;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.mocked(catalogApi.list).mockResolvedValue(catalog);
  vi.mocked(projectsApi.get).mockResolvedValue({ id: 'p1', estimatesCreated: 3 } as ProjectResponse);
  vi.mocked(planApi.limits).mockResolvedValue({ maxEstimatesPerProject: null } as PlanLimits);
  vi.mocked(estimatesApi.addItemsFromCatalogBatch).mockResolvedValue(anEstimate());
  vi.mocked(estimatesApi.get).mockResolvedValue(anEstimate());
  vi.mocked(estimatesApi.listForProject).mockResolvedValue([
    estimate('old', 'DRAFT', 'Стара', '2026-12-01T10:00:00Z'),
    estimate('signed', 'SIGNED', 'Підписаний', '2026-12-06T10:00:00Z'),
    estimate('new', 'SENT', 'Електрика', '2026-12-05T10:00:00Z'),
  ]);
});

describe('«В кошторис з фото»', () => {
  it('pre-fills what fits, leaves the rest to him, and adds the ticked lines to the open estimate he picked', async () => {
    const onClose = renderSheet();
    expect(await screen.findByText('Прокладання кабелю 3×2,5')).toBeTruthy();
    expect(screen.getByText('Встановлення розетки')).toBeTruthy();
    expect(screen.getAllByText('Підібрано за назвою — перевірте')).toHaveLength(2);
    // Heating has no position in his catalog: unticked, «Обрати позицію».
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Опалення' }).checked).toBe(false);
    expect(screen.getByText('Обрати позицію з каталогу')).toBeTruthy();
    // A signed estimate is not offered; a DRAFT comes first even when a sent one is newer, and each
    // says its status — a line in a sent one reaches the client.
    expect(screen.getByRole<HTMLSelectElement>('combobox').value).toBe('old');
    expect(screen.queryByRole('option', { name: /Підписаний/ })).toBeNull();
    expect(screen.getByRole('option', { name: 'Стара · Чернетка' })).toBeTruthy();
    expect(screen.queryByText(/нові рядки він теж побачить/)).toBeNull();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'new' } });
    expect(screen.getByRole('option', { name: 'Електрика · Очікує підпису' })).toBeTruthy();
    expect(screen.getByText(/нові рядки він теж побачить/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Кількість: Розетка'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Додати 2 рядки' }));

    await waitFor(() => expect(estimatesApi.addItemsFromCatalogBatch).toHaveBeenCalled());
    const [estimateId, entries] = vi.mocked(estimatesApi.addItemsFromCatalogBatch).mock.calls[0];
    expect(estimateId).toBe('new');
    expect(entries.map(({ catalogItemId, quantity }) => ({ catalogItemId, quantity }))).toEqual([
      { catalogItemId: 'sock', quantity: 3 },
      { catalogItemId: 'c25', quantity: 7.4 },
    ]);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    // Next time his choices come back as his, not as a guess.
    expect(JSON.parse(localStorage.getItem('majstr.markupToEstimate.v1') ?? '{}')).toEqual({ 'point:socket': 'sock', 'route:sockets': 'c25' });
  });

  it('a position already in the estimate grows to the new total instead of a second line (owner, 2026-12-11)', async () => {
    vi.mocked(estimatesApi.get).mockResolvedValue(anEstimate({ id: 'old', items: [
      { id: 'had', name: 'Встановлення розетки', type: 'WORK', unit: 'PIECE', quantity: 6, unitPrice: 200, room: null,
        sortOrder: 0, measurementRefs: [], quantityManual: false } as never,
    ] }));
    vi.mocked(estimatesApi.updateItem).mockResolvedValue(undefined as never);
    renderSheet();
    // Before the tap he sees what will happen to his line.
    expect(await screen.findByText('У кошторисі вже 6 шт → стане 8')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Додати в кошторис' }));

    await waitFor(() => expect(estimatesApi.updateItem).toHaveBeenCalled());
    const [estimateId, itemId, req] = vi.mocked(estimatesApi.updateItem).mock.calls[0];
    expect([estimateId, itemId, req.quantity, req.unitPrice]).toEqual(['old', 'had', 8, 200]);
    // Only the cable is a new line.
    const [, entries] = vi.mocked(estimatesApi.addItemsFromCatalogBatch).mock.calls[0];
    expect(entries.map((e) => e.catalogItemId)).toEqual(['c25']);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('У кошторисі: нових рядків — 1, доповнено — 1', expect.anything()));
  });

  it('several positions for one kind: each tap adds one, each becomes its own line (owner, 2026-12-09)', async () => {
    vi.mocked(catalogApi.list).mockResolvedValue([
      pos('c25', 'Прокладання кабелю 3×2,5', 'M', 45),
      pos('c15', 'Прокладання кабелю 3×1,5', 'M', 40),
      pos('gofra', 'Монтаж гофри', 'M', 20),
    ]);
    vi.mocked(estimatesApi.addItemsFromCatalogBatch).mockResolvedValue(undefined as never);
    renderSheet({ ...layer, items: layer.items.filter((i) => i.id === 'r') });
    fireEvent.click(await screen.findByText('Інша позиція з каталогу'));
    fireEvent.click(screen.getByText('Монтаж гофри'));
    // His pick and the proposals, side by side — the proposals are not replaced.
    expect(screen.getByRole('button', { name: /Монтаж гофри/, pressed: true })).toBeTruthy();
    expect(screen.getByText('Пропоновані позиції — можна кілька')).toBeTruthy();
    fireEvent.click(screen.getByText('Прокладання кабелю 3×1,5'));
    expect(screen.getByRole('button', { name: /Прокладання кабелю 3×1,5/, pressed: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Монтаж гофри/, pressed: true })).toBeTruthy();
    // A second tap takes one off again.
    fireEvent.click(screen.getByRole('button', { name: /Монтаж гофри/, pressed: true }));
    expect(screen.queryByRole('button', { name: /Монтаж гофри/, pressed: true })).toBeNull();
  });

  it('offers only what the photo has not given yet; a fully given kind is listed once below', async () => {
    localStorage.setItem('majstr.markupTakenQty.v1', JSON.stringify({ ph1: { 'point:socket': 1, 'route:sockets': 7.4 } }));
    renderSheet(layer, vi.fn(), { maxEstimatesPerProject: null }, 'ph1');

    // 2 sockets, 1 given before → 1 offered, said so.
    expect(await screen.findByLabelText('Кількість: Розетка')).toHaveProperty('value', '1');
    expect(screen.getByText(/1 вже додано раніше/)).toBeTruthy();
    // The route was given whole — not a row any more, only the quiet line.
    expect(screen.getByText(/Уже додано раніше: .*7,4/)).toBeTruthy();
  });

  it('a position picked by hand from his catalog ticks the row', async () => {
    renderSheet();
    fireEvent.click(await screen.findByText('Обрати позицію з каталогу'));
    fireEvent.change(screen.getByLabelText('Пошук у каталозі'), { target: { value: 'труб' } });
    fireEvent.click(screen.getByText('Монтаж труби водопроводу'));
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Опалення' }).checked).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Додати 3 рядки' }).disabled).toBe(false);
  });

  it('no open estimate is no dead end: one tap creates it and adds into it', async () => {
    vi.mocked(estimatesApi.listForProject).mockResolvedValue([estimate('signed', 'SIGNED', 'Підписаний', '2026-12-06T10:00:00Z')]);
    vi.mocked(estimatesApi.createForProject).mockResolvedValue(anEstimate({ id: 'created' }));
    const onClose = renderSheet();
    expect(await screen.findByText(/створимо новий/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Створити кошторис і додати 2 рядки' }));
    await waitFor(() => expect(estimatesApi.addItemsFromCatalogBatch).toHaveBeenCalled());
    expect(vi.mocked(estimatesApi.createForProject).mock.calls[0][0]).toBe('p1');
    // Into the estimate the create returned (online: the server's answer, same id as the header).
    expect(vi.mocked(estimatesApi.addItemsFromCatalogBatch).mock.calls[0][0]).toBe('created');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('at the FREE estimate cap it says so instead of creating one the server refuses', async () => {
    vi.mocked(estimatesApi.listForProject).mockResolvedValue([estimate('signed', 'SIGNED', 'Підписаний', '2026-12-06T10:00:00Z')]);
    renderSheet(layer, vi.fn(), { maxEstimatesPerProject: 3 });
    expect(await screen.findByText(/кошториси на обʼєкт/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Створити кошторис/ })).toBeNull();
  });

  it('after adding, the toast offers to open that estimate', async () => {
    renderSheet();
    fireEvent.click(await screen.findByRole('button', { name: 'Додати 2 рядки' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const opts = vi.mocked(toast.success).mock.calls[0][1] as { action?: { label: string } };
    expect(opts.action?.label).toBe('Відкрити кошторис');
  });

  it('nothing counted on the photo: says what to draw', () => {
    renderSheet(emptyLayer(10, 10));
    expect(screen.getByText(/поставте точки/)).toBeTruthy();
  });
});
