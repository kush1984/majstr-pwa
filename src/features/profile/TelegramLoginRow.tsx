import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authApi } from '@/api/auth.ts';
import { toAppError } from '@/api/errors.ts';
import { ConfirmDialog } from '@/components/ConfirmDialog.tsx';
import { toast } from '@/hooks/useToast.ts';
import { routes } from '@/lib/config.ts';
import { beginTelegramLogin } from '@/features/auth/telegramLogin.ts';
import { TELEGRAM_KEY } from '@/features/inbox/useInbox.ts';

export const TELEGRAM_LOGIN_KEY = ['telegram-login'] as const;

/**
 * Profile → «Вхід через Telegram» (V244): link the Telegram he signs in with, or unlink it. Unlinking is
 * refused while Telegram is his only way in — the server says so in his words. Hidden while the server has
 * no Telegram sign-in.
 */
export function TelegramLoginRow() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const status = useQuery({ queryKey: TELEGRAM_LOGIN_KEY, queryFn: () => authApi.telegramLoginStatus() });
  const [busy, setBusy] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const unlink = useMutation({
    mutationFn: () => authApi.telegramUnlink(),
    onSuccess: (next) => {
      qc.setQueryData(TELEGRAM_LOGIN_KEY, next);
      // The bot goes with it (deep review B2): its chat would sign the same Telegram back in.
      void qc.invalidateQueries({ queryKey: TELEGRAM_KEY });
      setConfirmUnlink(false);
    },
    onError: (err) => {
      setConfirmUnlink(false);
      toast.error(toAppError(err).message);
    },
  });

  if (!status.data?.available) return null;
  const { linked, username, canUnlink } = status.data;

  const link = async () => {
    setBusy(true);
    try {
      await beginTelegramLogin('LINK', routes.profile);
    } catch (err) {
      setBusy(false);
      toast.error(toAppError(err).message);
    }
  };

  return (
    <div className="flex w-full items-center gap-3 border-b border-border p-3.5 last:border-b-0">
      <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] bg-surface-sunken text-base text-secondary">
        🔑
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-primary">{t('profile.telegramLogin')}</span>
        <span className="block text-xs text-muted">
          {linked
            ? t('profile.telegramLoginOn', { username: username ? `@${username}` : '' })
            : t('profile.telegramLoginSub')}
        </span>
      </span>
      {linked ? (
        <button type="button" onClick={() => canUnlink ? setConfirmUnlink(true) : toast.info(t('profile.telegramLoginOnlyWay'))}
          className="min-h-11 flex-shrink-0 px-2 text-sm font-semibold text-muted">
          {t('profile.telegramLoginUnlink')}
        </button>
      ) : (
        <button type="button" onClick={() => void link()} disabled={busy}
          className="min-h-11 flex-shrink-0 rounded-full bg-brand-soft px-3.5 text-sm font-semibold text-brand disabled:opacity-60">
          {t('profile.telegramLoginLink')}
        </button>
      )}
      <ConfirmDialog
        open={confirmUnlink}
        title={t('profile.telegramLoginUnlinkTitle')}
        message={t('profile.telegramLoginUnlinkConfirm')}
        confirmLabel={t('profile.telegramLoginUnlink')}
        loading={unlink.isPending}
        onConfirm={() => unlink.mutate()}
        onClose={() => setConfirmUnlink(false)}
      />
    </div>
  );
}
