import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import i18n from '@/lib/i18n.ts';
import { NudgeCard } from './NudgeCard.tsx';
import { NudgeSettingsPage } from './NudgeSettingsPage.tsx';
import { reminderText, viewedWhen } from './reminderText.ts';
import { nudgesApi } from '@/api/nudges.ts';
import { estimatesApi } from '@/api/estimates.ts';
import { actPortalApi, estimateShareApi } from '@/api/portal.ts';
import type { NudgeView } from '@/api/types.ts';
import { ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import { aUser } from '@/test/factories.ts';

vi.mock('@/api/nudges.ts', () => ({
  nudgesApi: {
    current: vi.fn(), snooze: vi.fn(() => Promise.resolve()), mute: vi.fn(() => Promise.resolve()),
    unmute: vi.fn(), acted: vi.fn(() => Promise.resolve()), prefs: vi.fn(), setEnabled: vi.fn(),
  },
}));
vi.mock('@/api/estimates.ts', () => ({ estimatesApi: { agreeOffline: vi.fn(() => Promise.resolve({})) } }));
vi.mock('@/api/portal.ts', () => ({
  estimateShareApi: { create: vi.fn(() => Promise.resolve({ url: 'https://majstr.pro/p?t=abc' })) },
  actPortalApi: { publish: vi.fn(() => Promise.resolve({ url: 'https://majstr.pro/p?a=xyz' })) },
}));
vi.mock('@/lib/posthog.ts', () => ({ track: vi.fn() }));
vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const silent: NudgeView = {
  kind: 'CLIENT_SILENT', entityId: 'e1', projectId: 'p1', projectName: 'Садова 14', since: '2026-12-21T10:00:00Z',
  days: 2, clientViewedAt: new Date().toISOString(), hasLink: true,
};

function renderAt(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(ME_QUERY_KEY, aUser({ fullName: 'Андрій' }));
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={node} />
          <Route path="/projects/:id" element={<p>object opened</p>} />
          <Route path="/estimates/:id" element={<p>estimate opened</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());

describe('Підказки — картка на головній', () => {
  it('a silent client: when it was sent, that he opened it, and the ways on', async () => {
    vi.mocked(nudgesApi.current).mockResolvedValue(silent);
    renderAt(<NudgeCard />);
    expect(await screen.findByText('Клієнт мовчить')).toBeTruthy();
    expect(screen.getByText('Садова 14')).toBeTruthy();
    expect(screen.getByText('Ціну надіслано 2 дні тому · відкрито сьогодні, не підписано')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Нагадати клієнту' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Погоджено' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Завтра' })).toBeTruthy();
  });

  it('«Завтра» puts it away; «⋯» offers both mutes', async () => {
    vi.mocked(nudgesApi.current).mockResolvedValueOnce(silent).mockResolvedValue(null);
    renderAt(<NudgeCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Інші дії' }));
    expect(screen.getByRole('button', { name: 'Не нагадувати про цей кошторис' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Не нагадувати про такі' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Інші дії' }));
    fireEvent.click(screen.getByRole('button', { name: 'Завтра' }));
    await waitFor(() => expect(nudgesApi.snooze).toHaveBeenCalledWith('CLIENT_SILENT', 'e1'));
    await waitFor(() => expect(screen.queryByText('Клієнт мовчить')).toBeNull());
  });

  it('«Погоджено» asks once, then marks it agreed by word', async () => {
    vi.mocked(nudgesApi.current).mockResolvedValueOnce(silent).mockResolvedValue(null);
    renderAt(<NudgeCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Погоджено' }));
    expect(screen.getByText(/Кошторис стане незмінним/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Так, погодив' }));
    await waitFor(() => expect(estimatesApi.agreeOffline).toHaveBeenCalledWith('e1'));
  });

  it('«Нагадати клієнту»: the link is ready before the tap, the text is copied, the card goes', async () => {
    vi.mocked(nudgesApi.current).mockResolvedValueOnce(silent).mockResolvedValue(null);
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    renderAt(<NudgeCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Нагадати клієнту' }));
    expect(await screen.findByText(/https:\/\/majstr\.pro\/p\?t=abc/)).toBeTruthy();
    expect(estimateShareApi.create).toHaveBeenCalledWith('e1');
    fireEvent.click(screen.getByRole('button', { name: 'Скопіювати текст' }));
    await waitFor(() => expect(nudgesApi.acted).toHaveBeenCalledWith('CLIENT_SILENT', 'e1', 'REMIND_CLIENT'));
    expect(writeText.mock.calls[0]).toEqual([expect.stringContaining('Андрій')]);
  });

  it('an act whose link failed: nothing to send without it — the buttons wait, «Спробувати ще раз» mints again', async () => {
    const act: NudgeView = { ...silent, kind: 'ACT_NOT_SIGNED', entityId: 'a1', clientViewedAt: null, hasLink: true };
    vi.mocked(nudgesApi.current).mockResolvedValue(act);
    vi.mocked(actPortalApi.publish).mockRejectedValueOnce(new Error('offline'));
    renderAt(<NudgeCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Нагадати клієнту' }));

    const retry = await screen.findByRole('button', { name: 'Спробувати ще раз' });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /Надіслати \(Viber/ }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Скопіювати текст' }).disabled).toBe(true);

    fireEvent.click(retry);
    expect(await screen.findByText(/https:\/\/majstr\.pro\/p\?a=xyz/)).toBeTruthy();
    expect(actPortalApi.publish).toHaveBeenCalledTimes(2);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Скопіювати текст' }).disabled).toBe(false);
    expect(screen.queryByRole('button', { name: 'Спробувати ще раз' })).toBeNull();
  });

  it('his own draft: «Надіслати клієнту» opens the estimate, no «Погоджено»', async () => {
    vi.mocked(nudgesApi.current).mockResolvedValue({ ...silent, kind: 'ESTIMATE_NOT_SENT', hasLink: false, clientViewedAt: null, days: 1 });
    renderAt(<NudgeCard />);
    expect(await screen.findByText('Кошторис готовий, але не надісланий')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Погоджено' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Надіслати клієнту' }));
    expect(await screen.findByText('estimate opened')).toBeTruthy();
  });
});

describe('Підказки — текст клієнту і «Я → Підказки»', () => {
  it('a price sent as text is reminded without a link; no sum, no object name', () => {
    const text = reminderText(i18n.t.bind(i18n), { ...silent, hasLink: false }, null, 'Андрій');
    expect(text).toMatch(/^Добрий день!\nНагадую про ціну, яку надсилав/);
    expect(text).not.toContain('Садова');
    expect(text).not.toContain('₴');
    expect(text.endsWith('Андрій')).toBe(true);
    expect(viewedWhen(i18n.t.bind(i18n), new Date(Date.now() - 86_400_000).toISOString())).toBe('учора');
  });

  it('switches per kind and «Повернути» for a muted estimate', async () => {
    const prefs = {
      kinds: [
        { kind: 'CLIENT_SILENT' as const, enabled: true }, { kind: 'ACT_NOT_SIGNED' as const, enabled: true },
        { kind: 'ESTIMATE_NOT_SENT' as const, enabled: true }, { kind: 'CLIENT_OWES' as const, enabled: false },
      ],
      muted: [{ kind: 'CLIENT_SILENT' as const, entityId: 'e1', projectId: 'p1', projectName: 'Садова 14', name: null }],
    };
    vi.mocked(nudgesApi.prefs).mockResolvedValue(prefs);
    vi.mocked(nudgesApi.setEnabled).mockResolvedValue(prefs);
    vi.mocked(nudgesApi.unmute).mockResolvedValue({ ...prefs, muted: [] });
    renderAt(<NudgeSettingsPage />);
    const owes = await screen.findByRole('switch', { name: 'Клієнт винен' });
    expect(owes.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(owes);
    await waitFor(() => expect(nudgesApi.setEnabled).toHaveBeenCalledWith('CLIENT_OWES', true));
    fireEvent.click(screen.getByRole('button', { name: 'Повернути' }));
    await waitFor(() => expect(nudgesApi.unmute).toHaveBeenCalledWith('CLIENT_SILENT', 'e1'));
    expect(await screen.findByText('Поки нічого.')).toBeTruthy();
  });
});
