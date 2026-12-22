import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toAppError } from '@/api/errors.ts';
import { config, routes } from '@/lib/config.ts';
import { toast } from '@/hooks/useToast.ts';
import { afterLoginPath } from './afterLogin.ts';
import { googleSignInAvailable } from './GoogleSignIn.tsx';
import { beginTelegramLogin } from './telegramLogin.ts';

/** Whether «Увійти через Telegram» is offered here: switched on, and online (Telegram's page is a website). */
export function telegramSignInAvailable(): boolean {
  return config.telegramLogin && (typeof navigator === 'undefined' || navigator.onLine);
}

/**
 * «Увійти через Telegram» — one button for signing in AND registering (a new master gives his email after).
 * It sits above Google's button; when Google is not offered here, it carries the consent line and the
 * «або поштою» divider itself.
 */
export function TelegramSignIn() {
  const { t } = useTranslation();
  const returnTo = afterLoginPath(useLocation().state);
  const [busy, setBusy] = useState(false);
  if (!telegramSignInAvailable()) return null;

  const start = async () => {
    setBusy(true);
    try {
      await beginTelegramLogin('LOGIN', returnTo);
    } catch (err) {
      setBusy(false);
      toast.error(toAppError(err).status === 429 ? t('auth.tooManyAttempts', { retry: '' }) : t('auth.telegramFailed'));
    }
  };

  const alone = !googleSignInAvailable();
  return (
    <div className="mb-3 space-y-3">
      <button
        type="button"
        onClick={() => void start()}
        disabled={busy}
        data-testid="telegram-sign-in"
        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#229ED9] px-4 text-sm font-semibold text-white disabled:opacity-60"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-current">
          <path d="M21.9 4.6 18.8 19c-.2 1-.9 1.3-1.8.8l-4.7-3.5-2.3 2.2c-.3.3-.5.5-1 .5l.3-4.8 8.8-8c.4-.3-.1-.5-.6-.2L6.6 12.8 2 11.4c-1-.3-1-1 .2-1.5L20.4 3c.8-.3 1.6.2 1.5 1.6Z" />
        </svg>
        {busy ? t('auth.telegramOpening') : t('auth.telegramContinue')}
      </button>
      {alone && (
        <>
          <p className="text-center text-xs text-muted">
            {t('auth.telegramConsentPre')}
            <Link to={routes.offer} className="underline">{t('consent.offerLink')}</Link>
            {t('consent.and')}
            <Link to={routes.privacy} className="underline">{t('consent.privacyLink')}</Link>
          </p>
          <p className="flex items-center gap-3 text-xs text-muted">
            <span className="h-px flex-1 bg-border" />
            {t('auth.orWithEmail')}
            <span className="h-px flex-1 bg-border" />
          </p>
        </>
      )}
    </div>
  );
}
