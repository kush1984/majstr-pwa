import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { SketchEstimatePage } from './SketchEstimatePage.tsx';
import { assistantApi } from '@/api/assistant.ts';
import { photosApi } from '@/api/photos.ts';
import { photoMarkupApi } from '@/api/photoMarkup.ts';
import { upgradeApi } from '@/api/upgrade.ts';
import type { AssistantSketchPlan, AssistantView, ProjectPhotoResponse } from '@/api/types.ts';

vi.mock('@/api/assistant.ts', () => ({
  assistantApi: { sketchPlan: vi.fn(), startFromSketch: vi.fn(), get: vi.fn(), open: vi.fn() },
}));
vi.mock('@/api/photos.ts', () => ({ photosApi: { list: vi.fn() } }));
vi.mock('@/api/photoMarkup.ts', () => ({ photoMarkupApi: { get: vi.fn() } }));
vi.mock('@/api/upgrade.ts', () => ({ upgradeApi: { click: vi.fn(() => Promise.resolve()) } }));
vi.mock('@/lib/posthog.ts', () => ({ track: vi.fn() }));
vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const KITCHEN = 'r-kitchen';

const plan: AssistantSketchPlan = {
  projectId: 'p1',
  projectName: 'Квартира, Садова 14',
  summary: { rooms: 2, floor: 16, walls: 53.6, ceilings: 12, windows: 1, doors: 2, height: 2.7 },
  trades: [
    { key: 'ELECTRICAL', label: 'Електрика', mine: false, selected: false, questions: 4, ownPrices: false },
    { key: 'PAINTING', label: 'Малярні роботи', mine: true, selected: true, questions: 1, ownPrices: true },
  ],
  questions: [
    { key: 'painting.ceilings', trade: 'PAINTING', kind: 'YES_NO', title: 'Стелі теж фарбуємо?',
      options: [{ key: 'YES', label: 'Так' }, { key: 'NO', label: 'Ні' }], value: 'YES', rows: [] },
    { key: 'electrical.points', trade: 'ELECTRICAL', kind: 'COUNTS', title: 'Точки в кімнатах', options: [], rows: [
      { room: KITCHEN, roomName: 'Кухня', what: 'SOCKETS', n: 6 },
      { room: KITCHEN, roomName: 'Кухня', what: 'SWITCHES', n: 1 },
      { room: KITCHEN, roomName: 'Кухня', what: 'LIGHTS', n: 2 },
    ] },
    { key: 'electrical.wall', trade: 'ELECTRICAL', kind: 'CHOICE', title: 'Штроби в чому?', options: [
      { key: 'CONCRETE', label: 'Бетон' }, { key: 'BRICK', label: 'Цегла' }, { key: 'AERATED', label: 'Газоблок' },
    ], value: 'BRICK', rows: [] },
  ],
};

const run: AssistantView = {
  id: 's1', step: 'PRICE', waitingEmail: false, heardNothing: false, projectId: 'p1', projectName: 'Квартира, Садова 14',
  estimateId: 'e1', worksTotal: 48000, materialsTotal: 0, positions: 12, sections: [], approximate: [], questions: [],
  startedAt: '2026-12-23T10:00:00Z', source: 'SKETCH',
};

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/projects/assistant/sketch?project=p1']}>
        <Routes>
          <Route path="/projects/assistant/sketch" element={<SketchEstimatePage />} />
          <Route path="/projects/assistant/:sessionId" element={<p>run opened</p>} />
          <Route path="/projects/:id" element={<p>object opened</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(assistantApi.sketchPlan).mockResolvedValue(plan);
  vi.mocked(assistantApi.startFromSketch).mockResolvedValue(run);
  vi.mocked(photosApi.list).mockResolvedValue([]);
});

describe('«Скласти кошторис»: one attempt, one run (deep review A4)', () => {
  it('a retry after a lost answer sends the SAME attempt id; a run already on the server is opened', async () => {
    vi.mocked(assistantApi.startFromSketch).mockRejectedValueOnce({ isAxiosError: true, response: { status: 503, data: {} } });
    vi.mocked(assistantApi.get).mockRejectedValueOnce({ isAxiosError: true, response: { status: 404, data: {} } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Скласти кошторис ›' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ні' }));
    fireEvent.click(screen.getByRole('button', { name: 'Скласти кошторис ›' }));
    await waitFor(() => expect(assistantApi.startFromSketch).toHaveBeenCalledTimes(1));
    const first = vi.mocked(assistantApi.startFromSketch).mock.calls[0][0].id;
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => expect(assistantApi.get).toHaveBeenCalledWith(first));

    // tried again: the same id; this time the server made it but the answer was lost — the run it made opens
    vi.mocked(assistantApi.startFromSketch).mockRejectedValueOnce({ isAxiosError: true, response: { status: 502, data: {} } });
    vi.mocked(assistantApi.get).mockResolvedValueOnce({ ...run, id: first ?? 's1' });
    fireEvent.click(screen.getByRole('button', { name: 'Скласти кошторис ›' }));
    await waitFor(() => expect(assistantApi.startFromSketch).toHaveBeenCalledTimes(2));
    expect(vi.mocked(assistantApi.startFromSketch).mock.calls[1][0].id).toBe(first);
    expect(await screen.findByText('run opened')).toBeTruthy();
  });
});

describe('«Скласти кошторис» з замірів', () => {
  it('shows the measured object, his trade ticked, the others as chips with how many questions', async () => {
    renderPage();
    expect(await screen.findByText(/2 кімнати · 16 м²/)).toBeTruthy();
    expect(screen.getByText(/1 вікно · 2 двері · 2,7 м/)).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>('checkbox').checked).toBe(true);
    expect(screen.getByText('1 питання')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Електрика · 4/ })).toBeTruthy();
  });

  it('asks only the ticked trade, then builds with his answers', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Скласти кошторис ›' }));
    expect(await screen.findByText('Кілька питань')).toBeTruthy();
    expect(screen.queryByText('Точки в кімнатах')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ні' }));
    fireEvent.click(screen.getByRole('button', { name: 'Скласти кошторис ›' }));

    await waitFor(() => expect(assistantApi.startFromSketch).toHaveBeenCalled());
    const req = vi.mocked(assistantApi.startFromSketch).mock.calls[0][0];
    expect(req.trades).toEqual(['PAINTING']);
    expect(req.answers).toEqual([{ key: 'painting.ceilings', choice: 'NO', number: null, rows: null }]);
    expect(req.markupMetres).toBeNull();
    expect(await screen.findByText('run opened')).toBeTruthy();
  });

  it('electrical: −/+ per room, the wall chip, his markup metres passed as the pre-fill; no own prices said', async () => {
    vi.mocked(photosApi.list).mockResolvedValue([{ id: 'ph1', markupUrl: '/m.jpg' } as ProjectPhotoResponse]);
    vi.mocked(photoMarkupApi.get).mockResolvedValue({
      photoId: 'ph1', hiddenWorks: false, updatedAt: '2026-12-20T10:00:00Z',
      layer: { v: 2, w: 1000, h: 800, items: [
        { id: 'r1', kind: 'route', type: 'sockets', color: 'yellow', pts: [{ x: 0, y: 0 }, { x: 10, y: 0 }], mm: 12500 },
        { id: 'r2', kind: 'route', type: 'cold', color: 'blue', pts: [{ x: 0, y: 0 }, { x: 10, y: 0 }], mm: 4000 },
      ] },
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Електрика · 4/ }));
    expect(screen.getByText(/Своїх цін нема: Електрика/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Скласти кошторис ›' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Розетки −' }));
    fireEvent.click(screen.getByRole('button', { name: 'Бетон' }));
    fireEvent.click(screen.getByRole('button', { name: 'Скласти кошторис ›' }));

    await waitFor(() => expect(assistantApi.startFromSketch).toHaveBeenCalled());
    const req = vi.mocked(assistantApi.startFromSketch).mock.calls[0][0];
    expect(req.trades).toEqual(['ELECTRICAL', 'PAINTING']);
    const points = req.answers.find((a) => a.key === 'electrical.points');
    expect(points?.rows).toContainEqual({ room: KITCHEN, what: 'SOCKETS', n: 5 });
    expect(req.answers.find((a) => a.key === 'electrical.wall')?.choice).toBe('CONCRETE');
    expect(req.markupMetres).toBe(12.5); // the cold-water route is not cable
  });

  it('«Ні, лише зберегти заміри» goes back to the object; a FREE answer opens PRO, not an error', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Ні, лише зберегти заміри' }));
    expect(await screen.findByText('object opened')).toBeTruthy();
  });

  it('a 403 UPGRADE_REQUIRED is the PRO door with its own trigger', async () => {
    vi.mocked(assistantApi.startFromSketch).mockRejectedValue({
      isAxiosError: true, response: { status: 403, data: { code: 'UPGRADE_REQUIRED', message: 'PRO' } },
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Скласти кошторис ›' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Скласти кошторис ›' }));
    await waitFor(() => expect(upgradeApi.click).toHaveBeenCalledWith('SKETCH_ESTIMATE'));
  });
});
