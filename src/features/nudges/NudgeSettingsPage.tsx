import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { nudgesApi } from '@/api/nudges.ts';
import type { NudgeKind, NudgePrefsView } from '@/api/types.ts';
import { toAppError } from '@/api/errors.ts';
import { Spinner } from '@/components/Spinner.tsx';
import { ErrorState } from '@/components/ErrorState.tsx';
import { toast } from '@/hooks/useToast.ts';
import { routes } from '@/lib/config.ts';
import { NUDGE_KEY } from './NudgeCard.tsx';

const PREFS_KEY = ['nudges', 'prefs'] as const;
const ORDER: NudgeKind[] = ['CLIENT_SILENT', 'ACT_NOT_SIGNED', 'ESTIMATE_NOT_SENT', 'CLIENT_OWES'];

/** «Я → Підказки» (iteration-assistant-4): a switch per kind, and what he muted with «Повернути». */
export function NudgeSettingsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const prefs = useQuery({ queryKey: PREFS_KEY, queryFn: nudgesApi.prefs });

  const save = async (call: Promise<NudgePrefsView>) => {
    try {
      qc.setQueryData(PREFS_KEY, await call);
      void qc.invalidateQueries({ queryKey: NUDGE_KEY });
    } catch (err) {
      toast.error(toAppError(err).message);
    }
  };

  return (
    <div className="mx-auto max-w-xl px-4 pb-8 pt-4">
      <div className="mb-4 flex items-center gap-3">
        <button type="button" aria-label={t('common.back')} onClick={() => void navigate(routes.profile)}
          className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-surface-sunken text-lg text-primary">←</button>
        <h1 className="text-xl font-extrabold tracking-tight text-primary">{t('nudges.settings.title')}</h1>
      </div>
      <p className="mb-3 text-sm text-muted">{t('nudges.settings.hint')}</p>
      {prefs.isPending && <div className="flex justify-center py-8 text-brand"><Spinner /></div>}
      {prefs.isError && <ErrorState error={prefs.error} onRetry={() => void prefs.refetch()} />}
      {prefs.data && (
        <>
          <section className="overflow-hidden rounded-card border border-border bg-surface">
            {ORDER.map((kind) => {
              const on = prefs.data.kinds.find((k) => k.kind === kind)?.enabled ?? false;
              return (
                <div key={kind} className="flex items-center gap-3 border-b border-border p-3.5 last:border-b-0">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-primary">{t(`nudges.settings.kind.${kind}`)}</span>
                    <span className="block text-xs text-muted">{t(`nudges.settings.sub.${kind}`)}</span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label={t(`nudges.settings.kind.${kind}`)}
                    onClick={() => void save(nudgesApi.setEnabled(kind, !on))}
                    className={`relative h-6 w-11 flex-shrink-0 rounded-full transition-colors before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] ${
                      on ? 'bg-brand' : 'bg-border'
                    }`}
                  >
                    <span className={`absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      on ? 'translate-x-[22px]' : 'translate-x-0.5'
                    }`} />
                  </button>
                </div>
              );
            })}
          </section>
          <p className="mt-2 text-xs text-muted">{t('nudges.settings.push')}</p>

          <h2 className="mb-2 mt-5 text-[13px] font-bold uppercase tracking-wide text-primary">{t('nudges.settings.muted')}</h2>
          {prefs.data.muted.length === 0 ? (
            <p className="text-sm text-muted">{t('nudges.settings.noneMuted')}</p>
          ) : (
            <section className="overflow-hidden rounded-card border border-border bg-surface">
              {prefs.data.muted.map((m) => (
                <div key={`${m.kind}|${m.entityId}`} className="flex items-center gap-3 border-b border-border p-3.5 last:border-b-0">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-primary">{m.projectName}</span>
                    <span className="block truncate text-xs text-muted">
                      {t(`nudges.settings.kind.${m.kind}`)}{m.name ? ` · ${m.name}` : ''}
                    </span>
                  </span>
                  <button type="button" onClick={() => void save(nudgesApi.unmute(m.kind, m.entityId))}
                    className="min-h-[40px] flex-shrink-0 px-2 text-sm font-semibold text-brand">
                    {t('nudges.settings.unmute')}
                  </button>
                </div>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}
