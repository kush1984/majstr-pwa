import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';

// The REAL useSpeechDictation: a mocked hook cannot show that the browser refuses the microphone only after start().
vi.mock('./useInbox.ts', () => ({
  useInbox: () => ({ data: [], isLoading: false, isError: false }),
  useTelegram: () => ({ data: { available: false, linked: false } }),
  useInboxActions: () => new Proxy({}, { get: () => ({ mutate: vi.fn(), isPending: false }) }),
}));
vi.mock('@/features/auth/useMe.ts', () => ({ useMe: () => ({ data: { plan: 'PRO', emailVerified: true } }) }));
vi.mock('@/features/projects/useProjects.ts', () => ({ isTerminalStage: () => false, useProjects: () => ({ data: [] }) }));

import { InboxPage } from './InboxPage.tsx';

/** A recogniser the browser answers asynchronously: it starts, then the permission is refused, then it ends. */
class DeniedRecognition {
  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onstart: (() => void) | null = null;
  onresult: ((e: unknown) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  static started = 0;

  start() {
    DeniedRecognition.started += 1;
    setTimeout(() => {
      this.onstart?.();
      this.onerror?.({ error: 'not-allowed' });
      this.onend?.();
    }, 20);
  }

  stop() {
    this.onend?.();
  }

  abort() {
    this.onend?.();
  }
}

function Where() {
  return <p data-testid="where">{useLocation().search}</p>;
}

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}><MemoryRouter initialEntries={[path]}>{children}<Where /></MemoryRouter></QueryClientProvider>
  );
  return render(<InboxPage />, { wrapper });
}

describe('«🎤 Записати» when the browser refuses the microphone (review round 2)', () => {
  beforeEach(() => {
    DeniedRecognition.started = 0;
    (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition = DeniedRecognition;
  });

  afterEach(() => {
    delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
  });

  it('started from «Записати», refused after start: the hint and the cursor in the field', async () => {
    renderAt('/inbox?mic=1');
    await waitFor(() => expect(DeniedRecognition.started).toBe(1));
    // start() already says «listening»: ?mic=1 is gone before the browser answers
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(''));

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(await screen.findByText('Можна диктувати: натисніть 🎤 на клавіатурі.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('textbox'));
  });

  it('opened without «Записати»: nothing starts, no hint', async () => {
    renderAt('/inbox');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(DeniedRecognition.started).toBe(0);
    expect(screen.queryByText('Можна диктувати: натисніть 🎤 на клавіатурі.')).toBeNull();
  });
});
