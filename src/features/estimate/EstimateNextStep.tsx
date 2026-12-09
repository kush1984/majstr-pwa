import { useTranslation } from 'react-i18next';
import { Button } from '@/components/Button.tsx';
import { formatDate } from '@/lib/format.ts';
import { usePush } from '@/hooks/usePush.ts';
import { isIOS, isStandalone } from '@/lib/push.ts';
import { toast } from '@/hooks/useToast.ts';
import type { EstimateStatus } from '@/api/types.ts';

/**
 * «Що далі?» — the block that closes the estimate editor, sitting after the last position and
 * INSIDE the scroll.
 *
 * <p>It exists because of a measured failure: 90 masters created an estimate and 13 shared it. The
 * sharing action was never missing — it was the seventh row of a speed-dial behind a «＋» button
 * that reads as «add», and a master who wrote to us said in as many words that he «не розібрався,
 * що є фаб батон який має меню всередині». A finished estimate has exactly one obvious next move,
 * so the screen should say it in words at the point where the master runs out of positions.</p>
 *
 * <p><b>Not sticky and not fixed, deliberately.</b> Pinned to the viewport it would fight the
 * summary sheet and the FAB for the same thumb zone — three floating things at the bottom of one
 * screen. In the scroll it is simply the end of the document, which is where «what now» belongs.</p>
 *
 * <p><b>Exactly one primary action per state</b>, full width and ≥48 px; everything else is a quiet
 * text row. The moment a second loud button appears the block stops answering the question it asks
 * in its own heading.</p>
 *
 * <p>REJECTED renders as DRAFT on purpose: nothing in the product can currently produce that status
 * (the only write is a hand-made PUT), and a rejected estimate is editable and re-sendable anyway.
 * One branch, no dead screen — see the open-questions entry.</p>
 */
export function EstimateNextStep({
  status,
  signedAt,
  onShare,
  onCreateAct,
  onClosePositions,
  onMaterials,
  showMaterials,
  onPdf,
  pdfLoading = false,
  zeroCount = 0,
}: {
  status: EstimateStatus;
  /** When the client signed it; absent on anything but a SIGNED estimate. */
  signedAt?: string | null;
  onShare: () => void;
  /** Absent on an ADDENDUM («Матеріали за чеками / Додатково до акта № N»): its lines were already
   *  accepted by the act that made it, and the server refuses to close them with another one. */
  onCreateAct?: () => void;
  /** «Закрити позиції» (V236) — work done without an act; offered beside «Створити акт» on a signed,
   *  counted estimate, absent otherwise (owner, 2026-12-09: «щоб майстер все мав під руками»). */
  onClosePositions?: () => void;
  onMaterials: () => void;
  /** False only when the server says nothing can be calculated for this estimate's trades (V129). */
  showMaterials: boolean;
  onPdf: () => void;
  /** The PDF is being made — the row says so and ignores a second tap (review P1-17). */
  pdfLoading?: boolean;
  /** Works/materials with no quantity — said under the hint, so the master is not surprised by the
   *  question «Прибрати?» when he taps the button. Never on a signed estimate. */
  zeroCount?: number;
}) {
  const { t } = useTranslation();

  const signed = status === 'SIGNED';
  const sent = status === 'SENT';

  const title = signed
    ? (signedAt != null
      ? t('estimate.nextStep.signedTitle', { date: formatDate(signedAt) })
      : t('estimate.nextStep.signedTitleNoDate'))
    : sent
      ? t('estimate.nextStep.sentTitle')
      : t('estimate.nextStep.draftTitle');
  const hint = signed
    ? (onCreateAct ? t('estimate.nextStep.signedHint') : t('estimate.nextStep.addendumHint'))
    : sent
      ? t('estimate.nextStep.sentHint')
      : t('estimate.nextStep.draftHint');
  const primary = signed
    ? (onCreateAct ? { label: t('estimate.nextStep.createAct'), onClick: onCreateAct } : null)
    : sent
      // The reminder this used to carry was dropped by the master: there is no reminder flow, and
      // re-sending the same letter is not one. What he actually needs at this point is the link
      // itself — Ukrainian masters nudge a client in Viber or Telegram, not by email.
      ? { label: t('estimate.nextStep.showLink'), onClick: onShare }
      : { label: t('estimate.nextStep.send'), onClick: onShare };

  return (
    <section
      data-testid="estimate-next-step"
      className="mt-4 rounded-card border border-border bg-surface p-4"
    >
      <h2 className="text-[15px] font-bold leading-snug text-primary">{title}</h2>
      <p className="mt-1 text-xs leading-snug text-muted">{hint}</p>
      {!signed && zeroCount > 0 && (
        <p data-testid="estimate-zero-lines" className="mt-1 text-xs font-semibold leading-snug text-amber-strong">
          {t('estimate.nextStep.zeroLines', { count: zeroCount })}
        </p>
      )}
      {/* A signed estimate offers its two ways to close work side by side, one size (owner, 2026-12-09:
          «цим будуть більше користуватись ніж актами») — both filled, equal (owner: «зроби ті кнопки одинаковими»). */}
      {signed && onClosePositions ? (
        <div className="mt-3.5 flex gap-2">
          <Button fullWidth className="min-h-[48px] text-[15px] font-semibold" onClick={onClosePositions}>
            {t('estimate.nextStep.closePositions')}
          </Button>
          {primary && (
            <Button fullWidth className="min-h-[48px] text-[15px] font-semibold" onClick={primary.onClick}>
              {primary.label}
            </Button>
          )}
        </div>
      ) : primary && (
        <Button fullWidth className="mt-3.5 min-h-[48px] text-[15px] font-semibold" onClick={primary.onClick}>
          {primary.label}
        </Button>
      )}
      {/* Quiet on purpose: these are alternatives, not competitors. Full-width rows so the tap
          target is the whole line rather than the words. */}
      <div className="mt-1.5 flex flex-col">
        {sent && <SignaturePushOffer />}

        {/* Absent, not disabled: on a trade V127 has no norms for there is nothing to explain. */}
        {showMaterials && (
          <SecondaryAction icon="🧮" label={t('estimate.nextStep.materials')} onClick={onMaterials} />
        )}
        <SecondaryAction icon="📄" label={pdfLoading ? t('estimate.nextStep.pdfLoading') : t('estimate.nextStep.pdf')}
          onClick={onPdf} disabled={pdfLoading} />
      </div>
    </section>
  );
}

/**
 * «Сповістити, коли клієнт підпише» — offered where the master is WAITING for a signature (master
 * feedback). The push on a portal signature always existed, but switching it on lived only behind a
 * toggle in «Я», so a master with several objects kept opening estimates to check. Shown only while
 * this device is not subscribed and can be; on an iPhone outside the installed app it says how.
 */
function SignaturePushOffer() {
  const { t } = useTranslation();
  const { permission, isSubscribed, isReady, isBusy, enable } = usePush();
  if (!isReady || isSubscribed) return null;
  if (permission === 'unsupported') {
    return isIOS() && !isStandalone()
      ? <p className="px-1 py-2 text-xs text-muted">🔔 {t('estimate.nextStep.notifyInstall')}</p>
      : null;
  }
  if (permission === 'denied') return null;
  const turnOn = async () => {
    const r = await enable();
    if (r.ok) toast.success(t('estimate.nextStep.notifyOn'));
    else if (r.error) toast.error(r.error);
  };
  return (
    <SecondaryAction icon="🔔" label={t('estimate.nextStep.notifySigned')} onClick={() => void turnOn()}
      disabled={isBusy} />
  );
}

function SecondaryAction({ icon, label, onClick, disabled = false }: {
  icon: string; label: string; onClick: () => void; disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-busy={disabled}
      className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-1 text-left text-sm font-semibold text-brand active:bg-surface-sunken disabled:opacity-60"
    >
      <span className="text-base leading-none">{icon}</span>
      {label}
    </button>
  );
}

/**
 * In place of «Кошторис готовий?» while a DRAFT still sums to 0 — straight out of a bundle every
 * quantity is 0, and the block used to offer to send the client an estimate for 0 ₴ (review P1-11).
 * Says how many lines still need a quantity and takes the master to the first of them.
 */
export function FillQuantitiesHint({ count, onGo }: { count: number; onGo: () => void }) {
  const { t } = useTranslation();
  return (
    <section data-testid="estimate-fill-quantities" className="mt-4 rounded-card border border-border bg-surface p-4">
      <h2 className="text-[15px] font-bold leading-snug text-primary">{t('estimate.nextStep.fillTitle', { count })}</h2>
      <p className="mt-1 text-xs leading-snug text-muted">{t('estimate.nextStep.fillHint')}</p>
      <Button fullWidth variant="secondary" className="mt-3.5 min-h-[48px] text-[15px] font-semibold" onClick={onGo}>
        {t('estimate.nextStep.fillGo')}
      </Button>
    </section>
  );
}
