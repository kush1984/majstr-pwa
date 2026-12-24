import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/Modal.tsx';
import { Button } from '@/components/Button.tsx';
import { EmailVerifyModal } from '@/features/email/EmailVerifyModal.tsx';
import { useEmailGate } from '@/features/email/useEmailGate.ts';
import { useResendVerification } from '@/features/email/useEmailVerification.ts';
import { useMe } from '@/features/auth/useMe.ts';
import { savePendingPurchase } from './pendingPurchase.ts';
import { toast } from '@/hooks/useToast.ts';
import { toAppError } from '@/api/errors.ts';
import { billingApi } from '@/api/billing.ts';
import { cn } from '@/lib/cn.ts';
import { routes } from '@/lib/config.ts';
import { usePlanLimits } from '@/features/plan/usePlanLimits.ts';
import { ProPlusSheet } from './ProPlusSheet.tsx';
import type { BillingPeriod } from '@/api/types.ts';

export type PurchaseTab = 'pro' | 'object';
/** What the caller came for: only PRO, only one object, or the choice (the object cap). */
export type PurchaseMode = PurchaseTab | 'choice';

/**
 * The one purchase sheet, opened for what the master came for. «Оновити до PRO» shows PRO alone;
 * «Купити обʼєкт разово» shows ONE object without a subscription (V214) alone; the object cap shows
 * both as two tabs under «Обрати тариф», starting on the object. Each panel has its own orange button.
 * Both panels share one grid cell, so switching tabs never changes the sheet's size.
 * Amounts are shown for clarity but owned by the server: PRO sends only the period, the object nothing.
 *
 * <p>The email comes FIRST (iteration-warm-masters, A): the server refuses a checkout to an unverified
 * account, and he used to find that out only after picking a tariff and tapping «Оплатити». Now an
 * unverified master sees the letter step instead of the tariffs; the sheet remembers the purchase
 * (`pendingPurchase.ts`) and `PendingPurchaseHost` opens it again once the email is verified.</p>
 */
export function UpgradeIntentModal({ open, onClose, mode = 'pro', trigger, unlockProjectId }: {
  open: boolean;
  onClose: () => void;
  mode?: PurchaseMode;
  /** The PRO button he tapped (`upgradeApi.click`): the PRO tab's first line names what he came for. */
  trigger?: string;
  /** The object tab buys THIS existing object out of its limits — view-only or at its estimate cap — not a new one. */
  unlockProjectId?: string;
}) {
  const { t } = useTranslation();
  const limits = usePlanLimits();
  const { data: me } = useMe();
  const gate = useEmailGate();
  const resend = useResendVerification();
  // A cached «verified» is safe to trust (one-way); a cached «no» is asked again (useEmailGate).
  const [email, setEmail] = useState<'checking' | 'verified' | 'unverified'>(
    me?.emailVerified ? 'verified' : 'checking');
  const [busy, setBusy] = useState(false);
  const [proPlusOpen, setProPlusOpen] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [period, setPeriod] = useState<BillingPeriod>('MONTH');
  // Default ON — the price + cadence are shown right next to it (honest opt-in),
  // and it's cancellable in one tap in the profile.
  const [autoRenew, setAutoRenew] = useState(true);
  const startTab: PurchaseTab = mode === 'pro' ? 'pro' : 'object';
  const [tab, setTab] = useState<PurchaseTab>(startTab);

  // Each opening starts on the tab its caller asked for, not on the one left last time.
  useEffect(() => {
    if (open) setTab(startTab);
  }, [open, startTab]);

  useEffect(() => {
    if (!open || email === 'verified') return;
    let cancelled = false;
    void gate().then((ok) => { if (!cancelled) setEmail(ok ? 'verified' : 'unverified'); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening
  }, [open]);

  const sendLetter = async () => {
    try {
      await resend.mutateAsync();
      savePendingPurchase({
        mode, trigger, unlockProjectId, path: window.location.pathname + window.location.search,
      });
      toast.success(t('purchase.verifySent'));
      onClose();
    } catch (err) {
      const e = toAppError(err);
      toast.error(e.status === 429 ? t('email.waitBeforeResendShort') : e.message);
    }
  };

  // Offered only where monobank will actually save the card — a box that does nothing is a broken promise.
  const autoRenewAvailable = limits.data?.autoRenewAvailable === true;
  const renew = autoRenewAvailable && autoRenew;
  const objectPrice = limits.data?.objectPrice;
  const objectOffered = limits.data?.plan === 'FREE' && objectPrice != null;
  // A paying master, or an older server, only ever sees PRO.
  const shown: PurchaseTab = objectOffered && mode !== 'pro' ? tab : 'pro';
  const withTabs = objectOffered && mode === 'choice';
  const title = withTabs ? 'purchase.title' : shown === 'object' ? 'purchase.objectTitle' : 'billing.proTitle';

  const startCheckout = async (checkout: () => Promise<{ pageUrl: string }>) => {
    setBusy(true);
    try {
      const { pageUrl } = await checkout();
      // Leaves the app for the monobank hosted page (or the dev return URL).
      window.location.href = pageUrl;
    } catch (err) {
      setBusy(false); // stay on the modal so the user can retry
      // No payment without a verified email — route to the verify modal (consistent
      // with the trial/share/PDF gates) instead of a bare, out-of-context toast.
      if (toAppError(err).code === 'EMAIL_NOT_VERIFIED') {
        onClose();
        setVerifyOpen(true);
      } else {
        toast.error(toAppError(err).message);
      }
    }
  };
  const pay = () => startCheckout(() =>
    shown === 'object' ? billingApi.checkoutObject(unlockProjectId) : billingApi.checkout(period, renew));

  // Cheapest-per-month last: the eye lands on the annual tariff after seeing the others.
  const periods: { value: BillingPeriod; title: string; price: string; note?: string; badge?: string }[] = [
    { value: 'MONTH', title: t('billing.periodMonth'), price: t('billing.periodMonthPrice') },
    {
      value: 'HALF_YEAR',
      title: t('billing.periodHalfYear'),
      price: t('billing.periodHalfYearPrice'),
      note: t('billing.periodHalfYearNote'),
    },
    {
      value: 'YEAR',
      title: t('billing.periodYear'),
      price: t('billing.periodYearPrice'),
      note: t('billing.periodYearNote'),
      badge: t('billing.periodBadge'),
    },
  ];

  const autoRenewHint: Record<BillingPeriod, string> = {
    MONTH: t('billing.autoRenewHint'),
    HALF_YEAR: t('billing.autoRenewHintHalfYear'),
    YEAR: t('billing.autoRenewHintYear'),
  };

  // Said beside the pay button, not only under the box: what this tap commits to.
  const payNote: Record<BillingPeriod, string> = {
    MONTH: t('billing.payRenewNoteMonth'),
    HALF_YEAR: t('billing.payRenewNoteHalfYear'),
    YEAR: t('billing.payRenewNoteYear'),
  };

  // «Розпізнавання ескізу — у PRO.» — what he tapped for, above the general line. A button with no
  // line of its own (the profile's) shows only the general one.
  const why = trigger ? t(`purchase.why.${trigger}`, { defaultValue: '' }) : '';
  const periodPrice: Record<BillingPeriod, string> = {
    MONTH: t('billing.periodMonthPrice'),
    HALF_YEAR: t('billing.periodHalfYearPrice'),
    YEAR: t('billing.periodYearPrice'),
  };

  if (email !== 'verified') {
    return (
      <Modal open={open} onClose={onClose} title={t('purchase.verifyTitle')}>
        {email === 'checking' ? (
          <p className="py-6 text-center text-sm text-muted">{t('common.loading')}</p>
        ) : (
          <div className="space-y-4">
            <div className="flex gap-3">
              <span className="text-2xl leading-none" aria-hidden="true">✉️</span>
              <p className="text-sm text-secondary">{t('purchase.verifyBody', { email: me?.email ?? '' })}</p>
            </div>
            <Button fullWidth loading={resend.isPending} onClick={() => void sendLetter()}>
              {t('email.sendLetter')}
            </Button>
          </div>
        )}
      </Modal>
    );
  }

  const tabs: { value: PurchaseTab; label: string }[] = [
    { value: 'pro', label: t('purchase.tabPro') },
    { value: 'object', label: t('purchase.tabObject', { price: objectPrice }) },
  ];

  return (
    <>
    {/* Hidden, not stacked, while PRO+ is open: two sheets share one «назад», and Escape closed this one under it. */}
    <Modal open={open && !proPlusOpen} onClose={onClose} title={t(title)}>
      <div className="space-y-3">
        {withTabs && (
          <div role="tablist" className="grid grid-cols-2 gap-2">
            {tabs.map((x) => (
              <button
                key={x.value}
                type="button"
                role="tab"
                aria-selected={shown === x.value}
                onClick={() => setTab(x.value)}
                // Both look like buttons: the chosen one filled, the other outlined in the same orange —
                // never a bare white label that does not read as tappable.
                className={cn(
                  'min-h-[44px] rounded-xl border-2 border-brand px-2 text-sm font-semibold transition-colors',
                  shown === x.value ? 'bg-brand text-white shadow-sm' : 'bg-transparent text-brand',
                )}
              >
                {x.label}
              </button>
            ))}
          </div>
        )}

        {/* In the choice, what the chosen tab sells sits in its own frame between the tabs and the pay
            button, so it reads as that tab's content rather than a loose list under two buttons. */}
        <div className={cn('grid', withTabs && 'rounded-xl border border-border p-3')}>
        {(withTabs || shown === 'pro') && (
          <div
            role={withTabs ? 'tabpanel' : undefined}
            aria-hidden={shown !== 'pro'}
            className={cn('col-start-1 row-start-1 space-y-4', shown !== 'pro' && 'invisible')}
          >
            {why && <p className="text-sm font-semibold text-primary">{why}</p>}
            <p className="text-sm text-secondary">{t('billing.proBody')}</p>

            {/* Stacked rows, not a grid: three tariffs side by side crush the per-month
                saving note at 375px, and that note is what sells the longer period. */}
            <div className="space-y-2">
              {periods.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setPeriod(p.value)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors',
                    period === p.value ? 'border-brand bg-brand-soft' : 'border-border bg-surface',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-primary">{p.title}</span>
                      {p.badge && (
                        <span className="rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-bold text-white">
                          {p.badge}
                        </span>
                      )}
                    </span>
                    {p.note && <span className="mt-0.5 block text-xs text-muted">{p.note}</span>}
                  </span>
                  <span className="whitespace-nowrap text-lg font-extrabold text-primary">{p.price}</span>
                </button>
              ))}
            </div>

            {/* PRO+ «Готуємо» (iteration-assistant-5) beside PRO — what is coming, nothing to pay. */}
            <button type="button" onClick={() => setProPlusOpen(true)}
              className="flex w-full items-center gap-3 rounded-xl border border-dashed border-border bg-surface p-3 text-left">
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-sm font-semibold text-primary">
                  <span className="rounded bg-ink px-1 py-0.5 text-[10px] font-bold text-white">PRO+</span>
                  {t('proPlus.cardTitle')}
                </span>
                <span className="mt-0.5 block text-xs text-muted">{t('proPlus.cardText')}</span>
              </span>
              <span className="text-lg text-muted" aria-hidden="true">›</span>
            </button>

            {autoRenewAvailable && (
              <label className="flex items-start gap-2.5 rounded-xl bg-surface p-3 text-sm text-primary">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-border text-brand focus:ring-brand"
                  checked={autoRenew}
                  onChange={(e) => setAutoRenew(e.target.checked)}
                />
                <span>
                  {t('billing.autoRenewLabel')}
                  <span className="mt-0.5 block text-xs text-muted">
                    {autoRenewHint[period]}
                  </span>
                  {/* monobank: paying in its app saves no card — only a card, Apple Pay or Google Pay do. */}
                  {autoRenew && (
                    <span className="mt-1 block text-xs font-semibold text-primary">
                      {t('billing.autoRenewPayHow')}
                    </span>
                  )}
                </span>
              </label>
            )}
          </div>
        )}
        {(withTabs || shown === 'object') && (
          <div
            role={withTabs ? 'tabpanel' : undefined}
            aria-hidden={shown !== 'object'}
            className={cn('col-start-1 row-start-1 space-y-3', shown !== 'object' && 'invisible')}
          >
            <p className="text-sm text-secondary">{t('oneOffObject.lead')}</p>
            <ul className={cn(
              'space-y-1.5 text-sm text-primary',
              !withTabs && 'rounded-xl border border-border bg-surface p-3', // the tab frame is enough
            )}>
              {(['pointEstimates', 'pointPhotos', 'pointLogo', 'pointForever'] as const).map((k) => (
                <li key={k} className="flex gap-2">
                  <span aria-hidden="true" className="font-bold text-brand">✓</span>
                  <span>{t(`oneOffObject.${k}`)}</span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted">{t('oneOffObject.noAi')}</p>
            {(limits.data?.objectsBoughtLastMonth ?? 0) > 0 && (
              <p className="text-xs font-semibold text-brand">{t('oneOffObject.proIsCheaper')}</p>
            )}
          </div>
        )}
        </div>

        <Button fullWidth loading={busy} onClick={pay}>
          {shown === 'object'
            ? t('oneOffObject.pay', { price: objectPrice })
            : t('billing.payWithPrice', { price: periodPrice[period] })}
        </Button>
        {shown === 'pro' && (
          <p className="text-center text-xs text-muted">{renew ? payNote[period] : t('billing.payOneTimeNote')}</p>
        )}
        <p className="text-center text-xs text-muted">
          {t('billing.offerAcceptPre')}
          {/* A plain <a>, not <Link>: this modal also opens from the offline banner's sync sheet, which
              App.tsx mounts above the router. */}
          <a href={routes.offer} target="_blank" rel="noopener noreferrer" className="underline">
            {t('billing.offerAcceptLink')}
          </a>
        </p>
      </div>
    </Modal>
    {verifyOpen && (
      <EmailVerifyModal open onClose={() => setVerifyOpen(false)} />
    )}
    <ProPlusSheet open={open && proPlusOpen} onClose={() => setProPlusOpen(false)} />
    </>
  );
}
