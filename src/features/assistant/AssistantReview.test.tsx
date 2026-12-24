import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { AssistantPage } from './AssistantPage.tsx';
import { AssistantResumeCard } from './AssistantResumeCard.tsx';
import { assistantApi } from '@/api/assistant.ts';
import { estimateShareApi } from '@/api/portal.ts';
import { estimatesApi } from '@/api/estimates.ts';
import type { AssistantHint, AssistantView } from '@/api/types.ts';
import { ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import { aUser } from '@/test/factories.ts';
import { markShared } from '@/features/projects/markShared.ts';

vi.mock('@/api/assistant.ts', () => ({
  assistantApi: {
    start: vi.fn(), get: vi.fn(), open: vi.fn(), run: vi.fn(), answer: vi.fn(), toSend: vi.fn(), toCheck: vi.fn(),
    decide: vi.fn(), acceptAll: vi.fn(), setQuantity: vi.fn(), back: vi.fn(),
    clientText: vi.fn(), sent: vi.fn(), dismiss: vi.fn(() => Promise.resolve()),
  },
}));
vi.mock('@/api/portal.ts', () => ({ estimateShareApi: { create: vi.fn(), markSent: vi.fn(() => Promise.resolve()) } }));
vi.mock('@/api/estimates.ts', () => ({ estimatesApi: { fetchPdf: vi.fn() } }));
vi.mock('@/api/upgrade.ts', () => ({ upgradeApi: { click: vi.fn(() => Promise.resolve()) } }));
vi.mock('@/lib/posthog.ts', () => ({ track: vi.fn() }));
vi.mock('@/api/projects.ts', () => ({ projectsApi: { get: vi.fn(() => Promise.resolve({ id: 'p1', name: 'Ванна' })) } }));
vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/features/projects/markShared.ts', () => ({ markShared: vi.fn(() => Promise.resolve()) }));

const base: AssistantView = {
  id: 's1', step: 'SEND', waitingEmail: false, heardNothing: false, projectId: 'p1', projectName: 'Ванна, Садова 14',
  estimateId: 'e1', worksTotal: 23000, materialsTotal: 0, positions: 2,
  sections: [{ name: 'Укладання плитки', total: 18000 }], approximate: [], questions: [], startedAt: '2026-12-22T10:00:00Z',
};

const hint = (over: Partial<AssistantHint> = {}): AssistantHint => ({
  id: 'h1', kind: 'FORGOT', title: 'Захист підлоги', amount: 120, state: 'SHOWN', quantityEditable: false, ...over,
});
const eye = (visible: AssistantHint[]) => ({ visible, teasedCount: 0, teasedAmount: 0, full: true });

let qc: QueryClient;
function renderAt(path: string) {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(ME_QUERY_KEY, aUser({ emailVerified: true, fullName: 'Андрій' }));
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/projects/assistant/:sessionId" element={<AssistantPage />} />
          <Route path="/" element={<AssistantResumeCard />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(navigator, { clipboard: { writeText: vi.fn(() => Promise.resolve()) }, share: undefined, canShare: undefined });
});

describe('«Клієнту» (owner fixes 2026-12-23, 6)', () => {
  it('a link ticked and then unticked is not in the text, and nothing is marked sent', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue(base);
    vi.mocked(assistantApi.clientText).mockResolvedValue('Добрий день!');
    vi.mocked(estimateShareApi.create).mockResolvedValue({ url: 'https://majstr.pro/portal/?t=abc' } as never);
    vi.mocked(assistantApi.sent).mockResolvedValue({ ...base, step: 'DONE', seconds: 40 });
    renderAt('/projects/assistant/s1');

    const tick = await screen.findByRole('checkbox');
    fireEvent.click(tick);
    await screen.findByText(/t=abc/);
    fireEvent.click(tick);
    await waitFor(() => expect(screen.queryByText(/t=abc/)).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Скопіювати текст' }));

    await waitFor(() => expect(assistantApi.sent).toHaveBeenCalledWith('s1', 'TEXT'));
    expect(vi.mocked(navigator.clipboard.writeText).mock.calls[0][0]).not.toContain('t=abc');
    expect(markShared).not.toHaveBeenCalled();
  });

  it('a PDF after a link was minted: sent as PDF, the estimate is NOT marked sent', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue(base);
    vi.mocked(assistantApi.clientText).mockResolvedValue('Добрий день!');
    vi.mocked(estimateShareApi.create).mockResolvedValue({ url: 'https://majstr.pro/portal/?t=abc' } as never);
    vi.mocked(estimatesApi.fetchPdf).mockResolvedValue({ url: 'blob:pdf', revoke: vi.fn(), blob: new Blob(['%PDF']) });
    // fetch(blob:…) is refused by the CSP in the app: a test where it would throw proves it is not called.
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('fetch must not be called for the PDF'))));
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    vi.mocked(assistantApi.sent).mockResolvedValue({ ...base, step: 'DONE', seconds: 40 });
    renderAt('/projects/assistant/s1');

    fireEvent.click(await screen.findByRole('checkbox'));
    await screen.findByText(/t=abc/);
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    await waitFor(() => expect(estimatesApi.fetchPdf).toHaveBeenCalledWith('e1'));
    const send = screen.getByRole('button', { name: /Надіслати \(Viber/ });
    await waitFor(() => expect((send as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(send);

    await waitFor(() => expect(assistantApi.sent).toHaveBeenCalledWith('s1', 'PDF'));
    expect(markShared).not.toHaveBeenCalled();
    open.mockRestore();
    vi.unstubAllGlobals();
  });

  it('the client text is read again on every visit to the step, never shown from the cache', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue(base);
    vi.mocked(assistantApi.clientText).mockResolvedValueOnce('Разом роботи: 23 000 ₴.');
    renderAt('/projects/assistant/s1');
    await screen.findByText('Разом роботи: 23 000 ₴.');

    // Back to «Перевірка», a price changed there, forward again.
    vi.mocked(assistantApi.back).mockResolvedValue({ ...base, step: 'CHECK', secondEye: eye([]) });
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    await screen.findByRole('button', { name: 'Далі — клієнту ›' });
    vi.mocked(assistantApi.toSend).mockResolvedValue(base);
    vi.mocked(assistantApi.clientText).mockResolvedValueOnce('Разом роботи: 25 000 ₴.');
    fireEvent.click(screen.getByRole('button', { name: 'Далі — клієнту ›' }));

    expect(await screen.findByText('Разом роботи: 25 000 ₴.')).toBeTruthy();
    expect(screen.queryByText('Разом роботи: 23 000 ₴.')).toBeNull();
  });
});

describe('«Ціна»: one answer at a time (7)', () => {
  it('while one answer saves, the other buttons wait', async () => {
    const asked: AssistantView = {
      ...base, step: 'PRICE',
      questions: [
        { key: 'q1', name: 'Фарбування стелі', kind: 'QUANTITY', unit: 'M2' },
        { key: 'q2', name: 'Шпаклівка стін', kind: 'QUANTITY', unit: 'M2' },
      ],
    };
    vi.mocked(assistantApi.get).mockResolvedValue(asked);
    let done: (v: AssistantView) => void = () => {};
    vi.mocked(assistantApi.answer).mockReturnValue(new Promise((r) => { done = r; }));
    renderAt('/projects/assistant/s1');

    fireEvent.change(await screen.findByLabelText('Фарбування стелі'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Шпаклівка стін'), { target: { value: '9' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Додати' })[0]);

    await waitFor(() => expect(assistantApi.answer).toHaveBeenCalledTimes(1));
    for (const b of screen.getAllByRole('button', { name: /^(Додати|Не треба)$/ })) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
    }
    fireEvent.click(screen.getAllByRole('button', { name: 'Додати' })[1]);
    expect(assistantApi.answer).toHaveBeenCalledTimes(1);
    done({ ...asked, questions: [asked.questions[1]] });
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Додати' }).disabled).toBe(false));
  });
});

describe('The way back (8)', () => {
  it('«Назад»: Клієнту → Перевірка → Ціна, then the object', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue(base);
    vi.mocked(assistantApi.clientText).mockResolvedValue('Добрий день!');
    renderAt('/projects/assistant/s1');
    await screen.findByText('Добрий день!');

    vi.mocked(assistantApi.back).mockResolvedValueOnce({ ...base, step: 'CHECK', secondEye: eye([hint({ state: 'REJECTED' })]) });
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    await waitFor(() => expect(assistantApi.back).toHaveBeenLastCalledWith('s1', 'CHECK'));
    await screen.findByRole('button', { name: 'Далі — клієнту ›' });

    vi.mocked(assistantApi.back).mockResolvedValueOnce({ ...base, step: 'PRICE' });
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    await waitFor(() => expect(assistantApi.back).toHaveBeenLastCalledWith('s1', 'PRICE'));
    expect(assistantApi.back).toHaveBeenCalledTimes(2);
  });

  it('a step passed, tapped at the top, goes back to it; «Розкажи» does not', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue(base);
    vi.mocked(assistantApi.clientText).mockResolvedValue('Добрий день!');
    vi.mocked(assistantApi.back).mockResolvedValue({ ...base, step: 'PRICE' });
    renderAt('/projects/assistant/s1');
    await screen.findByText('Добрий день!');

    expect(screen.queryByRole('button', { name: 'Назад на «Розкажіть»' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Назад на «Ціна»' }));
    await waitFor(() => expect(assistantApi.back).toHaveBeenCalledWith('s1', 'PRICE'));
  });
});

describe('«Продовжити» on «Перевірка» (10)', () => {
  it('says «Перевірив» only once no hint waits for him', async () => {
    vi.mocked(assistantApi.open).mockResolvedValue({ ...base, step: 'CHECK', secondEye: eye([hint()]) });
    renderAt('/');
    expect(await screen.findByText('Лишилось вирішити підказки й надіслати')).toBeTruthy();
    expect(screen.queryByText(/Перевірив/)).toBeNull();
    cleanup();

    vi.mocked(assistantApi.open).mockResolvedValue({ ...base, step: 'CHECK', secondEye: eye([hint({ state: 'ACCEPTED' })]) });
    renderAt('/');
    expect(await screen.findByText('Перевірено — лишилось надіслати клієнту')).toBeTruthy();
  });
});
