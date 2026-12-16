import { useTranslation } from 'react-i18next';
import { Button } from '@/components/Button.tsx';
import { InfoPopover } from '@/components/InfoPopover.tsx';
import { track } from '@/lib/posthog.ts';
import type { WorkActStatus } from '@/api/types.ts';

/** Diia's own page on signing a document with Дія.Підпис — the working road until we integrate it. */
export const DIIA_SIGN_URL = 'https://diia.gov.ua/services/pidpisannya-dokumentiv';

/**
 * «Що далі?» at the end of the act — the act's twin of `EstimateNextStep` (owner, 2026-12-08:
 * «кнопка поділитись захована»). Sharing, the paper signature and the PDF lived behind a 🔗 icon
 * and the header's ⋮; here they are said in words where the master runs out of lines.
 *
 * <p>One primary action per state, the rest quiet rows. Every action that hands the act over goes
 * through the editor's save-first door — the block only says what is possible.</p>
 */
export function ActNextStep({
  status, canSign, onShare, onSign, onPdf,
}: {
  /** Absent on a new act — it is a draft that has no row yet. */
  status?: WorkActStatus;
  /** False on a signed act and on a view-only object. */
  canSign: boolean;
  onShare: () => void;
  onSign: () => void;
  onPdf: () => void;
}) {
  const { t } = useTranslation();
  const signed = status === 'SIGNED';
  const sent = status === 'SENT';
  const state = signed ? 'signed' : sent ? 'sent' : 'draft';

  return (
    <section data-testid="act-next-step" className="mt-4 rounded-card border border-border bg-surface p-4">
      <h2 className="text-[15px] font-bold leading-snug text-primary">{t(`acts.nextStep.${state}Title`)}</h2>
      <p className="mt-1 text-xs leading-snug text-muted">{t(`acts.nextStep.${state}Hint`)}</p>
      <Button fullWidth className="mt-3.5 min-h-[48px] text-[15px] font-semibold" onClick={signed ? onPdf : onShare}>
        {t(signed ? 'acts.nextStep.pdf' : sent ? 'acts.nextStep.showLink' : 'acts.nextStep.send')}
      </Button>
      <div className="mt-1.5 flex flex-col">
        {canSign && <SecondaryAction icon="✍️" label={t('acts.nextStep.signHere')} onClick={onSign} />}
        {signed
          ? <SecondaryAction icon="🔗" label={t('acts.nextStep.shareSigned')} onClick={onShare} />
          : <SecondaryAction icon="📄" label={t('acts.nextStep.pdf')} onClick={onPdf} />}
      </div>
      {/* Masters working for companies ask for an act with legal force (КЕП). We do not integrate
          Дія.Підпис yet — the road is our PDF signed in Diia. Never says a Majstr confirmation IS a
          qualified signature (the «Підтвердити приймання робіт» rule). The master's screen only. */}
      <div className="mt-2 flex items-start gap-1 border-t border-border pt-2">
        <a
          href={DIIA_SIGN_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => track('act_kep_hint_click')}
          className="flex min-h-[44px] flex-1 items-center text-xs leading-snug text-muted underline decoration-border underline-offset-2"
        >
          {t('acts.nextStep.kepHint')}
        </a>
        <span className="flex min-h-[44px] items-center">
          <InfoPopover text={t('acts.nextStep.kepInfo')} label={t('acts.nextStep.kepInfoLabel')} />
        </span>
      </div>
    </section>
  );
}

function SecondaryAction({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-1 text-left text-sm font-semibold text-brand active:bg-surface-sunken"
    >
      <span className="text-base leading-none">{icon}</span>
      {label}
    </button>
  );
}
