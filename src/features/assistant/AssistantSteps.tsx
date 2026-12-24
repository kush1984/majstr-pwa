import { createContext, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn.ts';

/**
 * The assistant's steps, at the top of every screen (iteration-assistant-2a): done ones dark with a tick, the
 * current one orange, the rest grey: «Розкажи → Ціна → Перевірка → Клієнту».
 */
export const ASSISTANT_STEPS = ['tell', 'price', 'check', 'send'] as const;
export type AssistantStepKey = (typeof ASSISTANT_STEPS)[number];

/**
 * A step already passed that he can go back to (owner's fixes, 2026-12-23): «Ціна» and «Перевірка». «Розкажи» is not
 * one — the words are already an estimate. Provided by the page; absent (tests, previews), the steps only show.
 */
export const AssistantStepNav = createContext<((step: 'price' | 'check') => void) | null>(null);

export function AssistantSteps({ current }: { current: AssistantStepKey }) {
  const { t } = useTranslation();
  const goTo = useContext(AssistantStepNav);
  const at = ASSISTANT_STEPS.indexOf(current);
  return (
    <ol
      className="mb-4 grid gap-1.5"
      style={{ gridTemplateColumns: `repeat(${ASSISTANT_STEPS.length}, minmax(0, 1fr))` }}
      aria-label={t('assistant.stepOf', { n: at + 1, total: ASSISTANT_STEPS.length })}
    >
      {ASSISTANT_STEPS.map((step, i) => {
        const back = goTo && i < at && (step === 'price' || step === 'check') ? () => goTo(step) : null;
        const body = (
          <>
            <span className={cn('h-1.5 rounded-full', i < at ? 'bg-ink' : i === at ? 'bg-brand' : 'bg-border')} />
            <span
              className={cn(
                'text-[11px] leading-tight',
                i < at ? 'font-semibold text-primary' : i === at ? 'font-bold text-brand-dark' : 'text-faint',
                back && 'underline decoration-dotted underline-offset-2',
              )}
            >
              {i < at ? '✓ ' : ''}
              {t(`assistant.steps.${step}`)}
            </span>
          </>
        );
        return (
          <li key={step} aria-current={i === at ? 'step' : undefined}>
            {back ? (
              <button type="button" onClick={back} className="flex w-full flex-col gap-1 pb-1 text-left"
                aria-label={t('assistant.backTo', { step: t(`assistant.steps.${step}`) })}>
                {body}
              </button>
            ) : (
              <div className="flex flex-col gap-1">{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** «Крок N з M» for the home card: where a run stands. */
export function stepNumber(step: string): number {
  if (step === 'TELL') return 1;
  if (step === 'PRICE') return 2;
  if (step === 'CHECK') return 3;
  return 4;
}
