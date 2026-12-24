import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { nudgesApi } from '@/api/nudges.ts';
import { estimatesApi } from '@/api/estimates.ts';
import { toAppError } from '@/api/errors.ts';
import { ConfirmDialog } from '@/components/ConfirmDialog.tsx';
import { toast } from '@/hooks/useToast.ts';
import { routes } from '@/lib/config.ts';
import { track } from '@/lib/posthog.ts';
import { RemindClientSheet } from './RemindClientSheet.tsx';
import { viewedWhen } from './reminderText.ts';

export const NUDGE_KEY = ['nudges', 'current'] as const;

/**
 * The one nudge on the home screen (iteration-assistant-4). The server decides which and when; the card only says
 * it and offers the way on: «Нагадати клієнту» (or «Надіслати» for his own draft), «Він погодився» on a silent
 * client, «Завтра», and «⋯» → «Не нагадувати про цей …» / «… про такі». Any action takes the card away.
 */
export function NudgeCard() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: nudge } = useQuery({ queryKey: NUDGE_KEY, queryFn: nudgesApi.current, staleTime: 5 * 60_000 });
  const [more, setMore] = useState(false);
  const [remind, setRemind] = useState(false);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!nudge) return null;

  const gone = () => {
    setMore(false);
    qc.setQueryData(NUDGE_KEY, null);
    void qc.invalidateQueries({ queryKey: NUDGE_KEY });
  };
  const act = (fn: () => Promise<unknown>, event: string) => async () => {
    track('nudge_action', { kind: nudge.kind, action: event });
    try {
      await fn();
      gone();
    } catch (err) {
      toast.error(toAppError(err).message);
    }
  };

  const days = t('nudges.days', { count: nudge.days });
  const ownDraft = nudge.kind === 'ESTIMATE_NOT_SENT';
  const muteLabel = t(`nudges.mute.${nudge.kind}`);

  const open = () => {
    track('nudge_action', { kind: nudge.kind, action: 'open' });
    void nudgesApi.acted(nudge.kind, nudge.entityId, 'OPENED').catch(() => undefined);
    void navigate(ownDraft ? routes.estimate(nudge.entityId) : routes.project(nudge.projectId));
  };

  const agreed = async () => {
    setBusy(true);
    try {
      await estimatesApi.agreeOffline(nudge.entityId);
      track('estimate_agreed_offline', {});
      toast.success(t('nudges.agreedDone'));
      setAgree(false);
      gone();
      void qc.invalidateQueries({ queryKey: ['project-estimates'] });
      void qc.invalidateQueries({ queryKey: ['projects'] });
    } catch (err) {
      toast.error(toAppError(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-4 rounded-card border border-warning/40 bg-warning/10 p-3.5" aria-live="polite">
      <div className="flex items-start gap-2">
        <span className="text-lg" aria-hidden="true">🔔</span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold text-primary">{t(`nudges.title.${nudge.kind}`)}</p>
          <button type="button" onClick={open} className="block max-w-full truncate text-left text-sm font-medium text-primary underline-offset-2 hover:underline">
            {nudge.projectName}
          </button>
          <p className="text-sm text-secondary">
            {t(`nudges.since.${nudge.kind}`, { days })}
            {nudge.kind === 'CLIENT_SILENT' && nudge.clientViewedAt
              ? ` · ${t('nudges.viewed', { when: viewedWhen(t, nudge.clientViewedAt) })}` : ''}
          </p>
        </div>
        <button type="button" aria-label={t('nudges.moreLabel')} aria-expanded={more} onClick={() => setMore((m) => !m)}
          className="-mr-1 -mt-1 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg text-lg text-muted">⋯</button>
      </div>

      {more ? (
        <div className="mt-2 flex flex-col items-start gap-1">
          <button type="button" className="py-1.5 text-sm font-semibold text-primary"
            onClick={() => void act(() => nudgesApi.mute(nudge.kind, nudge.entityId), 'mute')()}>{muteLabel}</button>
          <button type="button" className="py-1.5 text-sm font-semibold text-primary"
            onClick={() => void act(() => nudgesApi.setEnabled(nudge.kind, false), 'kind_off')()}>
            {t('nudges.muteKind')}
          </button>
        </div>
      ) : (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          {/* The three actions stay on one row at 375 px (owner, 2026-12-24): «Погоджено» (2026-12-24) fits at 360 px too. */}
          <button type="button" onClick={ownDraft ? open : () => setRemind(true)}
            className="min-h-[40px] whitespace-nowrap rounded-full bg-ink px-2.5 py-1.5 text-[13px] font-semibold text-white">
            {ownDraft ? t('nudges.sendDraft') : t('nudges.remindClient')}
          </button>
          {nudge.kind === 'CLIENT_SILENT' && (
            <button type="button" className="min-h-[40px] whitespace-nowrap py-1.5 text-[13px] font-semibold text-brand" onClick={() => setAgree(true)}>
              {t('nudges.agreed')}
            </button>
          )}
          <button type="button" className="min-h-[40px] whitespace-nowrap py-1.5 text-[13px] font-semibold text-muted"
            onClick={() => void act(() => nudgesApi.snooze(nudge.kind, nudge.entityId), 'snooze')()}>
            {t('nudges.tomorrow')}
          </button>
        </div>
      )}

      <RemindClientSheet nudge={remind ? nudge : null} onClose={() => setRemind(false)}
        onDone={() => { setRemind(false); gone(); }} />
      <ConfirmDialog
        open={agree}
        title={t('nudges.agreeTitle')}
        message={t('nudges.agreeMessage')}
        confirmLabel={t('nudges.agreeConfirm')}
        loading={busy}
        tone="primary"
        onConfirm={() => void agreed()}
        onClose={() => setAgree(false)}
      />
    </section>
  );
}
