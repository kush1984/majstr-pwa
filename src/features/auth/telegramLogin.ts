import { authApi } from '@/api/auth.ts';

/**
 * «Увійти через Telegram» (iteration-telegram-login, V244) — Telegram's own OpenID Connect sign-in.
 *
 * The browser makes a random secret, keeps it in localStorage for ten minutes and sends the server only its
 * SHA-256. Telegram's page opens the Telegram app, he confirms, Telegram sends him back to
 * /auth/telegram/callback with a code — and the server finishes the sign-in only with the secret. A sign-in
 * someone else started and sent him as a link lands in HIS browser, which has no secret: nothing happens.
 * localStorage, not sessionStorage: on Android the return may open in the installed app (WebAPK link
 * capturing) or a new tab — a different session of the SAME browser, which sessionStorage would not reach.
 */
export type TelegramLoginMode = 'LOGIN' | 'LINK';

export interface PendingTelegramLogin {
  secret: string;
  mode: TelegramLoginMode;
  /** Where to go once signed in (or back to the profile for a link). */
  returnTo: string;
}

const KEY = 'majstr.telegramLogin';
/** As long as the server keeps the start (telegram_login_request, 10 min). */
const TTL_MS = 10 * 60 * 1000;

function hex(bytes: ArrayBuffer | Uint8Array): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(text: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

function newSecret(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return hex(bytes);
}

export function readPendingTelegramLogin(): PendingTelegramLogin | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<PendingTelegramLogin> & { at?: number };
    if (typeof p.at !== 'number' || Date.now() - p.at > TTL_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return p.secret && (p.mode === 'LOGIN' || p.mode === 'LINK') && typeof p.returnTo === 'string'
      ? { secret: p.secret, mode: p.mode, returnTo: p.returnTo }
      : null;
  } catch {
    return null;
  }
}

export function clearPendingTelegramLogin(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing kept, nothing to clear.
  }
}

/** «Carry on to Telegram after the reload» — this tab only, for a minute. */
const RESUME_KEY = 'majstr.telegramLogin.resume';
const RESUME_TTL_MS = 60 * 1000;
/** How long the switch to a waiting worker may take before the sign-in goes on without it. */
const SWITCH_WAIT_MS = 3000;

/**
 * A newer service worker waiting for the «Оновити» banner would NOT answer the return from Telegram — the old
 * one would, and before 1.116.3 that answer was Chrome's ERR_FAILED on Android. So a sign-in takes the waiting
 * update first. The switch usually reloads the page (main.tsx's registerSW does that on `controlling`) — then
 * `resumeTelegramLoginAfterUpdate` carries on; if the page lives on, the sign-in simply continues. The resume
 * mark is dropped right before the tab leaves for Telegram, so the two never both run.
 */
async function takeWaitingUpdate(mode: TelegramLoginMode, returnTo: string): Promise<void> {
  try {
    const waiting = (await navigator.serviceWorker?.getRegistration())?.waiting;
    if (!waiting) return;
    sessionStorage.setItem(RESUME_KEY, JSON.stringify({ mode, returnTo, at: Date.now() }));
    await new Promise<void>((resolve) => {
      navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true });
      waiting.postMessage({ type: 'SKIP_WAITING' });
      window.setTimeout(resolve, SWITCH_WAIT_MS);
    });
  } catch {
    // No worker API, no storage: the sign-in goes on with the worker it has.
  }
}

function dropResumeMark(): void {
  try {
    sessionStorage.removeItem(RESUME_KEY);
  } catch {
    // Nothing was marked.
  }
}

/** On boot: a sign-in that took a waiting update goes on to Telegram by itself. */
export function resumeTelegramLoginAfterUpdate(): void {
  try {
    const raw = sessionStorage.getItem(RESUME_KEY);
    if (!raw) return;
    sessionStorage.removeItem(RESUME_KEY);
    const r = JSON.parse(raw) as { mode?: unknown; returnTo?: unknown; at?: unknown };
    if ((r.mode !== 'LOGIN' && r.mode !== 'LINK') || typeof r.returnTo !== 'string' || typeof r.at !== 'number'
      || Date.now() - r.at > RESUME_TTL_MS) return;
    void beginTelegramLogin(r.mode, r.returnTo).catch(() => {
      // He is on the sign-in page; the button is there to tap again.
    });
  } catch {
    // Nothing to resume.
  }
}

/**
 * Starts it: the secret into this browser, its hash to the server, this tab to Telegram. A blocked
 * localStorage would make the callback fail later, so it fails here instead, before leaving.
 */
export async function beginTelegramLogin(mode: TelegramLoginMode, returnTo: string): Promise<void> {
  await takeWaitingUpdate(mode, returnTo);
  try {
    const secret = newSecret();
    const pending = { secret, mode, returnTo, at: Date.now() };
    localStorage.setItem(KEY, JSON.stringify(pending));
    const hash = await sha256Hex(secret);
    const url = mode === 'LINK' ? await authApi.telegramLinkStart(hash) : await authApi.telegramStart(hash);
    dropResumeMark();
    window.location.assign(url);
  } finally {
    // A failed start must not carry on by itself at the next boot.
    dropResumeMark();
  }
}
