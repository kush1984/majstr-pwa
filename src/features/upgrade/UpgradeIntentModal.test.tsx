import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { UpgradeIntentModal } from './UpgradeIntentModal.tsx';
import { billingApi } from '@/api/billing.ts';
import { toast } from '@/hooks/useToast.ts';
import { PLAN_LIMITS_KEY } from '@/features/plan/usePlanLimits.ts';
import { aPlanLimits, aUser } from '@/test/factories.ts';
import { ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import type { PlanLimits } from '@/api/types.ts';
import { routes } from '@/lib/config.ts';
import { authApi } from '@/api/auth.ts';
import { clearPendingPurchase, readPendingPurchase } from './pendingPurchase.ts';

vi.mock('@/api/billing.ts', () => ({
  billingApi: { checkout: vi.fn(), checkoutObject: vi.fn() },
}));
vi.mock('@/hooks/useToast.ts', () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(billingApi.checkout).mockResolvedValue({ pageUrl: 'http://pay' });
  vi.mocked(billingApi.checkoutObject).mockResolvedValue({ pageUrl: 'http://pay-object' });
});

function withQuery(node: ReactNode, limits?: PlanLimits) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (limits) qc.setQueryData(PLAN_LIMITS_KEY, limits);
  // A verified master: the letter step is its own describe below.
  qc.setQueryData(ME_QUERY_KEY, aUser({ emailVerified: true }));
  // No router on purpose: the modal also opens above it (the offline banner's sync sheet).
  return <QueryClientProvider client={qc}>{node}</QueryClientProvider>;
}

describe('UpgradeIntentModal — period selection', () => {
  // monobank saves cards for us — the auto-renew box is offered.
  const renewable = aPlanLimits({ plan: 'PRO', autoRenewAvailable: true });

  it('defaults to the monthly period', async () => {
    render(withQuery(<UpgradeIntentModal open onClose={() => {}} />, renewable));
    fireEvent.click(screen.getByRole('button', { name: /^Оплатити \d/ }));
    await waitFor(() => expect(billingApi.checkout).toHaveBeenCalledWith('MONTH', true));
  });

  it('sends HALF_YEAR when the 6-month card is chosen', async () => {
    render(withQuery(<UpgradeIntentModal open onClose={() => {}} />, renewable));
    fireEvent.click(screen.getByText('6 місяців'));
    fireEvent.click(screen.getByRole('button', { name: /^Оплатити \d/ }));
    await waitFor(() => expect(billingApi.checkout).toHaveBeenCalledWith('HALF_YEAR', true));
  });

  it('sends YEAR when the 12-month card is chosen, with the annual renewal hint', async () => {
    render(withQuery(<UpgradeIntentModal open onClose={() => {}} />, renewable));
    fireEvent.click(screen.getByText('12 місяців'));
    // The per-month saving is what sells the longer period — it must be on screen.
    expect(screen.getByText(/229 ₴\/міс/)).toBeTruthy();
    // The auto-renew hint follows the chosen period (yearly, not monthly).
    expect(screen.getByText(/Щороку списуватимемо 2748 ₴/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Оплатити \d/ }));
    await waitFor(() => expect(billingApi.checkout).toHaveBeenCalledWith('YEAR', true));
  });

  it('passes autoRenew=false when the checkbox is unticked', async () => {
    render(withQuery(<UpgradeIntentModal open onClose={() => {}} />, renewable));
    fireEvent.click(screen.getByRole('checkbox')); // default on → off
    fireEvent.click(screen.getByRole('button', { name: /^Оплатити \d/ }));
    await waitFor(() => expect(billingApi.checkout).toHaveBeenCalledWith('MONTH', false));
    expect(screen.getByText('Разова оплата, без автосписань.')).toBeTruthy();
  });

  it('says beside the pay button what the tap commits to', () => {
    render(withQuery(<UpgradeIntentModal open onClose={() => {}} />, renewable));
    expect(screen.getByText('Автоматично продовжується щомісяця, 299 ₴. Вимкнути можна будь-коли в Профілі.'))
      .toBeTruthy();
    fireEvent.click(screen.getByText('6 місяців'));
    expect(screen.getByText(/Автоматично продовжується кожні 6 місяців, 1494 ₴/)).toBeTruthy();
  });

  it('tells how to pay so the card is saved — and only while the box is ticked', () => {
    render(withQuery(<UpgradeIntentModal open onClose={() => {}} />, renewable));
    expect(screen.getByText(/через застосунок monobank картка не зберігається/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.queryByText(/через застосунок monobank картка не зберігається/)).toBeNull();
  });

  it('offers no auto-renew while monobank saves no cards, and pays once', async () => {
    render(withQuery(<UpgradeIntentModal open onClose={() => {}} />, aPlanLimits({ plan: 'PRO' })));
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByText('Разова оплата, без автосписань.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Оплатити \d/ }));
    await waitFor(() => expect(billingApi.checkout).toHaveBeenCalledWith('MONTH', false));
  });


  it('routes to the verify modal (not a toast) when checkout returns EMAIL_NOT_VERIFIED', async () => {
    vi.mocked(billingApi.checkout).mockRejectedValue({
      isAxiosError: true,
      response: { status: 403, data: { status: 403, code: 'EMAIL_NOT_VERIFIED', message: 'x' } },
    });
    const onClose = vi.fn();
    render(withQuery(<UpgradeIntentModal open onClose={onClose} />));

    fireEvent.click(screen.getByRole('button', { name: /^Оплатити \d/ }));

    // Closes the upgrade modal and opens the verify flow; no bare error toast.
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe('UpgradeIntentModal — PRO, one object, or the choice (V214)', () => {
  const free = aPlanLimits({ plan: 'FREE', maxProjects: 2, projectsUsed: 2, objectPrice: 149 });

  it('at the object cap: «Обрати тариф», two tabs, starting on the object, which buys the object', async () => {
    render(withQuery(<UpgradeIntentModal open onClose={() => {}} mode="choice" />, free));

    expect(screen.getByText('Обрати тариф')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Один обʼєкт · 149 ₴' }).getAttribute('aria-selected')).toBe('true');
    // Both panels stay mounted in one grid cell (the sheet keeps its size); PRO's is hidden.
    expect(screen.getByText('6 місяців').closest('[aria-hidden]')?.getAttribute('aria-hidden')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Оплатити 149 ₴' }));

    await waitFor(() => expect(billingApi.checkoutObject).toHaveBeenCalled());
    expect(billingApi.checkout).not.toHaveBeenCalled();
  });

  it('in the choice, the PRO tab pays for PRO', async () => {
    render(withQuery(<UpgradeIntentModal open onClose={() => {}} mode="choice" />, free));

    fireEvent.click(screen.getByRole('tab', { name: 'PRO · підписка' }));
    fireEvent.click(screen.getByRole('button', { name: /^Оплатити \d/ }));

    // `free` carries no autoRenewAvailable — tokenization off — so the PRO tab pays once.
    await waitFor(() => expect(billingApi.checkout).toHaveBeenCalledWith('MONTH', false));
    expect(billingApi.checkoutObject).not.toHaveBeenCalled();
  });

  it('«Оновити до PRO» shows PRO alone — no object, no tabs', () => {
    render(withQuery(<UpgradeIntentModal open onClose={() => {}} mode="pro" />, free));

    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByText('Оновити до PRO')).toBeTruthy();
    expect(screen.queryByText('Кошториси без обмежень')).toBeNull();
  });

  it('«Купити обʼєкт разово» shows the object alone — no PRO periods, no tabs', async () => {
    render(withQuery(<UpgradeIntentModal open onClose={() => {}} mode="object" />, free));

    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByText('Купити обʼєкт разово')).toBeTruthy();
    expect(screen.queryByText('6 місяців')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Оплатити 149 ₴' }));
    await waitFor(() => expect(billingApi.checkoutObject).toHaveBeenCalled());
  });

  it('a paying master sees PRO alone whatever was asked', () => {
    render(withQuery(<UpgradeIntentModal open onClose={() => {}} mode="object" />, { ...free, plan: 'PRO' }));

    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByText('Оновити до PRO')).toBeTruthy();
  });

  it('says PRO is cheaper once an object was already bought this month', () => {
    render(withQuery(
      <UpgradeIntentModal open onClose={() => {}} mode="object" />,
      { ...free, objectsBoughtLastMonth: 1 },
    ));
    expect(screen.getByText(/PRO за 299 ₴ вигідніший/)).toBeTruthy();
  });
});

describe('UpgradeIntentModal — the public offer', () => {
  it('names the offer a payment accepts, opened in a new tab so the modal stays', () => {
    render(withQuery(<UpgradeIntentModal open onClose={() => {}} />, aPlanLimits({ plan: 'FREE', autoRenewAvailable: true })));

    expect(screen.getByText(/Оплачуючи, ви приймаєте умови/)).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Публічної оферти' });
    expect(link.getAttribute('href')).toBe(routes.offer);
    expect(link.getAttribute('target')).toBe('_blank');
  });
});

describe('UpgradeIntentModal — the email comes first, and he comes back (iteration-warm-masters, A)', () => {
  it('an unverified master gets the letter step, never the tariffs; the purchase waits for him', async () => {
    vi.spyOn(authApi, 'me').mockResolvedValue(aUser({ emailVerified: false, email: 'm@t.ua' }));
    vi.spyOn(authApi, 'resendVerification').mockResolvedValue(undefined);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(PLAN_LIMITS_KEY, aPlanLimits({ plan: 'FREE' }));
    qc.setQueryData(ME_QUERY_KEY, aUser({ emailVerified: false, email: 'm@t.ua' }));
    const onClose = vi.fn();
    render(
      <QueryClientProvider client={qc}>
        <UpgradeIntentModal open onClose={onClose} mode="choice" trigger="ESTIMATE_LIMIT" unlockProjectId="p1" />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Спершу підтвердіть email')).toBeTruthy();
    expect(screen.queryByText('1 місяць')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Надіслати лист' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(readPendingPurchase()).toMatchObject({ mode: 'choice', trigger: 'ESTIMATE_LIMIT', unlockProjectId: 'p1' });
    clearPendingPurchase();
  });
});

describe('UpgradeIntentModal — what he tapped for, and the sum on the button (B)', () => {
  it('names the feature of the PRO button he tapped, and the button says the price', () => {
    render(withQuery(<UpgradeIntentModal open onClose={() => {}} trigger="SKETCH_IMPORT" />, aPlanLimits({ plan: 'FREE' })));

    expect(screen.getByText('Розпізнавання ескізу замірів з фото — у PRO.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Оплатити 299 ₴' })).toBeTruthy();
    fireEvent.click(screen.getByText('12 місяців'));
    expect(screen.getByRole('button', { name: 'Оплатити 2748 ₴' })).toBeTruthy();
  });

  it('a button with no line of its own shows only the general one', () => {
    render(withQuery(<UpgradeIntentModal open onClose={() => {}} trigger="PROFILE" />, aPlanLimits({ plan: 'FREE' })));
    expect(screen.queryByText(/— у PRO\.$/)).toBeNull();
  });
});
