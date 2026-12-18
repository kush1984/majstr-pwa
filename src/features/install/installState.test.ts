import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  captureInstallPrompt,
  detectPlatform,
  offerPromptForTests,
  promptInstall,
  resetInstallStateForTests,
  useInstallState,
} from './installState.ts';
import { renderHook, act } from '@testing-library/react';

vi.mock('@/lib/posthog.ts', () => ({ track: vi.fn() }));

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const IPHONE_INSTAGRAM = IPHONE + ' Instagram 300.0.0';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const MAC_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const WIN_EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
const WIN_FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';

function asDevice(ua: string, touch = 0) {
  // jsdom has no maxTouchPoints and a fixed platform: define all three per test.
  Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
  Object.defineProperty(navigator, 'platform', { value: /Macintosh/.test(ua) ? 'MacIntel' : 'Win32', configurable: true });
  Object.defineProperty(navigator, 'maxTouchPoints', { value: touch, configurable: true });
}

function fakePrompt(outcome: 'accepted' | 'dismissed') {
  const e = new Event('beforeinstallprompt') as Event & {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
  };
  e.prompt = vi.fn(() => Promise.resolve());
  e.userChoice = Promise.resolve({ outcome });
  return e;
}

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  resetInstallStateForTests();
});

describe('detectPlatform — which few steps to show', () => {
  it.each([
    [IPHONE, 0, 'ios'],
    [IPHONE_INSTAGRAM, 0, 'ios-inapp'],
    [ANDROID, 0, 'android'],
    [MAC_SAFARI, 0, 'mac-safari'],
    // iPadOS calls itself a Mac — touch points give it away.
    [MAC_SAFARI, 5, 'ios'],
    [MAC_CHROME, 0, 'desktop'],
    [WIN_EDGE, 0, 'desktop'],
    [WIN_FIREFOX, 0, 'desktop-firefox'],
  ])('%s → %s', (ua, touch, platform) => {
    asDevice(ua, touch);
    expect(detectPlatform()).toBe(platform);
  });
});

describe('install state', () => {
  it('the browser offers its dialog: one tap installs, and the device is remembered as installed', async () => {
    const { result } = renderHook(() => useInstallState());
    expect(result.current).toEqual({ canPrompt: false, installed: false });

    const e = fakePrompt('accepted');
    act(() => offerPromptForTests(e));
    expect(result.current.canPrompt).toBe(true);

    let accepted = false;
    await act(async () => {
      accepted = await promptInstall();
    });
    expect(accepted).toBe(true);
    expect(e.prompt).toHaveBeenCalledOnce();
    expect(result.current).toEqual({ canPrompt: false, installed: true });
    expect(localStorage.getItem('majstr.appInstalled')).toBe('1');
  });

  it('a dismissed dialog installs nothing, and the used event is not offered again', async () => {
    const { result } = renderHook(() => useInstallState());
    act(() => offerPromptForTests(fakePrompt('dismissed')));
    await act(async () => {
      await promptInstall();
    });
    expect(result.current).toEqual({ canPrompt: false, installed: false });
  });

  it('opened from the icon — installed, so no hint even in the browser tab later', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (q: string) => ({ matches: q.includes('standalone') }) as MediaQueryList,
    );
    captureInstallPrompt();
    expect(localStorage.getItem('majstr.appInstalled')).toBe('1');

    vi.restoreAllMocks();
    resetInstallStateForTests();
    const { result } = renderHook(() => useInstallState());
    expect(result.current.installed).toBe(true);
  });

  it('the browser says it installed the app (its own menu) — remembered too', () => {
    captureInstallPrompt();
    const { result } = renderHook(() => useInstallState());
    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });
    expect(result.current.installed).toBe(true);
  });
});
