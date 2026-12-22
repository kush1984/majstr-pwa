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

/**
 * Starts it: the secret into this browser, its hash to the server, this tab to Telegram. A blocked
 * localStorage would make the callback fail later, so it fails here instead, before leaving.
 */
export async function beginTelegramLogin(mode: TelegramLoginMode, returnTo: string): Promise<void> {
  const secret = newSecret();
  const pending = { secret, mode, returnTo, at: Date.now() };
  localStorage.setItem(KEY, JSON.stringify(pending));
  const hash = await sha256Hex(secret);
  const url = mode === 'LINK' ? await authApi.telegramLinkStart(hash) : await authApi.telegramStart(hash);
  window.location.assign(url);
}
