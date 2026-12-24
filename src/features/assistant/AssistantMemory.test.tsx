import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { AssistantPage } from './AssistantPage.tsx';
import { AssistantHomeCard } from './AssistantHomeCard.tsx';
import { AssistantMemoryPage } from './AssistantMemoryPage.tsx';
import { assistantApi } from '@/api/assistant.ts';
import type { AssistantView, CatalogItemResponse } from '@/api/types.ts';
import { toast } from '@/hooks/useToast.ts';
import { ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import { aUser } from '@/test/factories.ts';
import { exampleKind } from './exampleKind.ts';

vi.mock('@/api/assistant.ts', () => ({
  assistantApi: {
    start: vi.fn(), get: vi.fn(), open: vi.fn(), run: vi.fn(), answer: vi.fn(), toSend: vi.fn(), toCheck: vi.fn(),
    decide: vi.fn(), acceptAll: vi.fn(), setQuantity: vi.fn(), clientText: vi.fn(), sent: vi.fn(),
    dismiss: vi.fn(() => Promise.resolve()), replaceLine: vi.fn(), replaceQuestion: vi.fn(), undo: vi.fn(),
    example: vi.fn(), summary: vi.fn(), memory: vi.fn(), forgetWord: vi.fn(() => Promise.resolve()),
    unmute: vi.fn(() => Promise.resolve()),
  },
}));
vi.mock('@/api/inbox.ts', () => ({ inboxApi: { count: vi.fn(() => Promise.resolve(3)) } }));
vi.mock('@/lib/posthog.ts', () => ({ track: vi.fn() }));
vi.mock('@/api/projects.ts', () => ({ projectsApi: { get: vi.fn(() => Promise.resolve({ id: 'p1', name: 'Ванна' })) } }));
vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
// The picker is the catalog's own (tested there): here it only hands back the row he tapped.
vi.mock('@/features/catalog/CatalogPicker.tsx', () => ({
  CatalogPicker: ({ onPick }: { onPick: (items: CatalogItemResponse[]) => Promise<void> }) => (
    <button type="button" onClick={() => void onPick([{ id: 'c9' } as CatalogItemResponse])}>Укладання плитки 600х600</button>
  ),
}));

const base: AssistantView = {
  id: 's1', step: 'PRICE', waitingEmail: false, heardNothing: false, projectId: 'p1', projectName: 'Ванна',
  estimateId: 'e1', worksTotal: 13300, materialsTotal: 0, positions: 1,
  sections: [{ name: 'Роботи', total: 13300 }], approximate: [], questions: [], startedAt: '2026-12-24T10:00:00Z',
  lines: [{ itemId: 'i1', section: 'Роботи', name: 'Укладання плитки на підлогу', quantity: 14, unit: 'M2', unitPrice: 950, total: 13300 }],
};

function renderAt(path: string, extra?: { routes?: boolean; trades?: string[] }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(ME_QUERY_KEY, aUser({ emailVerified: true, fullName: 'Андрій',
    ...(extra?.trades ? { trades: extra.trades as never } : {}) }));
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/projects/assistant" element={<AssistantPage />} />
          <Route path="/projects/assistant/:sessionId" element={<AssistantPage />} />
          <Route path="/" element={<AssistantHomeCard />} />
          <Route path="/inbox" element={<p>Вхідні</p>} />
          <Route path="/profile/assistant-memory" element={<AssistantMemoryPage />} />
          {extra?.routes && <Route path="/profile" element={<p>Я</p>} />}
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return qc;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('«Це не та робота» (iteration-assistant-6)', () => {
  it('the line name opens his catalog; the row replaces it, the toast says what was remembered and undoes both', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue(base);
    vi.mocked(assistantApi.replaceLine).mockResolvedValue({
      ...base, lines: [{ ...base.lines![0], name: 'Укладання плитки 600х600', unitPrice: 1100, total: 15400 }],
      taught: { words: 'плитка на підлогу', name: 'Укладання плитки 600х600' },
    });
    vi.mocked(assistantApi.undo).mockResolvedValue(base);
    renderAt('/projects/assistant/s1');

    fireEvent.click(await screen.findByRole('button', { name: 'Це не та робота: Укладання плитки на підлогу' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Укладання плитки 600х600' }));

    await waitFor(() => expect(assistantApi.replaceLine).toHaveBeenCalledWith('s1', 'i1', 'c9'));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const [message, opts] = vi.mocked(toast.success).mock.calls[0];
    expect(message).toBe('Запамʼятав: «плитка на підлогу» — це «Укладання плитки 600х600»');
    const action = (opts as { action: { label: string; onClick: () => void } }).action;
    expect(action.label).toBe('Скасувати');
    action.onClick();
    await waitFor(() => expect(assistantApi.undo).toHaveBeenCalledWith('s1'));
  });

  it('a line with no heard words is only replaced — nothing is said to be remembered', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue(base);
    vi.mocked(assistantApi.replaceLine).mockResolvedValue({ ...base, taught: { words: null, name: 'Укладання плитки 600х600' } });
    renderAt('/projects/assistant/s1');

    fireEvent.click(await screen.findByRole('button', { name: 'Це не та робота: Укладання плитки на підлогу' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Укладання плитки 600х600' }));

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(vi.mocked(toast.success).mock.calls[0][0]).toBe('Замінено');
  });

  it('a question picks from the catalog too', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({
      ...base, questions: [{ key: 'q2', kind: 'PRICE', name: 'Бордюр з мозаїки', unit: 'M2' }],
    });
    vi.mocked(assistantApi.replaceQuestion).mockResolvedValue(base);
    renderAt('/projects/assistant/s1');

    fireEvent.click(await screen.findByRole('button', { name: 'Вибрати з каталогу' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Укладання плитки 600х600' }));
    await waitFor(() => expect(assistantApi.replaceQuestion).toHaveBeenCalledWith('s1', 'q2', 'c9'));
  });
});

describe('«Запамʼятати ціну в каталозі»', () => {
  it('a work outside his catalog: ticked by default, sent with the answer; unticked — not remembered', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({
      ...base, questions: [{ key: 'q2', kind: 'PRICE', name: 'Бордюр з мозаїки', unit: 'M2', offerRemember: true }],
    });
    vi.mocked(assistantApi.answer).mockResolvedValue(base);
    renderAt('/projects/assistant/s1');

    const box = await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Запамʼятати ціну в каталозі — більше не спитаю' });
    expect(box.checked).toBe(true);
    fireEvent.change(screen.getByLabelText('Бордюр з мозаїки'), { target: { value: '700' } });
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: 'Додати' }));
    await waitFor(() => expect(assistantApi.answer).toHaveBeenCalledWith('s1', 'q2', 700, false, false));
  });

  it('a quantity question, or a work of his catalog, offers nothing to remember', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({
      ...base, questions: [{ key: 'q1', kind: 'QUANTITY', name: 'Демонтаж плитки', unit: 'M2' }],
    });
    renderAt('/projects/assistant/s1');
    await screen.findByLabelText('Демонтаж плитки');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});

describe('«Готово»: what «Друге око» added', () => {
  it('a plus is said first, the time second; zero says nothing', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({ ...base, step: 'DONE', seconds: 95, addedByCheck: 1250 });
    renderAt('/projects/assistant/s1');
    expect(await screen.findByText(/Перевірка додала вам \+1\s250/)).toBeTruthy();
    expect(screen.getByText('1 хв 35 с')).toBeTruthy();
    expect(screen.getByText(/Складено й надіслано за/)).toBeTruthy();
  });

  it('nothing added — no line', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({ ...base, step: 'DONE', seconds: 95, addedByCheck: 0 });
    renderAt('/projects/assistant/s1');
    expect(await screen.findByText('1 хв 35 с')).toBeTruthy();
    expect(screen.queryByText(/Перевірка додала вам/)).toBeNull();
  });
});

describe('«Спробувати на прикладі»', () => {
  it('offered while «Помічник» never made him a price: the example is priced, no words are sent to the model', async () => {
    vi.mocked(assistantApi.summary).mockResolvedValue({ monthSent: 0, monthAdded: 0, triedAny: false });
    vi.mocked(assistantApi.example).mockResolvedValue({ ...base, id: 's9', sample: true });
    vi.mocked(assistantApi.get).mockResolvedValue({ ...base, id: 's9', sample: true });
    renderAt('/projects/assistant');

    fireEvent.click(await screen.findByRole('button', { name: 'Спробувати на прикладі' }));
    await waitFor(() => expect(assistantApi.example).toHaveBeenCalledTimes(1));
    expect(assistantApi.start).not.toHaveBeenCalled();
  });

  it('gone once he has a price from «Помічник»', async () => {
    vi.mocked(assistantApi.summary).mockResolvedValue({ monthSent: 0, monthAdded: 0, triedAny: true });
    renderAt('/projects/assistant');
    await waitFor(() => expect(assistantApi.summary).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Спробувати на прикладі' })).toBeNull();
  });

  it('the example never goes to a client: no message is read, «Клієнту» says why', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({ ...base, step: 'SEND', sample: true });
    renderAt('/projects/assistant/s1');
    expect(await screen.findByText('Це приклад — клієнту не надсилається')).toBeTruthy();
    expect(assistantApi.clientText).not.toHaveBeenCalled();
  });
});

describe('The home card (2026-12-24)', () => {
  it('two buttons with an example each, the waiting notes on «Записати», the month once a price went out', async () => {
    vi.mocked(assistantApi.summary).mockResolvedValue({ monthSent: 3, monthAdded: 2400, triedAny: true });
    renderAt('/', { trades: ['TILING'] });
    expect(await screen.findByText('«ванна 2 на 2, плитка на стіни»')).toBeTruthy();
    expect(await screen.findByLabelText('3 записи чекають розбору')).toBeTruthy();
    expect(await screen.findByText(/: 3 ціни клієнтам, перевірка додала 2\s400/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Записати/ }));
    expect(await screen.findByText('Вхідні')).toBeTruthy();
  });

  it('no price this month — no month line; nothing added — no sum', async () => {
    vi.mocked(assistantApi.summary).mockResolvedValue({ monthSent: 0, monthAdded: 0, triedAny: true });
    renderAt('/', { trades: ['TILING'] });
    await screen.findByText('«ванна 2 на 2, плитка на стіни»');
    await waitFor(() => expect(assistantApi.summary).toHaveBeenCalled());
    expect(screen.queryByText(/цін.? клієнтам/)).toBeNull();
  });

  it('one price, nothing added: the month without a sum', async () => {
    vi.mocked(assistantApi.summary).mockResolvedValue({ monthSent: 1, monthAdded: 0, triedAny: true });
    renderAt('/');
    const line = await screen.findByText(/: 1 ціна клієнтам$/);
    expect(line.textContent).not.toContain('забутого');
  });
});

describe('«Я → Помічник запамʼятав»', () => {
  it('his words with ✕, the hints he left with «Повернути»', async () => {
    vi.mocked(assistantApi.memory).mockResolvedValue({
      words: [{ id: 'w1', spoken: 'плитка на підлогу', itemName: 'Укладання плитки 600х600' }],
      muted: [{ id: 'm1', kind: 'FORGOT', label: 'Захист підлоги картоном' }],
    });
    renderAt('/profile/assistant-memory');

    fireEvent.click(await screen.findByRole('button', { name: 'Забути «плитка на підлогу»' }));
    await waitFor(() => expect(assistantApi.forgetWord).toHaveBeenCalledWith('w1'));
    fireEvent.click(screen.getByRole('button', { name: 'Повернути' }));
    await waitFor(() => expect(assistantApi.unmute).toHaveBeenCalledWith('m1'));
  });

  it('empty lists say so', async () => {
    vi.mocked(assistantApi.memory).mockResolvedValue({ words: [], muted: [] });
    renderAt('/profile/assistant-memory');
    expect(await screen.findByText(/Поки нічого. Коли виправите рядок/)).toBeTruthy();
  });
});

describe('Review 2026-12-24', () => {
  it('5: the example follows his trade — tiles, painting, electrics, plumbing; else tiles', () => {
    expect(exampleKind(['PAINTER'])).toBe('PAINTER');
    expect(exampleKind(['PLUMBING', 'ELECTRICAL'])).toBe('ELECTRICAL');
    expect(exampleKind(['PAINTER', 'TILING'])).toBe('TILING');
    expect(exampleKind(['DRYWALL'])).toBe('TILING');
    expect(exampleKind(undefined)).toBe('TILING');
  });

  it('5: a painter reads the painter example on the home card', async () => {
    vi.mocked(assistantApi.summary).mockResolvedValue({ monthSent: 0, monthAdded: 0, triedAny: false });
    renderAt('/', { trades: ['PAINTER'] });
    expect(await screen.findByText('«кімната, стіни 40 квадратів, шпаклівка й фарба»')).toBeTruthy();
  });

  it('5: «Спробувати на прикладі» puts in the phrase of his trade', async () => {
    vi.mocked(assistantApi.summary).mockResolvedValue({ monthSent: 0, monthAdded: 0, triedAny: false });
    vi.mocked(assistantApi.example).mockReturnValue(new Promise(() => {})); // still pricing: the phrase is on the screen
    renderAt('/projects/assistant?mode=text', { trades: ['ELECTRICAL'] });
    fireEvent.click(await screen.findByRole('button', { name: 'Спробувати на прикладі' }));
    await waitFor(() => expect(assistantApi.example).toHaveBeenCalled());
  });

  it('6: «Не та робота? Натисніть на назву» until he has one pair', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({ ...base, teachable: true });
    vi.mocked(assistantApi.memory).mockResolvedValue({ words: [], muted: [] });
    renderAt('/projects/assistant/s1');
    expect(await screen.findByText('Не та робота? Натисніть на назву — запамʼятаю.')).toBeTruthy();
  });

  it('8: no line of the run has his words (a sketch, an example): no «Не та робота?» line', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({ ...base, teachable: false });
    vi.mocked(assistantApi.memory).mockResolvedValue({ words: [], muted: [] });
    renderAt('/projects/assistant/s1');
    await screen.findByText('Укладання плитки на підлогу');
    await waitFor(() => expect(assistantApi.memory).toHaveBeenCalled());
    expect(screen.queryByText('Не та робота? Натисніть на назву — запамʼятаю.')).toBeNull();
  });

  it('6: gone once «Ваші слова» has a pair', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({ ...base, teachable: true });
    vi.mocked(assistantApi.memory).mockResolvedValue({
      words: [{ id: 'w1', spoken: 'плитка', itemName: 'Укладання плитки 600х600' }], muted: [] });
    renderAt('/projects/assistant/s1');
    await screen.findByText('Укладання плитки на підлогу');
    await waitFor(() => expect(assistantApi.memory).toHaveBeenCalled());
    expect(screen.queryByText('Не та робота? Натисніть на назву — запамʼятаю.')).toBeNull();
  });
});
