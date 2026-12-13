import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { pushEvent, resetGtmLatchForTests } from '@/lib/gtm.ts';
import { estimateCreated, purchased, signedUp } from './productEvents.ts';
import { ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import { PLAN_LIMITS_KEY } from '@/features/plan/usePlanLimits.ts';
import { useCreateEstimate } from '@/features/estimate/useEstimate.ts';
import { useRegister } from '@/features/auth/useRegister.ts';
import { BillingReturnPage } from '@/features/billing/BillingReturnPage.tsx';
import { clearOutbox, flushOutbox, listOutbox } from '@/lib/outbox/outbox.ts';
import { initOutbox } from '@/lib/outbox/init.ts';
import { estimatesApi } from '@/api/estimates.ts';
import { authApi } from '@/api/auth.ts';
import { billingApi } from '@/api/billing.ts';
import { aPlanLimits, aSessionToken, aUser } from '@/test/factories.ts';
import { tokens } from '@/lib/tokens.ts';
import type { AuthResponse, EstimateResponse, PaymentStatus } from '@/api/types.ts';

vi.mock('@/features/auth/startSession.ts', () => ({ startSession: vi.fn(() => Promise.resolve()) }));

type Layer = Record<string, unknown>[];
const win = window as unknown as { dataLayer?: Layer };
const events = () => (win.dataLayer ?? []).map((e) => e.event);

beforeAll(() => initOutbox(new QueryClient())());

beforeEach(async () => {
  win.dataLayer = [];
  localStorage.clear();
  resetGtmLatchForTests();
  // The outbox replays only the signed-in owner's ops.
  tokens.set(aSessionToken(), 'r');
  await clearOutbox();
});

afterEach(() => {
  delete win.dataLayer;
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
});

function client(estimatesCreated?: number) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  qc.setQueryData(ME_QUERY_KEY, aUser({ id: 'u1' }));
  qc.setQueryData(PLAN_LIMITS_KEY, aPlanLimits({ estimatesCreated }));
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

describe('pushEvent', () => {
  it('is a no-op where GTM made no dataLayer (dev, previews, Playwright)', () => {
    delete win.dataLayer;
    expect(() => pushEvent('estimate_sent')).not.toThrow();
    expect(win.dataLayer).toBeUndefined();
  });

  it('pushes exactly the contract shape', () => {
    pushEvent('sign_up', { method: 'google' });
    pushEvent('purchase', { value: 149, currency: 'UAH', transaction_id: 'pay-1' });
    expect(win.dataLayer).toEqual([
      { event: 'sign_up', method: 'google' },
      { event: 'purchase', value: 149, currency: 'UAH', transaction_id: 'pay-1' },
    ]);
  });

  it('never throws, even when the layer does', () => {
    const layer: Layer = [];
    layer.push = () => { throw new Error('blocked'); };
    win.dataLayer = layer;
    expect(() => pushEvent('estimate_sent')).not.toThrow();
  });
});

describe('sign_up', () => {
  it('once per account on this device', () => {
    signedUp('u1', 'email');
    signedUp('u1', 'email');
    expect(win.dataLayer).toEqual([{ event: 'sign_up', method: 'email' }]);
  });

  it('an email registration pushes exactly one sign_up, method email, and nothing personal', async () => {
    const auth: AuthResponse = {
      accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresInSeconds: 900,
      user: aUser({ id: 'u-new', email: 'petro@example.com' }),
    };
    vi.spyOn(authApi, 'register').mockResolvedValue(auth);
    const { wrapper } = client();
    const { result } = renderHook(() => useRegister(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ email: 'petro@example.com', password: 'x' } as never);
    });

    expect(win.dataLayer).toEqual([{ event: 'sign_up', method: 'email' }]);
    expect(JSON.stringify(win.dataLayer)).not.toMatch(/petro|u-new/);
  });
});

describe('first_estimate', () => {
  it('online: the first create the server answers is one, the second is not', async () => {
    vi.spyOn(estimatesApi, 'createForProject').mockResolvedValue({ id: 'e' } as EstimateResponse);
    const { wrapper } = client(0);
    const { result } = renderHook(() => useCreateEstimate(), { wrapper });

    await act(async () => { await result.current.mutateAsync({ projectId: 'p1', req: {} }); });
    await act(async () => { await result.current.mutateAsync({ projectId: 'p1', req: {} }); });

    expect(events()).toEqual(['first_estimate']);
  });

  it('a master who already made estimates never pushes it', () => {
    const { qc } = client(3);
    estimateCreated(qc);
    expect(events()).toEqual([]);
  });

  it('limits not loaded = not known = nothing', () => {
    const { qc } = client(undefined);
    estimateCreated(qc);
    expect(events()).toEqual([]);
  });

  it('offline: pushed the moment he acts, and the outbox replay pushes nothing again', async () => {
    onlineManager.setOnline(false);
    const create = vi.spyOn(estimatesApi, 'createForProject').mockResolvedValue({ id: 'e' } as EstimateResponse);
    const { wrapper } = client(0);
    const { result } = renderHook(() => useCreateEstimate(), { wrapper });

    await act(async () => { await result.current.mutateAsync({ projectId: 'p1', req: {} }); });
    expect(events()).toEqual(['first_estimate']);
    expect(await listOutbox()).toHaveLength(1);

    onlineManager.setOnline(true);
    await flushOutbox();

    expect(create).toHaveBeenCalledTimes(1);
    expect(events()).toEqual(['first_estimate']);
  });
});

describe('purchase', () => {
  const paid: PaymentStatus = {
    id: 'pay-1', status: 'SUCCESS', paid: true, amount: 149, currency: 'UAH', kind: 'OBJECT',
  };

  it('once per payment id, with the server amount', () => {
    purchased(paid);
    purchased(paid);
    expect(win.dataLayer).toEqual([{ event: 'purchase', value: 149, currency: 'UAH', transaction_id: 'pay-1' }]);
  });

  it('a payment not settled yet is no purchase', () => {
    purchased({ ...paid, status: 'PENDING', paid: false });
    expect(events()).toEqual([]);
  });

  function returnPage(path: string) {
    const { wrapper } = client();
    return render(<MemoryRouter initialEntries={[path]}><BillingReturnPage /></MemoryRouter>, { wrapper });
  }

  it('the return page reads its payment until paid and pushes one purchase; a reload pushes none', async () => {
    const read = vi.spyOn(billingApi, 'payment')
      .mockResolvedValueOnce({ ...paid, status: 'PENDING', paid: false })
      .mockResolvedValue({ ...paid, kind: 'PRO', amount: 199 });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const first = returnPage('/billing/return?p=pay-1');
      // Jump the page's 2 s re-read instead of living through it: waited out in real time it ate
      // most of the test's own 5 s budget, and a loaded full run (CI) went past it.
      await act(() => vi.advanceTimersByTimeAsync(2000));
      await waitFor(() => expect(events()).toEqual(['purchase']));
      expect(win.dataLayer?.[0]).toEqual({ event: 'purchase', value: 199, currency: 'UAH', transaction_id: 'pay-1' });
      expect(read).toHaveBeenCalledWith('pay-1');
      first.unmount();

      returnPage('/billing/return?p=pay-1');
      await waitFor(() => expect(read.mock.calls.length).toBeGreaterThanOrEqual(3));
      expect(events()).toEqual(['purchase']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('without a payment id the page reads nothing', () => {
    const read = vi.spyOn(billingApi, 'payment');
    returnPage('/billing/return');
    expect(read).not.toHaveBeenCalled();
  });
});
