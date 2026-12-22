import type { ReactNode } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { aUser } from '@/test/factories.ts';

const cfg = vi.hoisted(() => ({ telegramLogin: true, googleClientId: '' }));
vi.mock('@/lib/config.ts', async (orig) => {
  const real = await orig<typeof import('@/lib/config.ts')>();
  return {
    ...real,
    config: new Proxy(real.config, {
      get: (t, k) => (k === 'telegramLogin' ? cfg.telegramLogin : k === 'googleClientId' ? cfg.googleClientId : t[k as keyof typeof t]),
    }),
  };
});
vi.mock('@/api/auth.ts', () => ({
  authApi: {
    telegramStart: vi.fn(), telegramComplete: vi.fn(), telegramSignup: vi.fn(),
    telegramLinkStart: vi.fn(), telegramLinkComplete: vi.fn(), telegramLoginStatus: vi.fn(), telegramUnlink: vi.fn(),
  },
}));
vi.mock('./startSession.ts', () => ({ startSession: vi.fn(() => Promise.resolve()) }));
vi.mock('@/features/analytics/productEvents.ts', () => ({ signedUp: vi.fn() }));
vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

import { authApi } from '@/api/auth.ts';
import { startSession } from './startSession.ts';
import { signedUp } from '@/features/analytics/productEvents.ts';
import { toast } from '@/hooks/useToast.ts';
import { TelegramSignIn } from './TelegramSignIn.tsx';
import { TelegramCallbackPage } from './TelegramCallbackPage.tsx';
import { TelegramLoginRow } from '@/features/profile/TelegramLoginRow.tsx';
import { beginTelegramLogin, readPendingTelegramLogin, resumeTelegramLoginAfterUpdate, sha256Hex } from './telegramLogin.ts';
import { withoutRedirectFlag } from '@/lib/swResponse.ts';

const root = path.resolve(__dirname, '../../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

function wrap(node: ReactNode, url = '/') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="*" element={node} />
          <Route path="/login" element={<p>login page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The browser coming back from Telegram to the callback, this tab having started the sign-in. */
function comeBack(search: string, pending: object | null) {
  if (pending) localStorage.setItem('majstr.telegramLogin', JSON.stringify({ at: Date.now(), ...pending }));
  window.history.replaceState(null, '', `/auth/telegram/callback${search}`);
}

const assign = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  cfg.telegramLogin = true;
});

describe('«Увійти через Telegram» — the start', () => {
  it('keeps a secret in this tab, sends only its SHA-256, and takes the tab to Telegram', async () => {
    vi.mocked(authApi.telegramStart).mockResolvedValue('https://oauth.telegram.org/auth?state=s');
    const real = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { assign } });
    try {
      await beginTelegramLogin('LOGIN', '/projects');
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: real });
    }

    const pending = readPendingTelegramLogin();
    expect(pending?.mode).toBe('LOGIN');
    expect(pending?.returnTo).toBe('/projects');
    expect(pending?.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(authApi.telegramStart).toHaveBeenCalledWith(await sha256Hex(pending!.secret));
    expect(assign).toHaveBeenCalledWith('https://oauth.telegram.org/auth?state=s');
  });

  it('takes a waiting service-worker update before leaving, so the NEW worker meets the return', async () => {
    vi.mocked(authApi.telegramStart).mockResolvedValue('https://oauth.telegram.org/auth?state=s');
    const listeners: (() => void)[] = [];
    const waiting = { postMessage: vi.fn(() => listeners.forEach((l) => l())) };
    const realSw = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: () => Promise.resolve({ waiting }),
        addEventListener: (_: string, l: () => void) => listeners.push(l),
      },
    });
    const real = window.location;
    let resumeAtLeave: string | null = 'unset';
    Object.defineProperty(window, 'location', { configurable: true, value: { assign: () => {
      resumeAtLeave = sessionStorage.getItem('majstr.telegramLogin.resume');
    } } });
    try {
      await beginTelegramLogin('LOGIN', '/projects');
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: real });
      if (realSw) Object.defineProperty(navigator, 'serviceWorker', realSw);
      else Reflect.deleteProperty(navigator, 'serviceWorker');
    }
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    // Left for Telegram itself — so a reload must not start it a second time.
    expect(resumeAtLeave).toBeNull();
  });

  it('after the reload the switch caused, it carries on to Telegram by itself — once, and only when fresh', async () => {
    vi.mocked(authApi.telegramStart).mockResolvedValue('https://oauth.telegram.org/auth?state=s');
    const real = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { assign } });
    try {
      sessionStorage.setItem('majstr.telegramLogin.resume', JSON.stringify({ mode: 'LOGIN', returnTo: '/', at: Date.now() - 2 * 60 * 1000 }));
      resumeTelegramLoginAfterUpdate();
      expect(authApi.telegramStart).not.toHaveBeenCalled();

      sessionStorage.setItem('majstr.telegramLogin.resume', JSON.stringify({ mode: 'LOGIN', returnTo: '/', at: Date.now() }));
      resumeTelegramLoginAfterUpdate();
      await waitFor(() => expect(assign).toHaveBeenCalledWith('https://oauth.telegram.org/auth?state=s'));
      expect(sessionStorage.getItem('majstr.telegramLogin.resume')).toBeNull();
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: real });
    }
  });

  it('is a button only while switched on', () => {
    cfg.telegramLogin = false;
    const off = wrap(<TelegramSignIn />);
    expect(screen.queryByTestId('telegram-sign-in')).toBeNull();
    off.unmount();
    cfg.telegramLogin = true;
    wrap(<TelegramSignIn />);
    expect(screen.getByTestId('telegram-sign-in').textContent).toContain('Продовжити з Telegram');
    // No Google here: the button carries the consent line and the «або поштою» divider itself.
    expect(screen.getByText(/Продовжуючи з Telegram/)).toBeTruthy();
    expect(screen.getByText('або поштою')).toBeTruthy();
  });

});

describe('/auth/telegram/callback', () => {
  it('opens his account with the tab secret and goes where he was heading', async () => {
    comeBack('?code=c1&state=s1', { secret: 'tab-secret', mode: 'LOGIN', returnTo: '/projects' });
    vi.mocked(authApi.telegramComplete).mockResolvedValue({ auth: { accessToken: 'a', user: aUser() } as never });

    wrap(<TelegramCallbackPage />);

    await waitFor(() => expect(startSession).toHaveBeenCalled());
    expect(authApi.telegramComplete).toHaveBeenCalledWith({ code: 'c1', state: 's1', browserSecret: 'tab-secret' });
    expect(signedUp).not.toHaveBeenCalled();
    expect(readPendingTelegramLogin()).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('asks a new master one email, and only that is a sign-up', async () => {
    comeBack('?code=c1&state=s1', { secret: 'tab-secret', mode: 'LOGIN', returnTo: '/' });
    vi.mocked(authApi.telegramComplete).mockResolvedValue({ signupToken: 'tok', name: 'Петро' });
    vi.mocked(authApi.telegramSignup).mockResolvedValue({ accessToken: 'a', newAccount: true, user: aUser({ id: 'u9' }) } as never);

    wrap(<TelegramCallbackPage />);

    expect(await screen.findByText('Вітаємо, Петро!')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'petro@gmail.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Створити акаунт' }));

    await waitFor(() => expect(signedUp).toHaveBeenCalledWith('u9', 'telegram'));
    expect(vi.mocked(authApi.telegramSignup).mock.calls[0][0]).toMatchObject({ signupToken: 'tok', email: 'petro@gmail.com' });
  });

  it('says under the field when the email already has an account — and he may type another', async () => {
    comeBack('?code=c1&state=s1', { secret: 'tab-secret', mode: 'LOGIN', returnTo: '/' });
    vi.mocked(authApi.telegramComplete).mockResolvedValue({ signupToken: 'tok', name: null });
    vi.mocked(authApi.telegramSignup).mockRejectedValue({
      isAxiosError: true, response: { status: 409, data: { code: 'TELEGRAM_EMAIL_TAKEN', message: 'Цей email уже має акаунт у Majstr.' } },
    });

    wrap(<TelegramCallbackPage />);

    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'taken@gmail.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Створити акаунт' }));

    expect(await screen.findByText(/уже має акаунт/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Створити акаунт' })).toBeTruthy();
  });

  it('a tab that did not start the sign-in sends nothing and says so', async () => {
    comeBack('?code=c1&state=s1', null);

    wrap(<TelegramCallbackPage />);

    expect((await screen.findByTestId('telegram-error')).textContent).toMatch(/іншому вікні/);
    expect(authApi.telegramComplete).not.toHaveBeenCalled();
  });

  it('a link from the profile is finished as a link and goes back to the profile', async () => {
    comeBack('?code=c1&state=s1', { secret: 'tab-secret', mode: 'LINK', returnTo: '/profile' });
    vi.mocked(authApi.telegramLinkComplete).mockResolvedValue({ available: true, linked: true, canUnlink: true });

    wrap(<TelegramCallbackPage />);

    await waitFor(() => expect(authApi.telegramLinkComplete).toHaveBeenCalledWith(
      { code: 'c1', state: 's1', browserSecret: 'tab-secret' }));
    expect(authApi.telegramComplete).not.toHaveBeenCalled();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });
});

describe('Profile → «Вхід через Telegram»', () => {
  it('will not offer to unlink the only way in — it says what to do first', async () => {
    vi.mocked(authApi.telegramLoginStatus).mockResolvedValue({ available: true, linked: true, username: 'petro', canUnlink: false });

    wrap(<TelegramLoginRow />);

    expect(await screen.findByText('Підключено @petro')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Відвʼязати' }));
    expect(toast.info).toHaveBeenCalledWith(expect.stringMatching(/єдиний спосіб входу/));
    expect(screen.queryByText('Відвʼязати Telegram?')).toBeNull();
  });
});

describe('the callback route reaches the app', () => {
  it('is served by Cloudflare, never by the service worker — with or without its query', () => {
    // Android, 2026-12-22: the worker's answer to the cross-site return from Telegram showed ERR_FAILED.
    expect(read('public/_redirects')).toMatch(/^\/auth\/telegram\/callback\s+\/\s+200$/m);
    const sw = read('src/sw.ts');
    const literal = /const NAVIGATION_DENYLIST = \[([^\]]*)\];/.exec(sw)?.[1] ?? '';
    const denylist = [...literal.matchAll(/\/((?:\\\/|[^/,])+)\//g)].map((m) => new RegExp(m[1]));
    // Workbox tests the denylist against pathname + search.
    for (const url of ['/auth/telegram/callback', '/auth/telegram/callback?code=6RCRFfd_x&state=f5ZR3JP_y']) {
      expect(denylist.some((re) => re.test(url)), url).toBe(true);
    }
    expect(denylist.some((re) => re.test('/projects/123'))).toBe(false);
  });

  it('every app-shell answer from the worker drops the redirected flag Chrome refuses on a navigation', async () => {
    expect(read('src/sw.ts')).toContain('withoutRedirectFlag(await appShell(options))');
    const plain = new Response('<html>', { status: 200 });
    expect(withoutRedirectFlag(plain)).toBe(plain);
    const redirected = new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } });
    Object.defineProperty(redirected, 'redirected', { value: true });
    const copy = withoutRedirectFlag(redirected);
    expect(copy.redirected).toBe(false);
    expect(copy.status).toBe(200);
    expect(copy.headers.get('content-type')).toBe('text/html');
    expect(await copy.text()).toBe('<html>');
  });
});

describe('the pending sign-in', () => {
  it('lives in localStorage, so a return that opens in the installed app or a new tab still finds it', () => {
    localStorage.setItem('majstr.telegramLogin',
      JSON.stringify({ secret: 's', mode: 'LOGIN', returnTo: '/', at: Date.now() }));
    expect(readPendingTelegramLogin()?.secret).toBe('s');
  });

  it('is gone after ten minutes, as the server forgets the start', () => {
    localStorage.setItem('majstr.telegramLogin',
      JSON.stringify({ secret: 's', mode: 'LOGIN', returnTo: '/', at: Date.now() - 11 * 60 * 1000 }));
    expect(readPendingTelegramLogin()).toBeNull();
    expect(localStorage.getItem('majstr.telegramLogin')).toBeNull();
  });
});
