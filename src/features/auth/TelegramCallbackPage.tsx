import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { authApi } from '@/api/auth.ts';
import { toAppError } from '@/api/errors.ts';
import { Button } from '@/components/Button.tsx';
import { Input } from '@/components/Input.tsx';
import { FormField } from '@/components/FormField.tsx';
import { Spinner } from '@/components/Spinner.tsx';
import { toast } from '@/hooks/useToast.ts';
import { routes } from '@/lib/config.ts';
import { getStoredFirstTouch, getStoredRef, getStoredUtm } from '@/lib/referral.ts';
import { signedUp } from '@/features/analytics/productEvents.ts';
import { AuthShell } from './LoginPage.tsx';
import { TELEGRAM_LOGIN_KEY } from '@/features/profile/TelegramLoginRow.tsx';
import { TELEGRAM_KEY } from '@/features/inbox/useInbox.ts';
import { startSession } from './startSession.ts';
import { clearPendingTelegramLogin, readPendingTelegramLogin } from './telegramLogin.ts';

type State =
  | { kind: 'working' }
  | { kind: 'email'; token: string; name: string | null; returnTo: string }
  | { kind: 'error'; message: string; mode: 'LOGIN' | 'LINK' };

/**
 * /auth/telegram/callback — where Telegram sends the tab back (iteration-telegram-login). Finishes the sign-in
 * with the tab's own secret (`telegramLogin.ts`); a new master gives his email here. A link from the profile
 * comes back here too and returns to the profile.
 */
export function TelegramCallbackPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const ran = useRef(false);
  const [state, setState] = useState<State>({ kind: 'working' });
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (ran.current) return; // StrictMode's double effect must not spend the code twice
    ran.current = true;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const stateParam = params.get('state');
    const pending = readPendingTelegramLogin();
    clearPendingTelegramLogin();
    // The code leaves the address bar at once: it is spent, and a copied URL must not carry it.
    window.history.replaceState(null, '', window.location.pathname);
    const mode = pending?.mode ?? 'LOGIN';
    if (!pending) {
      setState({ kind: 'error', message: t('auth.telegramOtherTab'), mode });
      return;
    }
    if (!code || !stateParam) {
      setState({ kind: 'error', message: t('auth.telegramCancelled'), mode });
      return;
    }
    const req = { code, state: stateParam, browserSecret: pending.secret };
    if (pending.mode === 'LINK') {
      void authApi.telegramLinkComplete(req)
        .then(async () => {
          await qc.invalidateQueries({ queryKey: TELEGRAM_LOGIN_KEY });
          // The bot may have taken his chat after the link (welcomeAfterLogin).
          await qc.invalidateQueries({ queryKey: TELEGRAM_KEY });
          toast.success(t('profile.telegramLoginLinked'));
          void navigate(pending.returnTo, { replace: true });
        })
        .catch((err: unknown) => setState({ kind: 'error', message: messageOf(err), mode: 'LINK' }));
      return;
    }
    void authApi.telegramComplete(req)
      .then(async (result) => {
        if (result.auth) {
          await startSession(qc, result.auth);
          void navigate(pending.returnTo, { replace: true });
        } else if (result.signupToken) {
          setState({ kind: 'email', token: result.signupToken, name: result.name ?? null, returnTo: pending.returnTo });
        } else {
          setState({ kind: 'error', message: t('auth.telegramFailed'), mode: 'LOGIN' });
        }
      })
      .catch((err: unknown) => setState({ kind: 'error', message: messageOf(err), mode: 'LOGIN' }));

    function messageOf(err: unknown): string {
      const e = toAppError(err);
      // The server's own words for its coded refusals (expired, another browser, taken); a refused Telegram
      // token answers 401, which names nothing he did.
      return e.code?.startsWith('TELEGRAM_') ? e.message : t('auth.telegramFailed');
    }
  }, [qc, navigate, t]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (state.kind !== 'email') return;
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setEmailError(t('auth.telegramEmailInvalid'));
      return;
    }
    setSaving(true);
    setEmailError(null);
    try {
      const auth = await authApi.telegramSignup({
        signupToken: state.token,
        email: value,
        ref: getStoredRef(),
        ...getStoredUtm(),
        ...getStoredFirstTouch(),
      });
      await startSession(qc, auth);
      if (auth.newAccount === true) signedUp(auth.user.id, 'telegram');
      void navigate(state.returnTo, { replace: true });
    } catch (err) {
      setSaving(false);
      const appErr = toAppError(err);
      if (appErr.code === 'TELEGRAM_LOGIN_EXPIRED') {
        setState({ kind: 'error', message: appErr.message, mode: 'LOGIN' });
      } else if (appErr.status === 409 || appErr.status === 400) {
        // An email with an account already, or one the server will not take: said under the field, he types another.
        setEmailError(appErr.message);
      } else {
        toast.error(appErr.message);
      }
    }
  };

  if (state.kind === 'working') {
    return (
      <AuthShell title={t('auth.telegramTitle')}>
        <div className="flex flex-col items-center gap-3 py-6 text-sm text-muted">
          <Spinner />
          {t('auth.telegramWorking')}
        </div>
      </AuthShell>
    );
  }

  if (state.kind === 'error') {
    return (
      <AuthShell title={t('auth.telegramTitle')}>
        <p className="mb-5 text-center text-sm text-secondary" data-testid="telegram-error">{state.message}</p>
        <Link to={state.mode === 'LINK' ? routes.profile : routes.login} replace>
          <Button fullWidth>{state.mode === 'LINK' ? t('auth.telegramBackToProfile') : t('auth.telegramBackToLogin')}</Button>
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell title={state.name ? t('auth.telegramHello', { name: state.name }) : t('auth.telegramTitle')}>
      <form noValidate onSubmit={(e) => void submit(e)} className="space-y-4">
        <p className="text-sm text-secondary">{t('auth.telegramEmailLead')}</p>
        <FormField label={t('common.email')} htmlFor="tg-email" error={emailError ?? undefined}>
          <Input
            id="tg-email"
            type="email"
            autoComplete="email"
            inputMode="email"
            autoFocus
            value={email}
            invalid={Boolean(emailError)}
            onChange={(e) => setEmail(e.target.value)}
          />
        </FormField>
        <Button type="submit" fullWidth loading={saving}>{t('auth.telegramCreate')}</Button>
        <p className="text-center text-xs text-muted">
          {t('auth.telegramSignupConsentPre')}
          <Link to={routes.offer} className="underline">{t('consent.offerLink')}</Link>
          {t('consent.and')}
          <Link to={routes.privacy} className="underline">{t('consent.privacyLink')}</Link>
        </p>
      </form>
    </AuthShell>
  );
}
