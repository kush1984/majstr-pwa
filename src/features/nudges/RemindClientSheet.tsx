import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { estimateShareApi, actPortalApi } from '@/api/portal.ts';
import { nudgesApi } from '@/api/nudges.ts';
import type { NudgeView } from '@/api/types.ts';
import { toAppError } from '@/api/errors.ts';
import { Modal } from '@/components/Modal.tsx';
import { Button } from '@/components/Button.tsx';
import { Spinner } from '@/components/Spinner.tsx';
import { toast } from '@/hooks/useToast.ts';
import { useMe } from '@/features/auth/useMe.ts';
import { track } from '@/lib/posthog.ts';
import { reminderText } from './reminderText.ts';

/**
 * «Нагадати клієнту» (iteration-assistant-4): a ready text the master sends HIMSELF — Viber, Telegram, SMS. We send
 * the client nothing. The link (when the thing has one) is fetched as the sheet opens, before the tap: an await
 * between the tap and `navigator.share` spends the gesture and the share sheet never opens.
 */
export function RemindClientSheet({ nudge, onClose, onDone }: {
  nudge: NudgeView | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const { data: me } = useMe();
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setUrl(null);
    setFailed(false);
    if (!nudge) return;
    const wantsLink = nudge.kind === 'ACT_NOT_SIGNED' || (nudge.kind === 'CLIENT_SILENT' && nudge.hasLink);
    if (!wantsLink) return;
    let gone = false;
    setLoading(true);
    const mint = nudge.kind === 'ACT_NOT_SIGNED'
      ? actPortalApi.publish(nudge.entityId).then((s) => s.url)
      : estimateShareApi.create(nudge.entityId).then((l) => l.url);
    mint
      .then((u) => { if (!gone) setUrl(u ?? null); })
      .catch((err: unknown) => {
        if (gone) return;
        setFailed(true);
        toast.error(toAppError(err).message);
      })
      .finally(() => { if (!gone) setLoading(false); });
    return () => { gone = true; };
  }, [nudge, attempt]);

  if (!nudge) return null;
  const text = reminderText(t, nudge, url, me?.fullName ?? null);
  // An act's reminder IS its link: without one there is nothing worth sending (owner, 2026-12-24).
  const blocked = loading || (nudge.kind === 'ACT_NOT_SIGNED' && !url);

  const done = () => {
    track('nudge_remind_client', { kind: nudge.kind });
    void nudgesApi.acted(nudge.kind, nudge.entityId, 'REMIND_CLIENT').catch(() => undefined);
    onDone();
  };

  const share = async () => {
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ text });
      } else {
        await navigator.clipboard.writeText(text);
        toast.success(t('nudges.remind.copied'));
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return; // he closed the share sheet
      toast.error(t('nudges.remind.failed'));
      return;
    }
    done();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t('nudges.remind.copied'));
    } catch {
      toast.error(t('nudges.remind.failed'));
      return;
    }
    done();
  };

  return (
    <Modal open onClose={onClose} title={t('nudges.remind.title')}>
      <p className="mb-2 text-sm text-muted">{t('nudges.remind.hint')}</p>
      <div className="mb-4 min-h-[96px] whitespace-pre-wrap break-words rounded-card border border-border bg-surface-sunken p-3 text-sm text-primary">
        {loading ? <Spinner size="sm" /> : text}
      </div>
      {failed && (
        <button type="button" onClick={() => setAttempt((n) => n + 1)}
          className="mb-2 w-full py-2 text-center text-sm font-semibold text-brand">
          {t('nudges.remind.retry')}
        </button>
      )}
      <Button fullWidth className="py-3 text-base" disabled={blocked} onClick={() => void share()}>
        {t('nudges.remind.send')}
      </Button>
      <button type="button" disabled={blocked} onClick={() => void copy()}
        className="mt-1 w-full py-2.5 text-center text-sm font-semibold text-brand disabled:opacity-50">
        {t('nudges.remind.copy')}
      </button>
    </Modal>
  );
}
