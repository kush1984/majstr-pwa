import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { AssistantView } from '@/api/types.ts';
import { Button } from '@/components/Button.tsx';
import { routes } from '@/lib/config.ts';
import { formatMoney } from '@/lib/format.ts';
import { Bottom } from './TellStep.tsx';

/**
 * «Ціну надіслано!» (iteration-assistant-2a): how long it took from the first word, and what is already made —
 * only what exists (the object, the estimate); nothing is promised that the app has not done.
 */
export function DoneStep({ view }: { view: AssistantView }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const seconds = view.seconds ?? 0;
  const took = seconds >= 60
    ? t('assistant.done.minutes', { m: Math.floor(seconds / 60), s: seconds % 60 })
    : t('assistant.done.seconds', { s: seconds });
  // What «Друге око» added and is still in the estimate (2026-12-24); nothing said at zero.
  const added = view.addedByCheck ?? 0;

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <div className="flex flex-1 flex-col px-4 pt-4">
        <div className="flex flex-col items-center pt-10 text-center">
          <div className="flex h-[88px] w-[88px] items-center justify-center rounded-full bg-success-soft text-[40px]">✅</div>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-primary">{t('assistant.done.title')}</h1>
          {added > 0 && (
            <p className="mt-1 text-base font-bold text-success">{t('assistant.done.added', { sum: formatMoney(added) })}</p>
          )}
          <p className="mt-1 text-sm text-muted">
            {t(view.source === 'SKETCH' ? 'assistant.done.tookSketch' : 'assistant.done.took')} <b className="text-primary">{took}</b>
          </p>
        </div>
        <div className="mt-6 rounded-card border border-border bg-surface p-3.5">
          <p className="mb-2 text-[13px] font-bold uppercase tracking-wide text-primary">{t('assistant.done.ready')}</p>
          {view.projectName && (
            <div className="flex items-center gap-3 py-1.5 text-sm text-primary">
              <span className="text-lg" aria-hidden="true">📁</span>
              {t('assistant.done.object', { name: view.projectName })}
            </div>
          )}
          <div className="flex items-center gap-3 py-1.5 text-sm text-primary">
            <span className="text-lg" aria-hidden="true">🧾</span>
            {t('assistant.done.estimate', { sum: formatMoney(view.worksTotal ?? 0) })}
          </div>
        </div>
        <Bottom>
          <Button
            fullWidth
            className="py-3.5 text-base shadow-cta"
            onClick={() => void navigate(view.projectId ? routes.project(view.projectId) : routes.projects)}
          >
            {t('assistant.done.toObject')}
          </Button>
        </Bottom>
      </div>
    </div>
  );
}
