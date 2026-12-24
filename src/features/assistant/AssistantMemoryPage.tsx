import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { assistantApi } from '@/api/assistant.ts';
import { toAppError } from '@/api/errors.ts';
import { Spinner } from '@/components/Spinner.tsx';
import { ErrorState } from '@/components/ErrorState.tsx';
import { toast } from '@/hooks/useToast.ts';
import { routes } from '@/lib/config.ts';
import { ASSISTANT_MEMORY_KEY } from './assistantKeys.ts';

/**
 * «Я → Помічник запам'ятав» (iteration-assistant-6): one screen, two lists — his words and the row each one means
 * (✕ forgets it), and the hints he left three times in a row («Повернути»). Nothing else is kept about him.
 */
export function AssistantMemoryPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const memory = useQuery({ queryKey: ASSISTANT_MEMORY_KEY, queryFn: assistantApi.memory });

  const run = async (call: Promise<void>) => {
    try {
      await call;
      await qc.invalidateQueries({ queryKey: ASSISTANT_MEMORY_KEY });
    } catch (err) {
      toast.error(toAppError(err).message);
    }
  };

  return (
    <div className="mx-auto max-w-xl px-4 pb-8 pt-4">
      <div className="mb-4 flex items-center gap-3">
        <button type="button" aria-label={t('common.back')} onClick={() => void navigate(routes.profile)}
          className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-surface-sunken text-lg text-primary">←</button>
        <h1 className="text-xl font-extrabold tracking-tight text-primary">{t('assistant.memory.title')}</h1>
      </div>
      {memory.isPending && <div className="flex justify-center py-8 text-brand"><Spinner /></div>}
      {memory.isError && <ErrorState error={memory.error} onRetry={() => void memory.refetch()} />}
      {memory.data && (
        <>
          <h2 className="mb-1 text-[13px] font-bold uppercase tracking-wide text-muted">{t('assistant.memory.wordsTitle')}</h2>
          <p className="mb-2 text-xs text-muted">{t('assistant.memory.wordsHint')}</p>
          <section className="mb-6 overflow-hidden rounded-card border border-border bg-surface">
            {memory.data.words.length === 0 && <p className="p-3.5 text-sm text-muted">{t('assistant.memory.wordsEmpty')}</p>}
            {memory.data.words.map((w) => (
              <div key={w.id} className="flex items-center gap-3 border-b border-border py-2 pl-3.5 pr-1.5 last:border-b-0">
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block font-medium text-primary">«{w.spoken}»</span>
                  <span className="block text-xs text-muted">→ {w.itemName}</span>
                </span>
                <button type="button" aria-label={t('assistant.memory.forget', { words: w.spoken })}
                  onClick={() => void run(assistantApi.forgetWord(w.id))}
                  className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl text-lg text-muted">✕</button>
              </div>
            ))}
          </section>

          <h2 className="mb-1 text-[13px] font-bold uppercase tracking-wide text-muted">{t('assistant.memory.mutedTitle')}</h2>
          <p className="mb-2 text-xs text-muted">{t('assistant.memory.mutedHint')}</p>
          <section className="overflow-hidden rounded-card border border-border bg-surface">
            {memory.data.muted.length === 0 && <p className="p-3.5 text-sm text-muted">{t('assistant.memory.mutedEmpty')}</p>}
            {memory.data.muted.map((m) => (
              <div key={m.id} className="flex items-center gap-3 border-b border-border py-2 pl-3.5 pr-2 last:border-b-0">
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block font-medium text-primary">{m.label}</span>
                  <span className="block text-xs text-muted">{t(`assistant.memory.kind.${m.kind}`)}</span>
                </span>
                <button type="button" onClick={() => void run(assistantApi.unmute(m.id))}
                  className="min-h-11 flex-shrink-0 rounded-full bg-surface-sunken px-3.5 text-sm font-semibold text-primary">
                  {t('assistant.memory.return')}
                </button>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
