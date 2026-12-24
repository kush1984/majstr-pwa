import axios, {
  type AxiosError,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from 'axios';
import { config, routes } from '@/lib/config.ts';
import { tokens } from '@/lib/tokens.ts';
import { clearPersistedCache } from '@/lib/offlinePersist.ts';
import { resetAnalytics } from '@/lib/posthog.ts';
import { dropLocalPushSubscription } from '@/lib/push.ts';
import { setSentryUser } from '@/lib/sentry.ts';
import i18n from '@/lib/i18n.ts';
import type { AuthResponse, BackendError } from './types.ts';

/**
 * Axios instance shared across the whole app.
 *
 * Token lifecycle, designed so we never spam the backend with a token we
 * already know is dead:
 *
 * 1. Request interceptor: if the access token's `exp` has already passed,
 *    refresh it BEFORE sending (proactive). Then attach the bearer. This is
 *    what stops the classic "expired JWT hammered in a loop" — we don't fire
 *    a request with a known-expired token and wait for the 401.
 * 2. Response interceptor (401): a token that looked valid but the server
 *    rejected (expired mid-flight, revoked) → refresh once and retry the
 *    original request a single time (`_retry` guard).
 * 3. Refresh is single-flight: concurrent callers share one `/api/auth/refresh`
 *    promise, so a stampede of queries triggers exactly one rotation.
 * 4. Refresh failures are CLASSIFIED: the backend refusing the token (see
 *    `refreshRefused`) means it is genuinely dead → clear storage and redirect
 *    to /login ONCE (`redirectingToLogin` latch), pending requests reject.
 *    Anything else is transient (a network error, a timeout, a 5xx, an edge's
 *    403 or 429) → the failing request rejects but tokens are KEPT; we never log
 *    the user out because of a blip or a backend hiccup.
 */

interface RetryableRequest extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

/**
 * How long a recognition call may take. Sized against the server's own ceiling for an LLM pass
 * (`HttpClients.forLlm` = 170s), not guessed: below it the client would abandon a call the server
 * is still legitimately working on — and the tokens are billed either way.
 */
export const LLM_TIMEOUT_MS = 180_000;

/**
 * Every bearer request waits for a refresh in flight, and so does the outbox. Without a ceiling, one
 * hung socket stopped all of them until the master killed the app.
 */
export const REFRESH_TIMEOUT_MS = 15_000;

/** Login, logout, forgot, reset, verify. Longer than `api`'s 12 s: nothing queues these, the master is waiting. */
const RAW_TIMEOUT_MS = 30_000;

/** Registration seeds a whole catalog before it answers. */
export const REGISTER_TIMEOUT_MS = 60_000;

/** The writes `sendOnce` makes safe to repeat. Nothing queues them, so waiting costs less than failing. */
export const COMMIT_TIMEOUT_MS = 30_000;

/** What a site uplink can carry at worst: 0.25 Mbit/s, and a 1 MB photo over 0.5 took 16 s against the old 12. */
const UPLOAD_BYTES_PER_SECOND = 32_000;

export function uploadTimeoutMs(bytes: number): number {
  const needed = (bytes / UPLOAD_BYTES_PER_SECOND) * 1000;
  return Math.min(LLM_TIMEOUT_MS, Math.max(COMMIT_TIMEOUT_MS, needed));
}

/** A bearer `fetch` carries a PDF render or megabytes of photo, over one bar at worst. */
export const FETCH_TIMEOUT_MS = 60_000;

/** `AbortSignal.timeout` arrived in Safari 16; an older phone keeps today's behaviour. */
export function fetchTimeoutSignal(): AbortSignal | null {
  return typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(FETCH_TIMEOUT_MS) : null;
}

export const api = axios.create({
  baseURL: config.apiBaseUrl,
  headers: { 'Content-Type': 'application/json' },
  // Without a timeout axios waits indefinitely, and `navigator.onLine` (which onlineManager reads
  // via lib/onlineStatus.ts) reports "online" for a phone on one bar or a Wi-Fi with no internet —
  // the everyday state on a site. A write then took the ONLINE path, hung on a dead socket, never reached the outbox, and
  // was lost outright if the master closed the app. Failing fast turns that into a network error,
  // which `offlineMutate` queues instead. Safe against double-writes: a replayed create carries a
  // client UUID the backend de-duplicates.
  timeout: 12_000,
});

// ---------- token expiry (client-side, best-effort) ----------

/** Read a JWT's `exp` (seconds since epoch). null if it isn't a decodable JWT. */
function jwtExp(token: string): number | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(
      atob(payload.replace(/-/g, '+').replace(/_/g, '/')),
    ) as { exp?: number };
    return typeof json.exp === 'number' ? json.exp : null;
  } catch {
    return null;
  }
}

/**
 * True only when we can PROVE the stored access token is past its `exp`
 * (with a 10s skew). If the token can't be decoded we return false and let
 * the server be the judge — never log the user out on a guess.
 */
function accessTokenExpired(): boolean {
  const token = tokens.getAccess();
  if (!token) return false;
  const exp = jwtExp(token);
  if (exp === null) return false;
  return Date.now() >= exp * 1000 - 10_000;
}

// ---------- single-flight refresh ----------

/** Nothing in the cleanup may strand a master on a dead screen. */
const FORCE_LOGIN_CLEANUP_MS = 2000;

let refreshInFlight: Promise<string | null> | null = null;
let redirectingToLogin = false;

/**
 * Refresh the access token, deduped: concurrent callers await the same
 * promise so we rotate the refresh token exactly once. Resolves to the new
 * access token, or `null` if auth is DEAD (no refresh token, or the backend
 * refused it) — callers treat `null` as "log out".
 *
 * REJECTS on transient failures (network down, timeout, 5xx, any answer that
 * is not the backend's verdict on the token): we must NOT log the user out
 * then — the refresh token is still perfectly valid, the server just couldn't
 * be reached. Callers propagate the error so the original
 * request fails like any other transient failure (and React Query's retry
 * policy gets its shot), with tokens intact.
 */
function runRefresh(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = doRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

/**
 * Did the backend itself refuse this token? 401 is its answer for an expired, revoked or rotated-away
 * token, and 400 with its own error body for a malformed request. A 403 from a WAF, a 404 during a
 * deploy, a 429 or an edge's bare 400 say nothing about the token, and logging out on them made a
 * master retype a password on a phone with no signal.
 */
function refreshRefused(err: unknown): boolean {
  if (!axios.isAxiosError(err) || !err.response) return false;
  const { status, data } = err.response as { status: number; data: unknown };
  if (status === 401) return true;
  if (status !== 400 || typeof data !== 'object' || data === null) return false;
  const body = data as Partial<BackendError>;
  return typeof body.message === 'string' && typeof body.path === 'string';
}

async function doRefresh(): Promise<string | null> {
  const refreshToken = tokens.getRefresh();
  if (!refreshToken) return null;
  try {
    // Plain axios (not `api`) so this call skips the interceptors and cannot
    // itself trigger another refresh attempt.
    const resp = await axios.post<AuthResponse>(
      `${config.apiBaseUrl}/api/auth/refresh`,
      { refreshToken },
      { headers: { 'Content-Type': 'application/json' }, timeout: REFRESH_TIMEOUT_MS },
    );
    // A 2xx with no tokens is somebody else's page, not a verdict on the token.
    if (!resp.data?.accessToken || !resp.data?.refreshToken) {
      throw new Error('Refresh answered without tokens');
    }
    tokens.set(resp.data.accessToken, resp.data.refreshToken);
    return resp.data.accessToken;
  } catch (err) {
    if (refreshRefused(err)) return null;
    throw err;
  }
}

/** Clear auth and bounce to /login — at most once, even under a stampede. */
function forceLogin(): void {
  const ownerId = tokens.ownerId();
  tokens.clear();
  if (!redirectingToLogin && window.location.pathname !== routes.login) {
    redirectingToLogin = true;
    // A genuinely-dead session (server refused the refresh) — wipe the PERSISTED READ cache,
    // then hard-redirect. The reload alone drops in-memory state but NOT IndexedDB, so without
    // this the next load would rehydrate the dead session's data. Reached only when the backend
    // refused the token — never when merely offline (that path keeps everything).
    //
    // The OUTBOX is deliberately kept. It holds work the master actually did and the server
    // has never seen; destroying it here was silent data loss triggered by something entirely
    // outside their control — a refresh whose reply was lost on a bad connection was enough.
    // It stays owner-stamped and is offered back on the next login; `discardForeignOps` drops
    // it the moment somebody else signs in, so nothing can leak between accounts.
    //
    // The analytics identity goes too, and the reload does not undo it: PostHog persists the opt-in
    // and the id, so whoever used the phone next was recorded before consenting, as the last master
    // (P-81). So does the push subscription, which has no valid token to tell the server with (P-80).
    setSentryUser(null);
    const cleanup = Promise.allSettled([
      clearPersistedCache(),
      resetAnalytics(),
      dropLocalPushSubscription(ownerId),
    ]);
    const redirect = () => {
      window.location.href = routes.login;
    };
    void Promise.race([cleanup, new Promise((resolve) => { setTimeout(resolve, FORCE_LOGIN_CLEANUP_MS); })])
      .finally(redirect);
  }
}

/**
 * Returns a usable access token, refreshing first if the current one is
 * already expired. `null` means auth is dead (and a redirect has been kicked
 * off); a transient refresh failure (network/5xx) REJECTS instead — the
 * caller's request fails but the session survives. Exported for the few
 * bearer calls that bypass axios (e.g. PDF blob fetch) so they get the same
 * proactive-refresh guarantee.
 */
export async function ensureAccessToken(): Promise<string | null> {
  if (accessTokenExpired()) {
    const fresh = await runRefresh();
    if (!fresh) {
      forceLogin();
      return null;
    }
    return fresh;
  }
  return tokens.getAccess();
}

// ---------- request: proactively refresh, then attach bearer ----------

api.interceptors.request.use(async (req) => {
  // If we can already see the token is expired, rotate it before sending
  // instead of firing a doomed request and bouncing off a 401. A transient
  // refresh failure rejects here (runRefresh throws) — the request fails as a
  // network error, React Query may retry it, and the tokens stay put.
  if (accessTokenExpired()) {
    const fresh = await runRefresh();
    if (!fresh) {
      forceLogin();
      // Abort: never send a request we know will 401.
      throw new axios.CanceledError(i18n.t('errors.sessionExpired'));
    }
  }
  const token = tokens.getAccess();
  if (token) {
    req.headers.Authorization = `Bearer ${token}`;
  }

  // A file upload must go out as multipart/form-data with a boundary — and only the
  // browser can generate that boundary. The instance-wide JSON default above would
  // otherwise ride along on FormData bodies and Spring answers 415
  // (HttpMediaTypeNotSupportedException). Dropping the header here lets the browser
  // set it, and makes the rule impossible to forget on a new upload endpoint — which
  // is exactly how sketch/parse shipped broken to production.
  if (typeof FormData !== 'undefined' && req.data instanceof FormData) {
    // `setContentType(false)` is the AxiosHeaders way to clear it — a plain
    // `delete headers['Content-Type']` misses the class's normalised entry.
    req.headers.setContentType(false);
  }

  // Recognition endpoints wait on an LLM reading a drawing, which legitimately takes tens of
  // seconds — the server allows 120s for exactly that, while the instance default above is 12s.
  // That mismatch cost real money: the server finished the call and the tokens were billed, the
  // client had already given up at 12s, and the master saw «Сервер недоступний» with nothing in
  // the server log to explain it, because from the server's side nothing had gone wrong. Keyed on
  // the path rather than set per call for the same reason as the FormData rule above — there are
  // eight of these endpoints, and the next one must not have to remember.
  //
  // `/recognize` is here because the rule was written when every LLM endpoint happened to end in
  // `/parse`, and the act's receipt read (`…/receipts/recognize`) then hit the 12s default and died
  // exactly as described above — the small footer pass usually squeaked in, the full item read
  // never did, so «розпізнати позиції» looked like it did nothing at all. A NEW verb must be added
  // here, or it inherits the same silent failure.
  //
  // `/qr` is the third: no model runs, but the request waits on the tax service's public lookup
  // (the server allows 10s for it), which is already past the 12s write default once the round trip
  // is counted.
  //
  // The inbox quick add and its retry are the fourth: each parses the note with a model
  // (majster-bot), and the create's path ends in nothing a suffix rule would catch.
  const inboxParse = req.method?.toLowerCase() === 'post'
      && (req.url === '/api/inbox' || (req.url?.startsWith('/api/inbox/') === true && req.url.endsWith('/retry')));
  //
  // The assistant's start and «ще раз» are the fifth (iteration-assistant-2a): both read the words with a model.
  const assistantParse = req.method?.toLowerCase() === 'post'
      && (req.url === '/api/assistant/sessions'
        || (req.url?.startsWith('/api/assistant/sessions/') === true && req.url.endsWith('/run')));
  if (req.url?.endsWith('/parse') || req.url?.endsWith('/recognize')
      || req.url?.endsWith('/qr') || req.url?.includes('/qr?') || inboxParse || assistantParse) {
    req.timeout = LLM_TIMEOUT_MS;
  }

  // Backend error messages localise by Accept-Language, and without this header the
  // BROWSER's language rides along — an English-OS master got «Too many PDF pages…»
  // in English. Always speak the app's own language instead.
  req.headers.set('Accept-Language', i18n.language || 'uk');
  return req;
});

// ---------- response: refresh on 401, retry once ----------

api.interceptors.response.use(undefined, async (error: AxiosError) => {
  const original = error.config as RetryableRequest | undefined;
  const status = error.response?.status;

  // Bail fast on non-401, already-retried, and the auth calls themselves.
  if (
    !original ||
    status !== 401 ||
    original._retry ||
    original.url?.includes('/api/auth/refresh') ||
    original.url?.includes('/api/auth/login')
  ) {
    return Promise.reject(error);
  }

  original._retry = true;

  let fresh: string | null;
  try {
    fresh = await runRefresh();
  } catch {
    // Transient refresh failure — surface the ORIGINAL 401 to the caller and
    // keep tokens: the session is probably still fine, the network wasn't.
    return Promise.reject(error);
  }
  if (!fresh) {
    forceLogin();
    return Promise.reject(error);
  }

  original.headers.Authorization = `Bearer ${fresh}`;
  return api(original);
});

/** Escape hatch for components that want to fire a one-off request
 *  without the auth bearer (e.g. /register, /login).
 */
export function rawApi(cfg: AxiosRequestConfig) {
  return axios.request({ baseURL: config.apiBaseUrl, timeout: RAW_TIMEOUT_MS, ...cfg });
}
