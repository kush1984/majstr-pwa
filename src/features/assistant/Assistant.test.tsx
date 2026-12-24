import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { AssistantPage } from './AssistantPage.tsx';
import { AssistantResumeCard } from './AssistantResumeCard.tsx';
import { assistantApi } from '@/api/assistant.ts';
import { estimateShareApi } from '@/api/portal.ts';
import type { AssistantHint, AssistantView } from '@/api/types.ts';
import { ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import { aUser } from '@/test/factories.ts';

vi.mock('@/api/assistant.ts', () => ({
  assistantApi: {
    start: vi.fn(), get: vi.fn(), open: vi.fn(), run: vi.fn(), answer: vi.fn(), toSend: vi.fn(), toCheck: vi.fn(),
    decide: vi.fn(), acceptAll: vi.fn(), setQuantity: vi.fn(),
    clientText: vi.fn(), sent: vi.fn(), dismiss: vi.fn(() => Promise.resolve()),
  },
}));
vi.mock('@/api/portal.ts', () => ({ estimateShareApi: { create: vi.fn(), markSent: vi.fn(() => Promise.resolve()) } }));
vi.mock('@/api/upgrade.ts', () => ({ upgradeApi: { click: vi.fn(() => Promise.resolve()) } }));
vi.mock('@/lib/posthog.ts', () => ({ track: vi.fn() }));
vi.mock('@/api/projects.ts', () => ({ projectsApi: { get: vi.fn(() => Promise.resolve({ id: 'p1', name: 'Кухня, Липова 3' })) } }));
vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/features/projects/markShared.ts', () => ({ markShared: vi.fn(() => Promise.resolve()) }));

const base: AssistantView = {
  id: 's1', step: 'PRICE', waitingEmail: false, heardNothing: false, projectId: 'p1', projectName: 'Ванна, Садова 14',
  estimateId: 'e1', worksTotal: 23000, materialsTotal: 0, positions: 2,
  sections: [{ name: 'Укладання плитки', total: 18000 }, { name: 'Демонтаж', total: 5000 }],
  approximate: ['демонтаж плитки'], questions: [], startedAt: '2026-12-22T10:00:00Z',
};

function renderAt(path: string, emailVerified = true) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(ME_QUERY_KEY, aUser({ emailVerified, fullName: 'Андрій' }));
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/projects/assistant" element={<AssistantPage />} />
          <Route path="/projects/assistant/:sessionId" element={<AssistantPage />} />
          <Route path="/" element={<AssistantResumeCard />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return qc;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Помічник — «Розкажи»', () => {
  it('without a microphone it is a field with the keyboard hint; the words start a run and the price opens', async () => {
    vi.mocked(assistantApi.start).mockResolvedValue(base);
    vi.mocked(assistantApi.get).mockResolvedValue(base);
    renderAt('/projects/assistant');

    expect(screen.getByText(/натисніть 🎤 на клавіатурі/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Що робимо'), { target: { value: 'Садова 14, ванна два на два' } });
    fireEvent.click(screen.getByRole('button', { name: 'Скласти ціну ›' }));

    await waitFor(() => expect(assistantApi.start).toHaveBeenCalledWith('Садова 14, ванна два на два', undefined, expect.any(String)));
    expect(await screen.findByText('Ціна для клієнта')).toBeTruthy();
    expect(screen.getByText(/≈/)).toBeTruthy();
    expect(screen.getByText(/поставив орієнтовну ринкову: демонтаж плитки/)).toBeTruthy();
  });

  it('an existing object passes its id, so the estimate lands on it', async () => {
    vi.mocked(assistantApi.start).mockResolvedValue(base);
    vi.mocked(assistantApi.get).mockResolvedValue(base);
    renderAt('/projects/assistant?project=p1');
    fireEvent.change(screen.getByLabelText('Що робимо'), { target: { value: 'кухня фартух' } });
    fireEvent.click(screen.getByRole('button', { name: 'Скласти ціну ›' }));
    await waitFor(() => expect(assistantApi.start).toHaveBeenCalledWith('кухня фартух', 'p1', expect.any(String)));
  });

  it("from his object the screen names it and asks only for the job — not «Новий об'єкт»", async () => {
    renderAt('/projects/assistant?project=p1');
    expect(await screen.findByText('Кухня, Липова 3')).toBeTruthy();
    expect(screen.getByText('Розкажіть, що зробити')).toBeTruthy();
    expect(screen.queryByText("Новий об'єкт")).toBeNull();
  });

  it('an unconfirmed email waits with the words kept — never a dead end', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({ ...base, step: 'TELL', waitingEmail: true, estimateId: null });
    vi.mocked(assistantApi.run).mockResolvedValue(base);
    renderAt('/projects/assistant/s1', false);
    expect(await screen.findByText('Підтвердьте пошту — лист уже надіслано')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Надіслати ще раз' })).toBeTruthy();
    expect(assistantApi.run).not.toHaveBeenCalled();
  });

  it('once the email is confirmed, the kept words make the price by themselves', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({ ...base, step: 'TELL', waitingEmail: true, estimateId: null });
    vi.mocked(assistantApi.run).mockResolvedValue(base);
    renderAt('/projects/assistant/s1', true);
    await waitFor(() => expect(assistantApi.run).toHaveBeenCalledWith('s1'));
    expect(await screen.findByText('Ціна для клієнта')).toBeTruthy();
  });
});

describe('Помічник — «Ціна»', () => {
  it('a thing it did not hear takes one number, or is left out', async () => {
    const asked = { ...base, questions: [{ key: 'q1', kind: 'QUANTITY' as const, name: 'плитка на підлогу', unit: 'M2' }] };
    vi.mocked(assistantApi.get).mockResolvedValue(asked);
    vi.mocked(assistantApi.answer).mockResolvedValue({ ...base, positions: 3 });
    renderAt('/projects/assistant/s1');

    expect(await screen.findByText(/Ще 1 число — і ціна готова/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('плитка на підлогу'), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Додати' }));
    await waitFor(() => expect(assistantApi.answer).toHaveBeenCalledWith('s1', 'q1', 4, false));
  });

  it('an area said once for another job is pre-filled and named — he still taps «Додати»', async () => {
    const asked = { ...base, questions: [{ key: 'q2', kind: 'QUANTITY' as const, name: 'монтаж нової плитки', unit: 'M2',
      suggested: 14, suggestedFrom: 'Демонтаж плитки' }] };
    vi.mocked(assistantApi.get).mockResolvedValue(asked);
    vi.mocked(assistantApi.answer).mockResolvedValue(base);
    renderAt('/projects/assistant/s1');

    expect(await screen.findByText('Як у «Демонтаж плитки» — перевірте й додайте.')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('монтаж нової плитки').value).toBe('14');
    expect(assistantApi.answer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Додати' }));
    await waitFor(() => expect(assistantApi.answer).toHaveBeenCalledWith('s1', 'q2', 14, false));
  });

  it('«Далі — перевірити» opens «Друге око»', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue(base);
    vi.mocked(assistantApi.toCheck).mockResolvedValue({
      ...base, step: 'CHECK', secondEye: { visible: [], teasedCount: 0, teasedAmount: 0, full: true },
    });
    renderAt('/projects/assistant/s1');
    fireEvent.click(await screen.findByRole('button', { name: 'Далі — перевірити ›' }));
    expect(await screen.findByText('Все сходиться — нічого не знайшов.')).toBeTruthy();
  });
});

const hint = (over: Partial<AssistantHint> = {}): AssistantHint => ({
  id: 'h1', kind: 'FORGOT', title: 'Захист підлоги картоном', amount: 120, state: 'SHOWN', quantityEditable: true,
  quantity: 4, unit: 'M2', ...over,
});
const eye = (visible: AssistantHint[], teasedCount = 0, teasedAmount = 0, full = true) =>
  ({ visible, teasedCount, teasedAmount, full });

describe('Помічник — «Ціна»: what was heard, corrected on the row', () => {
  const withLines: AssistantView = {
    ...base,
    sections: [{ name: 'Підготовчі роботи', total: 3500 }],
    lines: [{ itemId: 'i1', section: 'Підготовчі роботи', name: 'Демонтаж плитки', quantity: 14, unit: 'M2', unitPrice: 250, total: 3500 }],
    approximate: [],
  };

  it('a line shows its quantity and price; tapping the number corrects it', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue(withLines);
    vi.mocked(assistantApi.setQuantity).mockResolvedValue(withLines);
    renderAt('/projects/assistant/s1');

    fireEvent.click(await screen.findByRole('button', { name: 'Скільки — Демонтаж плитки' }));
    fireEvent.change(screen.getByLabelText('Скільки — Демонтаж плитки'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(() => expect(assistantApi.setQuantity).toHaveBeenCalledWith('s1', 'i1', 12));
  });

  it('once the quantity is answered, the price question starts empty — never the quantity as a price', async () => {
    const asked = (kind: 'QUANTITY' | 'PRICE') => ({ ...withLines, questions: [{ key: 'q1', kind, name: 'Фарбування стін', unit: 'M2' }] });
    vi.mocked(assistantApi.get).mockResolvedValue(asked('QUANTITY'));
    vi.mocked(assistantApi.answer).mockResolvedValue(asked('PRICE'));
    renderAt('/projects/assistant/s1');

    fireEvent.change(await screen.findByLabelText('Фарбування стін'), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Додати' }));
    expect(await screen.findByText(/ціна за м²/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Фарбування стін').value).toBe('');
  });

  it('a view-only object says so before he speaks', async () => {
    const { projectsApi } = await import('@/api/projects.ts');
    vi.mocked(projectsApi.get).mockResolvedValueOnce({ id: 'p1', name: 'Санвуз', readOnly: true } as never);
    renderAt('/projects/assistant?project=p1');
    expect(await screen.findByText(/Лише перегляд/)).toBeTruthy();
  });
});

describe('Помічник — «Перевірка» («Друге око»)', () => {
  it('a card whose floor was not said asks the number; «Додати всі» counts only what has one; no «≈ 0 ₴»', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({
      ...base, step: 'CHECK',
      secondEye: eye([hint({ id: 'h1' }), hint({ id: 'h2', title: 'Ґрунтування поверхні' }),
        hint({ id: 'h3', title: 'Гідроізоляція', quantity: null, amount: 0, price: 174 })], 0, 0, true),
    });
    renderAt('/projects/assistant/s1');

    expect(await screen.findByText(/174 ₴ за м²/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Додати всі 2/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Гідроізоляція/), { target: { value: '5' } });
    expect(await screen.findByText('+ 870 ₴')).toBeTruthy();
  });

  it('FREE teaser without a known sum does not promise «≈ 0 ₴»', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({ ...base, step: 'CHECK', secondEye: eye([hint()], 3, 0, false) });
    renderAt('/projects/assistant/s1');
    expect(await screen.findByText('Ще 3 підказки — у PRO.')).toBeTruthy();
  });

  it('FREE: two hints in full, the rest as a count and a sum behind PRO', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({
      ...base, step: 'CHECK',
      secondEye: eye([hint(), hint({ id: 'h2', kind: 'CHEAP', title: 'Укладання плитки',
        detail: 'у тебе 950 ₴, в області зазвичай 1 200 ₴ (5 майстрів)', quantityEditable: false, amount: 1000 })],
      2, 1300, false),
    });
    renderAt('/projects/assistant/s1');
    expect(await screen.findByText('Схоже, забули')).toBeTruthy();
    expect(screen.getByText('Дешевше за ринок')).toBeTruthy();
    expect(screen.getByText(/≈ 1\s300 ₴ ще в 2 підказках — у PRO/)).toBeTruthy();
    expect(screen.queryByText(/Додати всі/)).toBeNull();
  });

  it('«Так» sends his changed quantity; the card then says it was added', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({ ...base, step: 'CHECK', secondEye: eye([hint()]) });
    vi.mocked(assistantApi.decide).mockResolvedValue({ ...base, step: 'CHECK', secondEye: eye([hint({ state: 'ACCEPTED' })]) });
    renderAt('/projects/assistant/s1');
    fireEvent.change(await screen.findByLabelText('Скільки: Захист підлоги картоном'), { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Так' }));
    await waitFor(() => expect(assistantApi.decide).toHaveBeenCalledWith('s1', 'h1', true, 6));
    expect(await screen.findByText('✓ Додано в кошторис')).toBeTruthy();
  });

  it('PRO: «Додати всі» when two or more are open, then on to the client', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({
      ...base, step: 'CHECK', secondEye: eye([hint(), hint({ id: 'h2', title: 'Прибирання' })]),
    });
    vi.mocked(assistantApi.acceptAll).mockResolvedValue({
      ...base, step: 'CHECK',
      secondEye: eye([hint({ state: 'ACCEPTED' }), hint({ id: 'h2', title: 'Прибирання', state: 'ACCEPTED' })]),
    });
    vi.mocked(assistantApi.toSend).mockResolvedValue({ ...base, step: 'SEND' });
    vi.mocked(assistantApi.clientText).mockResolvedValue('Добрий день! Ванна, Садова 14:\nРазом роботи: 23 000 ₴.');
    renderAt('/projects/assistant/s1');
    fireEvent.click(await screen.findByRole('button', { name: 'Додати всі 2 підказки' }));
    await waitFor(() => expect(assistantApi.acceptAll).toHaveBeenCalledWith('s1'));
    fireEvent.click(screen.getByRole('button', { name: 'Далі — клієнту ›' }));
    expect(await screen.findByText(/Разом роботи: 23 000 ₴/)).toBeTruthy();
  });
});

describe('Помічник — «Клієнту»', () => {
  it('a copied text is sent as TEXT — the estimate stays a draft on the server', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({ ...base, step: 'SEND' });
    vi.mocked(assistantApi.clientText).mockResolvedValue('Добрий день!\nРазом роботи: 23 000 ₴.');
    vi.mocked(assistantApi.sent).mockResolvedValue({ ...base, step: 'DONE', seconds: 192 });
    Object.assign(navigator, { clipboard: { writeText: vi.fn(() => Promise.resolve()) } });
    renderAt('/projects/assistant/s1');

    await screen.findByText(/Разом роботи: 23 000 ₴/);
    fireEvent.click(screen.getByRole('button', { name: 'Скопіювати текст' }));
    await waitFor(() => expect(assistantApi.sent).toHaveBeenCalledWith('s1', 'TEXT'));
    expect(await screen.findByText('Ціну надіслано!')).toBeTruthy();
    expect(screen.getByText('3 хв 12 с')).toBeTruthy();
  });

  it('the signing link is an opt-in tick: minted first, then the share marks the estimate sent', async () => {
    vi.mocked(assistantApi.get).mockResolvedValue({ ...base, step: 'SEND' });
    vi.mocked(assistantApi.clientText).mockResolvedValue('Добрий день!');
    vi.mocked(estimateShareApi.create).mockResolvedValue({ url: 'https://majstr.pro/portal/?t=abc' } as never);
    vi.mocked(assistantApi.sent).mockResolvedValue({ ...base, step: 'DONE', seconds: 40 });
    const { markShared } = await import('@/features/projects/markShared.ts');
    Object.assign(navigator, { clipboard: { writeText: vi.fn(() => Promise.resolve()) } });
    renderAt('/projects/assistant/s1');

    const tick = await screen.findByRole('checkbox');
    expect((tick as HTMLInputElement).checked).toBe(false);
    fireEvent.click(tick);
    expect(await screen.findByText(/Підтвердити ціну: https:\/\/majstr\.pro\/portal\/\?t=abc/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Скопіювати текст' }));
    await waitFor(() => expect(assistantApi.sent).toHaveBeenCalledWith('s1', 'LINK'));
    expect(markShared).toHaveBeenCalledWith(expect.anything(), 'estimate', 'e1');
  });
});

describe('«Продовжити — крок N з 4» on the home screen', () => {
  it('shows the run he left and where it stands; «✕» puts it away', async () => {
    vi.mocked(assistantApi.open).mockResolvedValue({ ...base, step: 'PRICE' });
    renderAt('/');
    expect(await screen.findByRole('button', { name: 'Продовжити — крок 2 з 4' })).toBeTruthy();
    expect(screen.getByText('Ціну складено — лишилось перевірити й надіслати')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Прибрати' }));
    await waitFor(() => expect(assistantApi.dismiss).toHaveBeenCalledWith('s1'));
  });

  it('nothing open — nothing shown', async () => {
    vi.mocked(assistantApi.open).mockResolvedValue(null);
    renderAt('/');
    await waitFor(() => expect(assistantApi.open).toHaveBeenCalled());
    expect(screen.queryByText(/Продовжити/)).toBeNull();
  });
});
