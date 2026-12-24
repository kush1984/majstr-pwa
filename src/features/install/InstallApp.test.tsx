import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, renderHook, act, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { InstallAppCard, useInstallCardVisible } from './InstallApp.tsx';
import { offerPromptForTests, resetInstallStateForTests } from './installState.ts';
import { ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import { PLAN_LIMITS_KEY } from '@/features/plan/usePlanLimits.ts';
import { aPlanLimits, aUser } from '@/test/factories.ts';
import { tokens } from '@/lib/tokens.ts';
import { toast } from '@/hooks/useToast.ts';
import { track } from '@/lib/posthog.ts';

/** «Встановити застосунок» (iteration-install-app): one tap where the browser can, steps where it cannot. */
vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/posthog.ts', () => ({ track: vi.fn() }));

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const WIN_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function wrapper(estimatesCreated: number) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(ME_QUERY_KEY, aUser({ id: 'u-install', region: 'LVIV' }));
  qc.setQueryData(PLAN_LIMITS_KEY, aPlanLimits({ estimatesCreated }));
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

function asDevice(ua: string) {
  // jsdom has no maxTouchPoints: define both per test.
  Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
  Object.defineProperty(navigator, 'maxTouchPoints', { value: 0, configurable: true });
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.spyOn(tokens, 'hasAny').mockReturnValue(false);
  localStorage.clear();
  resetInstallStateForTests();
});

describe('the home card — when', () => {
  it('not before his first estimate: on day one he does not know yet that he wants the app', () => {
    const { result } = renderHook(() => useInstallCardVisible(), { wrapper: wrapper(0) });
    expect(result.current).toBe(false);
  });

  it('after the first estimate, until installed here', () => {
    const { result } = renderHook(() => useInstallCardVisible(), { wrapper: wrapper(1) });
    expect(result.current).toBe(true);
  });

  it('never on a device that has the app', () => {
    localStorage.setItem('majstr.appInstalled', '1');
    resetInstallStateForTests();
    const { result } = renderHook(() => useInstallCardVisible(), { wrapper: wrapper(3) });
    expect(result.current).toBe(false);
  });

  it('«Не зараз» puts it away for 30 days', () => {
    asDevice(IPHONE);
    const Wrapper = wrapper(1);
    render(<Wrapper><InstallAppCard /></Wrapper>);
    fireEvent.click(screen.getByRole('button', { name: 'Не зараз' }));

    expect(screen.queryByText('Поставте Majstr на телефон')).toBeNull();
    const { result } = renderHook(() => useInstallCardVisible(), { wrapper: wrapper(1) });
    expect(result.current).toBe(false);
  });
});

describe('the home card — what a tap does', () => {
  it('where the browser can install: «Встановити» is the install itself, no instructions', async () => {
    asDevice(WIN_CHROME);
    const e = Object.assign(new Event('beforeinstallprompt'), {
      prompt: vi.fn(() => Promise.resolve()),
      userChoice: Promise.resolve({ outcome: 'accepted' as const }),
    });
    act(() => offerPromptForTests(e));
    const Wrapper = wrapper(1);
    render(<Wrapper><InstallAppCard /></Wrapper>);

    expect(screen.getByText("Поставте Majstr на компʼютер")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Встановити' }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Готово! Majstr — на вашому екрані.'));
    expect(e.prompt).toHaveBeenCalledOnce();
    expect(track).toHaveBeenCalledWith('app_install_tap', { from: 'card', way: 'prompt', platform: 'desktop' });
    expect(screen.queryByText('Постав Majstr на комп\'ютер')).toBeNull();
  });

  it('on an iPhone: the three steps for an iPhone, and the other devices one tap away', () => {
    asDevice(IPHONE);
    const Wrapper = wrapper(1);
    render(<Wrapper><InstallAppCard /></Wrapper>);

    fireEvent.click(screen.getByRole('button', { name: 'Як встановити' }));

    expect(screen.getByText(/Прогорніть список і виберіть «На початковий екран»/)).toBeTruthy();
    expect(screen.queryByText(/«Файл» → «Додати в Dock»/)).toBeNull();
    expect(track).toHaveBeenCalledWith('app_install_tap', { from: 'card', way: 'guide', platform: 'ios' });

    fireEvent.click(screen.getByRole('button', { name: 'Інший пристрій?' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mac (Safari)' }));
    expect(screen.getByText(/«Файл» → «Додати в Dock»/)).toBeTruthy();
  });
});
