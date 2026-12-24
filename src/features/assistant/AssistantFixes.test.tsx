import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { AssistantPage } from './AssistantPage.tsx';
import { assistantApi } from '@/api/assistant.ts';
import { projectsApi } from '@/api/projects.ts';
import type { AssistantView } from '@/api/types.ts';
import { ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import { aUser } from '@/test/factories.ts';

vi.mock('@/api/assistant.ts', () => ({
  assistantApi: {
    start: vi.fn(), get: vi.fn(), open: vi.fn(), run: vi.fn(), chooseProject: vi.fn(), toCheck: vi.fn(),
    dismiss: vi.fn(() => Promise.resolve()),
  },
}));
vi.mock('@/api/projects.ts', () => ({ projectsApi: { get: vi.fn(), list: vi.fn() } }));
vi.mock('@/api/upgrade.ts', () => ({ upgradeApi: { click: vi.fn(() => Promise.resolve()) } }));
vi.mock('@/lib/posthog.ts', () => ({ track: vi.fn() }));
vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const told: AssistantView = {
  id: 's1', step: 'TELL', waitingEmail: false, heardNothing: false, positions: 0, sections: [], approximate: [],
  questions: [], startedAt: '2026-12-23T10:00:00Z',
};
const priced: AssistantView = {
  ...told, step: 'PRICE', projectId: 'p1', projectName: 'Садова 14', estimateId: 'e1', worksTotal: 18000, positions: 1,
};

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(ME_QUERY_KEY, aUser({ emailVerified: true, fullName: 'Андрій' }));
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/projects/assistant" element={<><AssistantPage /><Where /></>} />
          <Route path="/projects/assistant/:sessionId" element={<><AssistantPage /><Where /></>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(projectsApi.list).mockResolvedValue([]);
});

describe('Помічник — об\'єкт і спроба (owner fixes 2026-12-23)', () => {
  it('a failed attempt reads back ITS OWN run only; none on the server → the words stay in the field', async () => {
    vi.mocked(assistantApi.start).mockRejectedValue({ isAxiosError: true, response: { status: 500, data: {} } });
    vi.mocked(assistantApi.get).mockRejectedValue({ isAxiosError: true, response: { status: 404, data: {} } });
    renderAt('/projects/assistant?mode=text');

    fireEvent.change(screen.getByLabelText('Що робимо'), { target: { value: 'Садова 14, ванна' } });
    fireEvent.click(screen.getByRole('button', { name: 'Скласти ціну ›' }));

    await waitFor(() => expect(assistantApi.get).toHaveBeenCalled());
    const attempt = vi.mocked(assistantApi.start).mock.calls[0][2];
    expect(vi.mocked(assistantApi.get).mock.calls[0][0]).toBe(attempt);
    expect(assistantApi.open).not.toHaveBeenCalled();
    expect(screen.getByLabelText<HTMLTextAreaElement>('Що робимо').value).toBe('Садова 14, ванна');
    expect(screen.getByTestId('where').textContent).toBe('/projects/assistant?mode=text');
  });

  it('a failed attempt whose run IS on the server opens that run', async () => {
    vi.mocked(assistantApi.start).mockRejectedValue({ isAxiosError: true, response: { status: 503, data: {} } });
    vi.mocked(assistantApi.get).mockImplementation((id: string) => Promise.resolve({ ...told, id }));
    renderAt('/projects/assistant?mode=text');
    fireEvent.change(screen.getByLabelText('Що робимо'), { target: { value: 'Садова 14, ванна' } });
    fireEvent.click(screen.getByRole('button', { name: 'Скласти ціну ›' }));

    const attempt = await waitFor(() => {
      const a = vi.mocked(assistantApi.start).mock.calls[0]?.[2];
      expect(a).toBeTruthy();
      return a as string;
    });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(`/projects/assistant/${attempt}`));
  });

  it('what he said names his object: «Додати в «…»» or «Ні, новий обʼєкт», a view-only one says why', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({ ...told, choices: [
      { projectId: 'p9', name: 'Квартира, Садова 14', address: 'вул. Садова 14', readOnly: false },
      { projectId: 'p8', name: 'Садова 14, гараж', readOnly: true },
    ] });
    vi.mocked(assistantApi.chooseProject).mockResolvedValue(priced);
    renderAt('/projects/assistant/s1');

    expect(await screen.findByText('Це один з ваших обʼєктів?')).toBeTruthy();
    expect(screen.getByText('Лише перегляд на безкоштовному плані — сюди кошторис не додати')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Додати в «Квартира, Садова 14»/ }));
    await waitFor(() => expect(assistantApi.chooseProject).toHaveBeenCalledWith('s1', 'p9'));
  });

  it('«Ні, новий обʼєкт» asks for a new one', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({ ...told, choices: [
      { projectId: 'p9', name: 'Квартира, Садова 14', readOnly: false }] });
    vi.mocked(assistantApi.chooseProject).mockResolvedValue(priced);
    renderAt('/projects/assistant/s1');
    fireEvent.click(await screen.findByRole('button', { name: 'Ні, новий обʼєкт' }));
    await waitFor(() => expect(assistantApi.chooseProject).toHaveBeenCalledWith('s1', null));
  });

  it('a fresh start offers «У наявний»: his live objects only, a tap puts the run into it', async () => {
    vi.mocked(projectsApi.list).mockResolvedValue([
      { id: 'p1', name: 'Садова 14', stage: 'IN_PROGRESS' },
      { id: 'p2', name: 'Приклад: ванна', stage: 'IN_PROGRESS', sample: true },
      { id: 'p3', name: 'Стара кухня', stage: 'COMPLETED' },
    ] as never);
    renderAt('/projects/assistant?mode=text');

    fireEvent.click(screen.getByRole('radio', { name: 'У наявний' }));
    expect(await screen.findByText('Садова 14')).toBeTruthy();
    expect(screen.queryByText('Приклад: ванна')).toBeNull();
    expect(screen.queryByText('Стара кухня')).toBeNull();
    fireEvent.click(screen.getByText('Садова 14'));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/projects/assistant?project=p1&mode=text'));
  });

  it('opened for his object: never «Новий обʼєкт», also while the object loads or fails', async () => {
    vi.mocked(projectsApi.get).mockReturnValue(new Promise(() => undefined));
    renderAt('/projects/assistant?project=p1&mode=text');
    expect(screen.queryByText('Новий обʼєкт')).toBeNull();
    expect(screen.queryByText("Новий об'єкт")).toBeNull();
    expect(screen.getByText('Обʼєкт')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'У наявний' })).toBeNull();
  });

  it('another request is reading the words: a wait, never a second «Скласти ціну»', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({ ...told, busy: true });
    renderAt('/projects/assistant/s1');
    expect(await screen.findByText(/Складаю|Читаю|Рахую/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Скласти ціну ›' })).toBeNull();
  });
});

describe('Помічник — the attempt after a dropped connection (owner, 2026-12-24)', () => {
  it('the run of this attempt is opened at ANY step: start failed, but the server had priced it', async () => {
    vi.mocked(assistantApi.start).mockRejectedValue({ isAxiosError: true, response: { status: 502, data: {} } });
    vi.mocked(assistantApi.get).mockImplementation((id: string) => Promise.resolve({ ...priced, id }));
    renderAt('/projects/assistant?mode=text');
    fireEvent.change(screen.getByLabelText('Що робимо'), { target: { value: 'Садова 14, ванна' } });
    fireEvent.click(screen.getByRole('button', { name: 'Скласти ціну ›' }));

    await waitFor(() => expect(screen.getByTestId('where').textContent).toMatch(/^\/projects\/assistant\/[0-9a-f-]{36}$/));
    const attempt = vi.mocked(assistantApi.start).mock.calls[0][2];
    expect(screen.getByTestId('where').textContent).toBe('/projects/assistant/' + attempt);
    // nothing failed on the server: no error is shown
    const { toast } = await import('@/hooks/useToast.ts');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('start and its read-back both failed: the same words again go with the SAME id; other words — a new one', async () => {
    vi.mocked(assistantApi.start).mockRejectedValue({ isAxiosError: true, response: { status: 502, data: {} } });
    vi.mocked(assistantApi.get).mockRejectedValue({ isAxiosError: true, response: { status: 502, data: {} } });
    renderAt('/projects/assistant?mode=text');
    fireEvent.change(screen.getByLabelText('Що робимо'), { target: { value: 'Садова 14, ванна' } });
    fireEvent.click(screen.getByRole('button', { name: 'Скласти ціну ›' }));
    await waitFor(() => expect(assistantApi.get).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Скласти ціну ›' }));
    await waitFor(() => expect(assistantApi.start).toHaveBeenCalledTimes(2));
    const [first, second] = vi.mocked(assistantApi.start).mock.calls.map((c) => c[2]);
    expect(second).toBe(first);
    await waitFor(() => expect(assistantApi.get).toHaveBeenCalledTimes(2));

    fireEvent.change(screen.getByLabelText('Що робимо'), { target: { value: 'Садова 14, ванна і кухня' } });
    fireEvent.click(screen.getByRole('button', { name: 'Скласти ціну ›' }));
    await waitFor(() => expect(assistantApi.start).toHaveBeenCalledTimes(3));
    expect(vi.mocked(assistantApi.start).mock.calls[2][2]).not.toBe(first);
  });
});

describe('Помічник — an older browser (deep review A5)', () => {
  it('starts without crypto.randomUUID (Safari before 15.4): the attempt id comes from newUuid()', async () => {
    const original = crypto.randomUUID;
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
    try {
      vi.mocked(assistantApi.start).mockResolvedValue(priced);
      renderAt('/projects/assistant?mode=text');
      fireEvent.change(screen.getByLabelText('Що робимо'), { target: { value: 'Садова 14, ванна' } });
      fireEvent.click(screen.getByRole('button', { name: 'Скласти ціну ›' }));
      await waitFor(() => expect(assistantApi.start).toHaveBeenCalled());
      expect(vi.mocked(assistantApi.start).mock.calls[0][2]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: original, configurable: true });
    }
  });
});

describe('Помічник — «Ціна»: роботи без числа не губляться мовчки', () => {
  it('questions left: a sheet names them; «Повернутись» stays, «Далі без них» goes on', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({ ...priced, questions: [
      { key: 'q1', kind: 'QUANTITY', name: 'Демонтаж плитки', unit: 'M2' },
      { key: 'q2', kind: 'PRICE', name: 'Монтаж інсталяції', unit: 'PIECE' },
    ] });
    vi.mocked(assistantApi.toCheck).mockResolvedValue({ ...priced, step: 'CHECK' });
    renderAt('/projects/assistant/s1');

    fireEvent.click(await screen.findByRole('button', { name: 'Далі — перевірити ›' }));
    expect(screen.getByText('Ці роботи не ввійдуть у ціну:')).toBeTruthy();
    expect(screen.getAllByText('Монтаж інсталяції').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Повернутись' }));
    expect(assistantApi.toCheck).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Далі — перевірити ›' }));
    fireEvent.click(screen.getByRole('button', { name: 'Далі без них' }));
    await waitFor(() => expect(assistantApi.toCheck).toHaveBeenCalledWith('s1'));
  });

  it('nothing left: straight on', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue(priced);
    vi.mocked(assistantApi.toCheck).mockResolvedValue({ ...priced, step: 'CHECK' });
    renderAt('/projects/assistant/s1');
    fireEvent.click(await screen.findByRole('button', { name: 'Далі — перевірити ›' }));
    await waitFor(() => expect(assistantApi.toCheck).toHaveBeenCalledWith('s1'));
  });
});
