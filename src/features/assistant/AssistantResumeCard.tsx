import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { assistantApi } from '@/api/assistant.ts';
import { Button } from '@/components/Button.tsx';
import { routes } from '@/lib/config.ts';
import { cn } from '@/lib/cn.ts';
import { ASSISTANT_OPEN_KEY } from './AssistantPage.tsx';
import { ASSISTANT_STEPS, stepNumber } from './AssistantSteps.tsx';

/**
 * «Продовжити — крок N з M» on the home screen (iteration-assistant-2a): a run he left half-way, on any device —
 * the step lives on the server. «✕» puts it away; nothing else is lost.
 */
export function AssistantResumeCard() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const open = useQuery({ queryKey: ASSISTANT_OPEN_KEY, queryFn: assistantApi.open, staleTime: 60_000 });
  const run = open.data;
  if (!run) return null;
  const n = stepNumber(run.step);
  // «Перевірив» only once nothing waits for his «Так» / «Лишити».
  const unchecked = run.step === 'CHECK' && (run.secondEye?.visible ?? []).some((h) => h.state === 'SHOWN');
  const status = unchecked ? 'checkOpen' : run.step.toLowerCase();

  return (
    <div className="mb-3 rounded-card border border-brand bg-surface p-3.5 shadow-card-md">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-brand-soft text-xl text-brand" aria-hidden="true">
          🎤
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-bold text-primary">{run.projectName ?? t('assistant.resume.newObject')}</p>
          <p className="text-xs text-muted">{t(`assistant.resume.${status}`)}</p>
        </div>
        <button
          type="button"
          aria-label={t('assistant.resume.dismiss')}
          onClick={() => {
            qc.setQueryData(ASSISTANT_OPEN_KEY, null);
            void assistantApi.dismiss(run.id);
          }}
          className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-muted"
        >
          ✕
        </button>
      </div>
      <div className="mt-3 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${ASSISTANT_STEPS.length}, minmax(0, 1fr))` }}>
        {ASSISTANT_STEPS.map((s, i) => (
          <span key={s} className={cn('h-1.5 rounded-full', i + 1 < n ? 'bg-ink' : i + 1 === n ? 'bg-brand' : 'bg-border')} />
        ))}
      </div>
      <Button fullWidth className="mt-3" onClick={() => void navigate(routes.assistantRun(run.id), { state: { entry: 'resume' } })}>
        {t('assistant.resume.continue', { n, total: ASSISTANT_STEPS.length })}
      </Button>
    </div>
  );
}
