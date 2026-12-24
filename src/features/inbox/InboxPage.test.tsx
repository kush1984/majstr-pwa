import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import type { InboxEntryView } from '@/api/types.ts';

const me = vi.hoisted(() => ({ data: { plan: 'FREE', emailVerified: false } }));
const entry: InboxEntryView = {
  id: 'e1', source: 'TELEGRAM', status: 'NEW', rawText: 'клей 3 мішки', createdAt: '2026-11-16T09:00:00Z',
  items: [{ id: 'i1', kind: 'SHOPPING', status: 'PENDING', text: 'клей', issue: 'OBJECT' }],
};

vi.mock('./useInbox.ts', () => ({
  useInbox: () => ({ data: [entry], isLoading: false, isError: false }),
  useTelegram: () => ({ data: { available: false, linked: false } }),
  useInboxActions: () => new Proxy({}, { get: () => ({ mutate: vi.fn(), isPending: false }) }),
}));
vi.mock('@/features/auth/useMe.ts', () => ({ useMe: () => me }));
vi.mock('@/features/projects/useProjects.ts', () => ({
  isTerminalStage: () => false,
  useProjects: () => ({
    data: [
      { id: 'p1', name: 'Бандери 12', stage: 'IN_PROGRESS' },
      { id: 'p2', name: 'Приклад: ванна', stage: 'IN_PROGRESS', sample: true },
    ],
  }),
}));
const speech = vi.hoisted(() => ({ available: false, listening: false, interim: '', blocked: null, start: vi.fn(), stop: vi.fn() }));
vi.mock('@/hooks/useSpeechDictation.ts', () => ({ useSpeechDictation: () => speech }));

import { InboxPage } from './InboxPage.tsx';

function Where() {
  return <p data-testid="where">{useLocation().search}</p>;
}

function renderPage(path = '/inbox') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}><MemoryRouter initialEntries={[path]}>{children}<Where /></MemoryRouter></QueryClientProvider>
  );
  return render(<InboxPage />, { wrapper });
}

describe('InboxPage (majster-bot review)', () => {
  beforeEach(() => {
    me.data = { plan: 'FREE', emailVerified: false };
    speech.available = false;
    speech.listening = false;
    speech.start.mockReset();
  });

  it('«🎤 Записати» without recognition: the cursor in the field and the keyboard hint, then ?mic=1 goes (review 4)', async () => {
    renderPage('/inbox?mic=1');
    expect(await screen.findByText('Можна диктувати: натисніть 🎤 на клавіатурі.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('textbox'));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(''));
    expect(speech.start).not.toHaveBeenCalled();
  });

  it('«🎤 Записати» with recognition: the microphone starts, ?mic=1 stays until it listens', async () => {
    speech.available = true;
    const view = renderPage('/inbox?mic=1');
    await waitFor(() => expect(speech.start).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('where').textContent).toBe('?mic=1');
    expect(screen.queryByText('Можна диктувати: натисніть 🎤 на клавіатурі.')).toBeNull();
    speech.listening = true;
    view.rerender(<InboxPage />);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(''));
  });

  it('no ?mic=1: neither the microphone nor the hint', () => {
    speech.available = true;
    renderPage();
    expect(speech.start).not.toHaveBeenCalled();
    expect(screen.queryByText('Можна диктувати: натисніть 🎤 на клавіатурі.')).toBeNull();
  });

  it('says a FREE account must verify its email before notes are sorted', () => {
    renderPage();
    expect(screen.getByText(/підтвердіть пошту/)).toBeTruthy();
  });

  it('says nothing about email once it is verified', () => {
    me.data = { plan: 'FREE', emailVerified: true };
    renderPage();
    expect(screen.queryByText(/підтвердіть пошту/)).toBeNull();
  });

  it('never offers the training sample as an object', () => {
    renderPage();
    expect(screen.getByRole('option', { name: 'Бандери 12' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Приклад: ванна' })).toBeNull();
  });
});
