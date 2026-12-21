import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { authApi } from '@/api/auth.ts';
import { upgradeApi } from '@/api/upgrade.ts';
import { ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import { PLAN_LIMITS_KEY } from '@/features/plan/usePlanLimits.ts';
import { ReadOnlyObjectBanner } from '@/features/plan/ReadOnlyObjectBanner.tsx';
import { aPlanLimits, aUser } from '@/test/factories.ts';
import { PendingPurchaseHost } from './PendingPurchaseHost.tsx';
import { PENDING_PURCHASE_TTL_MS, clearPendingPurchase, readPendingPurchase, savePendingPurchase } from './pendingPurchase.ts';

vi.mock('@/api/upgrade.ts', () => ({ upgradeApi: { click: vi.fn(() => Promise.resolve()) } }));

function withQuery(node: ReactNode, verified: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(ME_QUERY_KEY, aUser({ emailVerified: verified }));
  qc.setQueryData(PLAN_LIMITS_KEY, aPlanLimits({ plan: 'FREE', objectPrice: 149, maxEstimatesPerProject: 2 }));
  return <QueryClientProvider client={qc}>{node}</QueryClientProvider>;
}

beforeEach(() => {
  vi.restoreAllMocks();
  clearPendingPurchase();
});

describe('a purchase stopped for the email comes back (iteration-warm-masters, A)', () => {
  it('is kept three days, then forgotten', () => {
    savePendingPurchase({ mode: 'pro', trigger: 'PROFILE', path: '/profile' }, 1000);
    expect(readPendingPurchase(1000 + PENDING_PURCHASE_TTL_MS)).toMatchObject({ mode: 'pro', path: '/profile' });
    expect(readPendingPurchase(1001 + PENDING_PURCHASE_TTL_MS)).toBeNull();
  });

  it('opens the same sheet once the server says the email is verified, and only once', async () => {
    vi.spyOn(authApi, 'me').mockResolvedValue(aUser({ emailVerified: true }));
    savePendingPurchase({ mode: 'pro', trigger: 'SKETCH_IMPORT', path: '/projects/p1' });

    render(withQuery(<PendingPurchaseHost />, true));

    expect(await screen.findByText('Розпізнавання ескізу замірів з фото — у PRO.')).toBeTruthy();
    expect(readPendingPurchase()).toBeNull();
  });

  it('waits while the email is still unverified', async () => {
    vi.spyOn(authApi, 'me').mockResolvedValue(aUser({ emailVerified: false }));
    savePendingPurchase({ mode: 'pro', path: '/profile' });

    render(withQuery(<PendingPurchaseHost />, false));

    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('Оновити до PRO')).toBeNull();
    expect(readPendingPurchase()).not.toBeNull();
  });
});

describe('the estimate cap offers this object for 149 ₴ beside PRO (C)', () => {
  it('names the one-off price, records ESTIMATE_LIMIT and opens the choice on this object', async () => {
    render(withQuery(<ReadOnlyObjectBanner projectId="p1" reason="estimates" />, true));

    expect(screen.getByText(/цей обʼєкт разово за 149 ₴ або PRO/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Зняти ліміт/ }));

    expect(upgradeApi.click).toHaveBeenCalledWith('ESTIMATE_LIMIT');
    expect(await screen.findByText('Обрати тариф')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Один обʼєкт · 149 ₴/ }).getAttribute('aria-selected')).toBe('true');
  });
});
