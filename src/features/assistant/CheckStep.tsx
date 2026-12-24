import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { assistantApi } from '@/api/assistant.ts';
import type { AssistantHint, AssistantView } from '@/api/types.ts';
import { toAppError } from '@/api/errors.ts';
import { Button } from '@/components/Button.tsx';
import { UpgradeBanner } from '@/components/UpgradeBanner.tsx';
import { toast } from '@/hooks/useToast.ts';
import { formatMoney } from '@/lib/format.ts';
import { cn } from '@/lib/cn.ts';
import { AssistantHeader } from './AssistantHeader.tsx';
import { AssistantSteps } from './AssistantSteps.tsx';
import { Bottom } from './TellStep.tsx';

const KINDS = ['FORGOT', 'CHEAP', 'MISMATCH'] as const;

/**
 * «Перевірка» — «Друге око» v1 (iteration-assistant-2b): what the estimate nearly always has and lacks, prices under
 * his oblast's market, quantities that do not agree. Every hint is «Так» or «Лишити» — nothing changes until «Так».
 * FREE sees the count and the sum of the rest behind PRO, never an empty promise.
 */
export function CheckStep({
  view,
  onChange,
  onBack,
}: {
  view: AssistantView;
  onChange: (view: AssistantView) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const eye = view.secondEye;
  const open = (eye?.visible ?? []).filter((h) => h.state === 'SHOWN');
  // «Додати всі» adds only what has a number — a card asking «скільки м²?» waits for his.
  const ready = open.filter((h) => !h.quantityEditable || h.quantity != null);

  const act = async (run: () => Promise<AssistantView>) => {
    setBusy(true);
    try {
      onChange(await run());
    } catch (err) {
      const e = toAppError(err);
      if (e.status === 409 || e.status === 404) {
        // The line changed or the hint is gone since he read it: the hints as the estimate is now.
        toast.error(t('assistant.check.stale'));
        try {
          onChange(await assistantApi.get(view.id));
        } catch {
          // the screen keeps what it had
        }
      } else {
        toast.error(e.message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <div className="flex flex-1 flex-col px-4 pt-4">
        <AssistantHeader kicker={view.projectName} title={t('assistant.check.title')} onBack={onBack} />
        <AssistantSteps current="check" />

        <div className="mb-3 flex items-baseline justify-between rounded-card border border-border bg-surface px-3.5 py-3">
          <span className="text-sm text-muted">{t('assistant.check.total')}</span>
          <span className="text-lg font-extrabold text-primary">{formatMoney(view.worksTotal ?? 0)}</span>
        </div>

        {(eye?.visible.length ?? 0) === 0 && (eye?.teasedCount ?? 0) === 0 && (
          <p className="mb-3 text-sm text-muted">{t('assistant.check.nothing')}</p>
        )}

        {KINDS.map((kind) => {
          const hints = (eye?.visible ?? []).filter((h) => h.kind === kind);
          if (hints.length === 0) return null;
          return (
            <section key={kind} className="mb-3">
              <h2 className="mb-1.5 text-[13px] font-bold uppercase tracking-wide text-muted">{t(`assistant.check.kinds.${kind}`)}</h2>
              <div className="space-y-2">
                {hints.map((h) => (
                  <HintCard
                    key={h.id}
                    hint={h}
                    busy={busy}
                    onDecide={(accept, quantity) => void act(() => assistantApi.decide(view.id, h.id, accept, quantity))}
                  />
                ))}
              </div>
            </section>
          );
        })}

        {eye && eye.teasedCount > 0 && (
          <div className="mb-3">
            <UpgradeBanner
              text={
                eye.teasedAmount > 0
                  ? t('assistant.check.teaser', { count: eye.teasedCount, sum: formatMoney(eye.teasedAmount) })
                  : t('assistant.check.teaserNoSum', { count: eye.teasedCount })
              }
              trigger="SECOND_EYE"
            />
          </div>
        )}

        {eye?.full && ready.length >= 2 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void act(() => assistantApi.acceptAll(view.id))}
            className="mb-3 text-center text-sm font-semibold text-brand-dark disabled:opacity-40"
          >
            {t('assistant.check.acceptAll', { count: ready.length })}
          </button>
        )}

        <Bottom>
          <Button
            fullWidth
            className="py-3.5 text-base shadow-cta"
            loading={busy}
            onClick={() => void act(() => assistantApi.toSend(view.id))}
          >
            {t('assistant.check.next')}
          </Button>
        </Bottom>
      </div>
    </div>
  );
}

function HintCard({
  hint,
  busy,
  onDecide,
}: {
  hint: AssistantHint;
  busy: boolean;
  onDecide: (accept: boolean, quantity?: number) => void;
}) {
  const { t } = useTranslation();
  const [qty, setQty] = useState(hint.quantity != null ? String(hint.quantity).replace('.', ',') : '');
  const decided = hint.state !== 'SHOWN';
  const unit = hint.unit ? t(`units.${hint.unit}`, { defaultValue: hint.unit }) : '';
  const quantity = Number(qty.replace(',', '.'));
  // The sum follows his number; a card whose quantity is not known shows the unit price until he types one.
  const live = hint.quantityEditable && hint.price != null ? (quantity > 0 ? quantity * hint.price : null) : hint.amount;

  return (
    <div className={cn('rounded-card border bg-surface p-3.5', decided ? 'border-border opacity-70' : 'border-amber')}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-semibold text-primary">{hint.title}</p>
        <span className="whitespace-nowrap text-sm font-bold text-primary">
          {live == null
            ? t('assistant.check.perUnit', { price: formatMoney(hint.price ?? 0), unit })
            : `${live >= 0 ? '+ ' : '− '}${formatMoney(Math.abs(live))}`}
        </span>
      </div>
      {hint.detail && <p className="mt-0.5 text-xs leading-snug text-muted">{hint.detail}</p>}
      {decided ? (
        <p className="mt-2 text-xs font-semibold text-muted">
          {hint.state === 'ACCEPTED' ? t('assistant.check.added') : t('assistant.check.left')}
        </p>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {hint.quantityEditable && (
            <>
              <input
                inputMode="decimal"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                aria-label={t('assistant.check.quantity', { name: hint.title })}
                placeholder={hint.quantity == null ? t('assistant.check.howMany') : undefined}
                className="w-20 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-center text-base text-gray-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
              />
              <span className="text-sm text-muted">{unit}</span>
            </>
          )}
          <button
            type="button"
            disabled={busy || (hint.quantityEditable && !(quantity > 0))}
            onClick={() => onDecide(true, hint.quantityEditable ? quantity : undefined)}
            className="rounded-full bg-ink px-3.5 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
          >
            {t('assistant.check.yes')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onDecide(false)}
            className="rounded-full bg-surface-sunken px-3.5 py-1.5 text-sm font-semibold text-muted"
          >
            {t('assistant.check.keep')}
          </button>
        </div>
      )}
    </div>
  );
}
