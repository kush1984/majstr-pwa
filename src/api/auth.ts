import { api, rawApi, REGISTER_TIMEOUT_MS } from './client.ts';
import type {
  TelegramLoginCompleteRequest,
  TelegramLoginResult,
  TelegramLoginStatus,
  TelegramSignupRequest,
  AuthResponse,
  GoogleSignInRequest,
  LoginRequest,
  RegisterRequest,
  UserResponse,
} from './types.ts';

/**
 * Auth endpoints. Login + register skip the bearer interceptor (rawApi)
 * because we have nothing to attach yet. /me uses `api` so the
 * Authorization header and refresh interceptor are in play.
 */
export const authApi = {
  register(req: RegisterRequest): Promise<AuthResponse> {
    return rawApi({
      method: 'POST',
      url: '/api/auth/register',
      data: req,
      timeout: REGISTER_TIMEOUT_MS,
    }).then((r) => r.data as AuthResponse);
  },

  login(req: LoginRequest): Promise<AuthResponse> {
    return rawApi({
      method: 'POST',
      url: '/api/auth/login',
      data: req,
    }).then((r) => r.data as AuthResponse);
  },

  /** «Увійти через Google»: signs in, links a same-email account, or registers. */
  google(req: GoogleSignInRequest): Promise<AuthResponse> {
    return rawApi({
      method: 'POST',
      url: '/api/auth/google',
      data: req,
      timeout: REGISTER_TIMEOUT_MS,
    }).then((r) => r.data as AuthResponse);
  },

  /** «Увійти через Telegram», step 1: Telegram's sign-in address for this tab (its secret's hash). */
  telegramStart(browserHash: string): Promise<string> {
    return rawApi({ method: 'POST', url: '/api/auth/telegram/start', data: { browserHash } })
      .then((r) => (r.data as { url: string }).url);
  },

  /** Step 2, on the callback: his account, or a signup token for the email field. */
  telegramComplete(req: TelegramLoginCompleteRequest): Promise<TelegramLoginResult> {
    return rawApi({ method: 'POST', url: '/api/auth/telegram/complete', data: req, timeout: REGISTER_TIMEOUT_MS })
      .then((r) => r.data as TelegramLoginResult);
  },

  /** A new master: the email field creates the account. */
  telegramSignup(req: TelegramSignupRequest): Promise<AuthResponse> {
    return rawApi({ method: 'POST', url: '/api/auth/telegram/signup', data: req, timeout: REGISTER_TIMEOUT_MS })
      .then((r) => r.data as AuthResponse);
  },

  /** The profile's «Вхід через Telegram». */
  telegramLoginStatus(): Promise<TelegramLoginStatus> {
    return api.get<TelegramLoginStatus>('/api/profile/telegram-login').then((r) => r.data);
  },

  telegramLinkStart(browserHash: string): Promise<string> {
    return api.post<{ url: string }>('/api/profile/telegram-login/start', { browserHash }).then((r) => r.data.url);
  },

  telegramLinkComplete(req: TelegramLoginCompleteRequest): Promise<TelegramLoginStatus> {
    return api.post<TelegramLoginStatus>('/api/profile/telegram-login/complete', req).then((r) => r.data);
  },

  telegramUnlink(): Promise<TelegramLoginStatus> {
    return api.delete<TelegramLoginStatus>('/api/profile/telegram-login').then((r) => r.data);
  },

  me(): Promise<UserResponse> {
    return api.get<UserResponse>('/api/auth/me').then((r) => r.data);
  },

  /** Revoke the given refresh token server-side. Public endpoint (it identifies
   *  the session from the token in the body, not the bearer), so it goes through
   *  rawApi and works even when the access token has already expired. */
  logout(refreshToken: string): Promise<void> {
    return rawApi({
      method: 'POST',
      url: '/api/auth/logout',
      data: { refreshToken },
    }).then(() => undefined);
  },

  /** Public — the user may open the email link while logged out. Bad/expired
   *  token → 400 (handled by the caller). */
  verifyEmail(token: string): Promise<void> {
    return rawApi({
      method: 'POST',
      url: '/api/auth/verify-email',
      data: { token },
    }).then(() => undefined);
  },

  /** Authenticated — re-send the verification email to the current user.
   *  Rate-limited on the backend (429 with retryAfterSeconds). */
  resendVerification(): Promise<void> {
    return api.post('/api/auth/resend-verification').then(() => undefined);
  },

  /** Public — request a password-reset link. Always resolves (the backend answers a
   *  neutral 200 whether or not the account exists — anti-enumeration). Rate-limited. */
  forgotPassword(email: string): Promise<void> {
    return rawApi({
      method: 'POST',
      url: '/api/auth/forgot',
      data: { email },
    }).then(() => undefined);
  },

  /** Public — set a new password using the token from the reset link. Bad/expired token
   *  → 400 `INVALID_OR_EXPIRED_TOKEN` (handled by the caller). */
  resetPassword(token: string, newPassword: string): Promise<void> {
    return rawApi({
      method: 'POST',
      url: '/api/auth/reset',
      data: { token, newPassword },
    }).then(() => undefined);
  },
};
