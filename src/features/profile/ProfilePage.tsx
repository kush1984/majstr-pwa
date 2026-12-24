import { useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useMe, ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import { profileApi } from '@/api/profile.ts';
import { billingApi } from '@/api/billing.ts';
import { useLogout } from '@/features/auth/useLogout.ts';
import { useOnline, useSyncStatus } from '@/lib/useOnline.ts';
import { useOnlineGuard } from '@/hooks/useOnlineGuard.ts';
import { useEmailGate } from '@/features/email/useEmailGate.ts';
import { usePlanLimits } from '@/features/plan/usePlanLimits.ts';
import { useStartTrial } from '@/features/plan/useStartTrial.ts';
import {
  lastPrefetchAt, prefetchForOffline, type PrefetchProgress,
} from '@/lib/offlinePrefetch.ts';
import { upgradeApi } from '@/api/upgrade.ts';
import { UpgradeIntentModal, type PurchaseTab } from '@/features/upgrade/UpgradeIntentModal.tsx';
import { WhatsNewModal } from '@/features/whatsNew/WhatsNewSheet.tsx';
import { releasesWithItems } from '@/features/whatsNew/whatsNew.ts';

/** How many releases «Що нового» in the profile lists — recent enough to still matter. */
const HISTORY_RELEASES = 10;
import { EmailVerifyModal } from '@/features/email/EmailVerifyModal.tsx';
import { Modal } from '@/components/Modal.tsx';
import { Button } from '@/components/Button.tsx';
import { ProfileEditModal } from './ProfileEditModal.tsx';
import { AppReviewSheet } from '@/features/appReview/AppReviewSheet.tsx';
import { SettingsModal } from './SettingsModal.tsx';
import { useDeleteLogo, useUploadLogo } from './useProfile.ts';
import { usePush } from '@/hooks/usePush.ts';
import { isIOS, isStandalone } from '@/lib/push.ts';
import { toast } from '@/hooks/useToast.ts';
import { toAppError } from '@/api/errors.ts';
import { projectsApi } from '@/api/projects.ts';
import { Spinner } from '@/components/Spinner.tsx';
import { ConfirmDialog } from '@/components/ConfirmDialog.tsx';
import { initials } from '@/lib/format.ts';
import { TRADE_EMOJI } from '@/lib/labels.ts';
import { config, routes } from '@/lib/config.ts';
import { TelegramRow } from '@/features/inbox/TelegramRow.tsx';
import { TelegramLoginRow } from './TelegramLoginRow.tsx';
import { useInstallApp } from '@/features/install/InstallApp.tsx';
import type { Plan, UserResponse } from '@/api/types.ts';

/** Mirrors the backend cap (spring.servlet.multipart.max-file-size: 2MB) so we
 *  reject oversized files with a friendly message before the upload leaves. */
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const LOGO_TYPES = ['image/png', 'image/jpeg'];

/** Object limits per plan (UI display; the backend enforces them). FREE = 2. */
const PROJECT_LIMIT: Record<Plan, number | null> = {
  FREE: 2,
  PRO: null,
  TEAM: null,
};

export function ProfilePage() {
  // TODO(i18n): language switcher + hotkey — G2
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: me } = useMe();
  const logout = useLogout();
  const { pending: pendingSync } = useSyncStatus();
  const online = useOnline();
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const install = useInstallApp('profile');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [purchaseTab, setPurchaseTab] = useState<PurchaseTab>('pro');
  const [emailGateOpen, setEmailGateOpen] = useState(false);
  const [proVerifyOpen, setProVerifyOpen] = useState(false);
  const ensureEmailVerified = useEmailGate();
  const { data: limits } = usePlanLimits();

  // Used object count for the limit bar — the real list, not a guess.
  const projects = useQuery({
    queryKey: ['projects', 'list', 'all'],
    queryFn: () => projectsApi.list(),
  });

  const plan = me?.plan ?? 'FREE';
  const limit = PROJECT_LIMIT[plan];
  const used = projects.data?.length ?? 0;
  const isPro = plan !== 'FREE';

  // Trial offer is visible to any FREE master who hasn't used it. Activation still
  // requires a verified email (anti-abuse) — but the button stays visible and an
  // unverified click explains the verify step (with a "pay now instead" option).
  // A trial length of 0 is the server's off switch (2026-11-11): no button, as the other offers.
  const canStartTrial = plan === 'FREE' && !me?.trialStartedAt && !!limits?.trialDays;

  // Any PRO path (trial OR paid) requires a verified email. Unverified → the
  // verify reminder; verified → the real action.
  // Both confirm with the server rather than trusting a cached `false` — the same stale flag that
  // kept telling masters to verify an email they had already verified. See useEmailGate.
  const onTrialClick = async () => {
    if (await ensureEmailVerified()) void startTrial();
    else setProVerifyOpen(true);
  };

  // The purchase sheet asks for the email itself, and brings him back after the letter (pendingPurchase.ts).
  const onUpgradeClick = (tab: PurchaseTab = 'pro') => {
    void upgradeApi.click(tab === 'object' ? 'PROFILE_OBJECT' : 'PROFILE');
    setPurchaseTab(tab);
    setUpgradeOpen(true);
  };

  const qc = useQueryClient();
  const { start: startTrial } = useStartTrial();

  const toggleAutoRenew = async (enabled: boolean) => {
    try {
      const updated = await profileApi.setAutoRenew(enabled);
      qc.setQueryData(ME_QUERY_KEY, updated);
      toast.success(
        enabled
          ? t('billing.autoRenewOn')
          : t('billing.autoRenewOff', {
              date: updated.planExpiresAt
                ? new Date(updated.planExpiresAt).toLocaleDateString('uk-UA')
                : '',
            }),
      );
    } catch (err) {
      toast.error(toAppError(err).message);
    }
  };

  return (
    <>
      <h1 className="mb-4 text-2xl font-extrabold tracking-tight text-primary sm:text-[26px]">
        {t('profile.title')}
      </h1>

      {/* Hero. Session-replay masking: everything inside is redacted in the recording (lib/posthog.ts). */}
      <div className="ph-mask mb-4 rounded-card bg-gradient-to-br from-brand-soft to-brand-soft-2 p-5 text-center">
        <div className="mx-auto mb-3 flex h-[72px] w-[72px] items-center justify-center rounded-full bg-brand text-3xl font-bold text-white shadow-cta">
          {initials(me?.fullName) || '—'}
        </div>
        <div className="text-lg font-bold text-primary">{me ? (me.fullName ?? me.email) : '...'}</div>
        {me && me.trades.length > 0 && (
          <div className="mt-1.5 inline-block rounded-full bg-surface px-3 py-1 text-xs font-semibold text-secondary">
            {me.trades.map((trade) => `${TRADE_EMOJI[trade]} ${t('trades.' + trade)}`).join(' · ')}
          </div>
        )}
      </div>

      {/* Plan card */}
      <div className="mb-4 rounded-card bg-ink p-4 text-white">
        <div className="mb-2.5 flex items-center justify-between">
          <div>
            <div className="text-[13px] text-white/65">{t('profile.currentPlan')}</div>
            <div className="text-lg font-extrabold">{plan}</div>
            {isPro && me?.planExpiresAt && (
              <div className="text-[11px] text-white/65">
                {t('profile.planActiveUntil', {
                  date: new Date(me.planExpiresAt).toLocaleDateString('uk-UA'),
                })}
              </div>
            )}
          </div>
          <span className="rounded-full bg-brand px-2.5 py-1 text-[11px] font-bold uppercase">
            {plan === 'FREE' ? t('profile.planFree') : t('profile.planActive')}
          </span>
        </div>

        <div className="my-3 rounded-xl bg-white/[0.08] p-3">
          <div className="mb-1.5 flex justify-between text-xs">
            <span className="text-white/70">{t('profile.objects')}</span>
            <span className="font-semibold">
              {limit === null ? t('profile.unlimited') : t('profile.usedOfLimit', { used, limit })}
            </span>
          </div>
          {limit !== null && (
            <div className="h-1 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-brand transition-[width]"
                style={{ width: `${Math.min(100, Math.round((used / limit) * 100))}%` }}
              />
            </div>
          )}
        </div>

        {/* Nothing to switch on while monobank saves no cards — unless one is already saved. */}
        {isPro && (me?.cardMask || limits?.autoRenewAvailable) && (
          <div className="mb-3 rounded-xl bg-white/[0.08] p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-white/70">{t('billing.autoRenew')}</span>
              <span className="font-semibold">
                {me?.autoRenew ? t('billing.on') : t('billing.off')}
                {me?.cardMask ? ` · ${me.cardMask}` : ''}
              </span>
            </div>
            {me?.autoRenew ? (
              <button
                type="button"
                onClick={() => toggleAutoRenew(false)}
                className="mt-2 text-white/70 underline"
              >
                {t('billing.disableAutoRenew')}
              </button>
            ) : me?.cardMask ? (
              <button
                type="button"
                onClick={() => toggleAutoRenew(true)}
                className="mt-2 font-semibold text-brand"
              >
                {t('billing.enableAutoRenew')}
              </button>
            ) : (
              // No saved card (upgraded without opting in) — enabling needs to
              // tokenize a card, which monobank only does during a payment. Route
              // through checkout (auto-renew pre-checked); the copy is honest that
              // it charges for the next period and saves the card.
              <>
                <button
                  type="button"
                  onClick={() => { setPurchaseTab('pro'); setUpgradeOpen(true); }}
                  className="mt-2 font-semibold text-brand"
                >
                  {t('billing.enableAutoRenew')}
                </button>
                <p className="mt-1 text-white/50">{t('billing.enableAutoRenewNoCardHint')}</p>
              </>
            )}
          </div>
        )}

        {!isPro && (
          <button
            type="button"
            onClick={() => onUpgradeClick()}
            className="w-full rounded-xl bg-brand py-3 text-sm font-bold text-white"
          >
            {t('profile.upgradeToPro')}
          </button>
        )}

        {!isPro && limits?.objectPrice != null && (
          <button
            type="button"
            onClick={() => onUpgradeClick('object')}
            className="mt-2 w-full rounded-xl bg-brand py-3 text-sm font-bold text-white"
          >
            {t('profile.buyObject', { price: limits.objectPrice })}
          </button>
        )}

        {canStartTrial && (
          <button
            type="button"
            onClick={() => void onTrialClick()}
            className="mt-2 w-full rounded-xl border border-brand py-2.5 text-sm font-bold text-brand"
          >
            {t('billing.tryTrial', { count: limits?.trialDays ?? 0 })}
          </button>
        )}
      </div>

      {me && <ReferralCard code={me.referralCode} />}

      <UpgradeIntentModal open={upgradeOpen} onClose={() => setUpgradeOpen(false)} mode={purchaseTab}
        trigger={purchaseTab === 'object' ? 'PROFILE_OBJECT' : 'PROFILE'} />
      <EmailVerifyModal open={emailGateOpen} onClose={() => setEmailGateOpen(false)} />
      <ProfileEditModal open={editOpen} onClose={() => setEditOpen(false)} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <AppReviewSheet open={reviewOpen} source="PROFILE" onClose={() => setReviewOpen(false)} />

      {/* Unverified master tapped a PRO CTA (trial or upgrade): no PRO without a
          verified email, so route them to verification — no pay-now bypass. */}
      <Modal
        open={proVerifyOpen}
        onClose={() => setProVerifyOpen(false)}
        title={t('billing.proVerifyTitle')}
      >
        <p className="mb-5 text-sm text-muted">{t('billing.proVerifyMessage')}</p>
        <Button
          fullWidth
          onClick={() => {
            setProVerifyOpen(false);
            setEmailGateOpen(true);
          }}
        >
          {t('billing.verifyEmailCta')}
        </Button>
      </Modal>

      {/* Menu */}
      <div className="overflow-hidden rounded-card border border-border bg-surface">
        {/* First, until it is done on this device (iteration-install-app): one tap where the browser
            can install, the few steps for this device where it cannot. */}
        {install.visible && (
          <MenuRow icon="📲" title={t('install.rowTitle')} sub={t('install.rowSub')} onClick={install.start} />
        )}
        {install.sheet}
        <MenuRow
          icon="✏️"
          title={t('profile.editProfile')}
          sub={t('profile.editProfileSub')}
          onClick={() => setEditOpen(true)}
        />
        {/* Second door to «Мої гроші» — it is «his own», so this is where he goes looking for it
            when the home strip is hidden (a month in which nothing has moved yet). */}
        <MenuRow
          icon="💰"
          title={t('cash.title')}
          sub={t('cash.profileSub')}
          onClick={() => navigate(routes.cash, { state: { from: routes.profile } })}
        />
        <LogoRow me={me} />
        {/* «Перенести в Majstr» — existing estimates and price lists, many files at once. */}
        <MenuRow
          icon="📥"
          title={t('transfer.entryAction')}
          sub={t('transfer.entryText')}
          onClick={() => navigate(routes.transfer)}
        />
        {/* «Поділитися прайсом» (V205) — the picker is the catalog itself, opened ready to tick. */}
        <MenuRow
          icon="📤"
          title={t('profile.priceList')}
          sub={t('profile.priceListSub')}
          onClick={() => navigate(routes.priceList)}
        />
        <PushRow />
        <TelegramRow />
        <MenuRow icon="🔔" title={t('nudges.settings.title')} sub={t('nudges.settings.rowSub')}
          onClick={() => navigate(routes.nudgeSettings)} />
        <MenuRow icon="🧠" title={t('assistant.memory.title')} sub={t('assistant.memory.rowSub')}
          onClick={() => navigate(routes.assistantMemory)} />
        <TelegramLoginRow />
        <OfflinePrefetchRow isPro={(me?.plan ?? 'FREE') !== 'FREE'} />
        <MenuRow
          icon="⚙️"
          title={t('profile.settings')}
          sub={t('profile.settingsSub')}
          onClick={() => setSettingsOpen(true)}
        />
        {/* «Оцінити Majstr» (V218) — always here; the home screen only asks now and then. */}
        <MenuRow
          icon="⭐"
          title={t('appReview.profileRow')}
          sub={t('appReview.profileRowSub')}
          onClick={() => setReviewOpen(true)}
        />
        {/* Logging out with no signal is a trap: it clears the tokens and the local copy, but
            signing back in needs the server — so the master is locked out of their own app until
            the connection returns, with any queued work stranded behind the login screen. Offline
            the row is disabled and says why, instead of quietly bricking the app on a stray tap. */}
        <button
          type="button"
          disabled={!online}
          onClick={() => setLogoutConfirmOpen(true)}
          className="flex w-full items-center gap-3 p-3.5 text-left disabled:opacity-50"
        >
          <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] bg-danger-soft text-base text-danger">
            ↪
          </span>
          <span className="flex flex-col">
            <span className="text-sm font-medium text-danger">{t('profile.logout')}</span>
            {!online && (
              <span className="text-xs text-muted">{t('profile.logoutOfflineBlocked')}</span>
            )}
          </span>
        </button>
        <ConfirmDialog
          open={logoutConfirmOpen}
          title={t('profile.logout')}
          // Logout wipes the device's local copy — including any UNSYNCED offline changes. Warn
          // clearly (with the count) when there are pending writes, so a master doesn't lose work.
          message={pendingSync > 0
            ? t('profile.logoutUnsyncedConfirm', { n: pendingSync })
            : t('profile.logoutConfirm')}
          confirmLabel={t('profile.logout')}
          onConfirm={() => {
            setLogoutConfirmOpen(false);
            logout();
          }}
          onClose={() => setLogoutConfirmOpen(false)}
        />
      </div>

      {/* Help / support contacts (#17) — values come from config (env-overridable) */}
      <h2 className="mb-2 mt-5 text-[13px] font-bold uppercase tracking-wide text-muted">
        {t('profile.help')}
      </h2>
      <div className="overflow-hidden rounded-card border border-border bg-surface">
        <ContactRow
          icon="✈️"
          title={t('profile.telegram')}
          sub={t('profile.telegramSub')}
          href={config.telegramUrl}
          external
        />
        <ContactRow
          icon="▶️"
          title={t('profile.youtube')}
          sub={t('profile.youtubeSub')}
          href={config.youtubeUrl}
          external
        />
        <ContactRow
          icon="📸"
          title={t('profile.instagram')}
          sub={t('profile.instagramSub')}
          href={config.instagramUrl}
          external
        />
        <ContactRow
          icon="🎵"
          title={t('profile.tiktok')}
          sub={t('profile.tiktokSub')}
          href={config.tiktokUrl}
          external
        />
        <ContactRow
          icon="👍"
          title={t('profile.facebook')}
          sub={t('profile.facebookSub')}
          href={config.facebookUrl}
          external
        />
        <ContactRow
          icon="✉️"
          title={t('profile.supportEmail')}
          sub={config.supportEmail}
          href={`mailto:${config.supportEmail}`}
        />
        <ContactRow
          icon="📞"
          title={t('profile.supportPhone')}
          sub={config.supportPhone}
          href={`tel:${config.supportPhone.replace(/[^+\d]/g, '')}`}
        />
        {/* «Що нового» history (masters asked, 2026-12-15) — the version row is where they look. */}
        <button
          type="button"
          onClick={() => setHistoryOpen(true)}
          className="flex w-full items-center gap-3 p-3.5 text-left"
        >
          <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] bg-surface-sunken text-base text-secondary">
            ℹ️
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-primary">
              {t('profile.appVersion')}
            </span>
            <span className="block text-xs text-brand">{t('whatsNew.historyLink')}</span>
          </span>
          <span className="text-xs text-muted">{__APP_VERSION__}</span>
        </button>
        <WhatsNewModal
          open={historyOpen}
          title={['whatsNew.historyTitle']}
          sections={releasesWithItems().slice(0, HISTORY_RELEASES)
            .map((r) => ({ version: r.version, items: r.items ?? [], minor: r.minor === true }))}
          onClose={() => setHistoryOpen(false)}
        />
      </div>

      {limit !== null && used >= limit && (
        <p className="mt-3 text-center text-xs text-muted">
          {t('profile.limitReached')}
        </p>
      )}
    </>
  );
}

/**
 * "Запроси майстра" — the master's personal invite link + a three-number summary
 * (invited / paid / months earned). Sharing uses the native Share sheet on mobile
 * and falls back to clipboard on desktop.
 */
function ReferralCard({ code }: { code: string }) {
  const { t } = useTranslation();
  const link = `${window.location.origin}/?ref=m-${code}`;
  const stats = useQuery({
    queryKey: ['referrals', 'me'],
    queryFn: () => billingApi.referralStats(),
  });

  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ text: t('referral.shareText'), url: link });
      } else {
        await navigator.clipboard.writeText(link);
        toast.success(t('referral.copied'));
      }
    } catch {
      // User dismissed the native share sheet — not an error.
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success(t('referral.copied'));
    } catch {
      toast.error(t('referral.copyFailed'));
    }
  };

  return (
    <div className="mb-4 rounded-card border border-border bg-surface p-4">
      <h2 className="text-sm font-bold text-primary">{t('referral.title')}</h2>
      <p className="mt-1 text-xs text-secondary">{t('referral.explainer')}</p>

      <div className="mt-3 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-lg bg-surface-sunken px-3 py-2 text-xs text-secondary">
          {link}
        </code>
        <button
          type="button"
          onClick={copy}
          className="flex-shrink-0 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-primary"
        >
          {t('referral.copy')}
        </button>
      </div>

      <button
        type="button"
        onClick={share}
        className="mt-2 w-full rounded-xl bg-brand py-2.5 text-sm font-bold text-white"
      >
        {t('referral.share')}
      </button>

      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <ReferralStat label={t('referral.invited')} value={stats.data?.invited ?? 0} />
        <ReferralStat label={t('referral.paid')} value={stats.data?.paid ?? 0} />
        <ReferralStat label={t('referral.monthsEarned')} value={stats.data?.monthsEarned ?? 0} />
      </div>
    </div>
  );
}

function ReferralStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-surface-sunken p-2.5">
      <div className="text-lg font-extrabold text-primary">{value}</div>
      <div className="mt-0.5 text-[11px] leading-tight text-muted">{label}</div>
    </div>
  );
}

function MenuRow({
  icon,
  title,
  sub,
  onClick,
  locked = false,
}: {
  icon: string;
  title: string;
  sub?: string;
  onClick?: () => void;
  locked?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 border-b border-border p-3.5 text-left last:border-b-0"
    >
      <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] bg-surface-sunken text-base text-secondary">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-primary">{title}</span>
        {sub && <span className="block text-xs text-muted">{sub}</span>}
      </span>
      {locked ? (
        <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-semibold uppercase text-brand">
          PRO
        </span>
      ) : (
        <span className="text-base text-faint">›</span>
      )}
    </button>
  );
}

/**
 * "Prepare for offline" — download everything (objects, estimates + items, measurements, notes,
 * clients, catalog, templates) into the local cache before driving to a no-signal site. It runs
 * automatically in the background too; this is the deliberate button for a master who wants to be
 * sure, with progress and when it last ran.
 */
function OfflinePrefetchRow({ isPro }: { isPro: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { online } = useOnlineGuard();
  const [progress, setProgress] = useState<PrefetchProgress | null>(null);
  const [at, setAt] = useState(() => lastPrefetchAt());

  const run = async () => {
    if (!online) {
      toast.error(t('offline.needConnection'));
      return;
    }
    setProgress({ done: 0, total: 0 });
    try {
      const r = await prefetchForOffline(qc, { isPro, onProgress: setProgress });
      setAt(lastPrefetchAt());
      toast.success(t('offline.prefetchDone', { objects: r.objects, estimates: r.estimates }));
    } catch {
      toast.error(t('offline.prefetchFailed'));
    } finally {
      setProgress(null);
    }
  };

  const busy = progress !== null;
  const sub = busy
    ? t('offline.prefetchRunning', { done: progress.done, total: Math.max(progress.total, progress.done) })
    : at > 0
      ? t('offline.prefetchLast', { when: new Date(at).toLocaleString('uk-UA') })
      : t('offline.prefetchSub');

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void run()}
      className="flex w-full items-center gap-3 border-b border-border p-3.5 text-left last:border-b-0 disabled:opacity-60"
    >
      <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] bg-surface-sunken text-base text-secondary">
        ⬇️
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-primary">{t('offline.prefetchTitle')}</span>
        <span className="block text-xs text-muted">{sub}</span>
      </span>
      {busy ? <Spinner /> : <span className="text-base text-faint">›</span>}
    </button>
  );
}

/** Anchor variant of MenuRow for mailto:/tel: links — same look, real <a>. */
function ContactRow({
  icon,
  title,
  sub,
  href,
  external = false,
}: {
  icon: string;
  title: string;
  sub: string;
  href: string;
  /** Leaves the app (Telegram) — opens in a new tab so the PWA keeps its state. */
  external?: boolean;
}) {
  return (
    <a
      href={href}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      className="flex w-full items-center gap-3 border-b border-border p-3.5 text-left last:border-b-0"
    >
      <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] bg-surface-sunken text-base text-secondary">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-primary">{title}</span>
        <span className="block text-xs text-muted">{sub}</span>
      </span>
      <span className="text-base text-faint">›</span>
    </a>
  );
}

/**
 * Company logo: upload / replace / delete. Available on every plan — the logo
 * brands the client portal for all contractors; it additionally appears on the
 * PDF for PRO (the BRANDED_PDF feature), surfaced as a hint for FREE users.
 * The file is validated client-side (PNG/JPEG, ≤2 MB to match the backend cap)
 * before upload, with a spinner while in flight and friendly toasts on
 * success / failure. `logoUrl` from `/me` is a relative `/api/files/...` path,
 * so we prefix the API base for the <img> preview.
 */
function LogoRow({ me }: { me: UserResponse | undefined }) {
  const { t } = useTranslation();
  const fileRef = useRef<HTMLInputElement>(null);
  const upload = useUploadLogo();
  const remove = useDeleteLogo();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const logoSrc = me?.logoUrl ? `${config.apiBaseUrl}${me.logoUrl}` : null;
  const isFree = (me?.plan ?? 'FREE') === 'FREE';
  const busy = upload.isPending || remove.isPending;

  const pick = () => fileRef.current?.click();

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // let the user re-pick the same file after an error
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type)) {
      toast.error(t('profile.logoInvalidType'));
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      toast.error(t('profile.logoTooLarge'));
      return;
    }
    try {
      await upload.mutateAsync(file);
      toast.success(t('profile.logoUploaded'));
    } catch (err) {
      toast.error(toAppError(err).message);
    }
  };

  const onDelete = async () => {
    try {
      await remove.mutateAsync();
      toast.success(t('profile.logoDeleted'));
    } catch (err) {
      toast.error(toAppError(err).message);
    } finally {
      setConfirmOpen(false);
    }
  };

  const sub =
    (logoSrc ? t('profile.logoInPortal') : t('profile.logoHint')) +
    (isFree ? ` · ${t('profile.logoFreePdfNote')}` : '');

  return (
    <div className="flex w-full items-center gap-3 border-b border-border p-3.5 last:border-b-0">
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg"
        className="hidden"
        onChange={onFile}
      />
      {logoSrc ? (
        <img
          src={logoSrc}
          alt={t('profile.companyLogo')}
          className="h-9 w-9 flex-shrink-0 rounded-[10px] border border-border bg-white object-contain"
        />
      ) : (
        <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] bg-surface-sunken text-base text-secondary">
          🖼️
        </span>
      )}

      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-primary">{t('profile.companyLogo')}</span>
        <span className="block text-xs text-muted">{sub}</span>
      </span>

      {busy ? (
        <Spinner size="sm" className="text-brand" />
      ) : logoSrc ? (
        <span className="flex flex-shrink-0 items-center gap-3">
          <button type="button" onClick={pick} className="text-xs font-semibold text-brand">
            {t('profile.logoReplace')}
          </button>
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className="text-xs font-semibold text-danger"
          >
            {t('common.delete')}
          </button>
        </span>
      ) : (
        <button
          type="button"
          onClick={pick}
          className="flex-shrink-0 text-xs font-semibold text-brand"
        >
          {t('profile.logoUpload')}
        </button>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={t('profile.logoDeleteTitle')}
        message={t('profile.logoDeleteMessage')}
        loading={remove.isPending}
        onConfirm={onDelete}
        onClose={() => setConfirmOpen(false)}
      />
    </div>
  );
}

/**
 * Push notifications row with an on/off toggle. Permission is requested only
 * when the user flips the switch (never on load). On iPhone/iPad web push only
 * works once the PWA is installed to the home screen, so we surface that as a
 * hint instead of a dead toggle.
 */
function PushRow() {
  const { t } = useTranslation();
  const { permission, isSubscribed, isReady, isBusy, enable, disable } = usePush();
  if (!isReady) return null;

  // iOS Safari only exposes PushManager inside an installed PWA. If we're an
  // un-installed iOS tab, explain how to enable it rather than show "unsupported".
  const iosNeedsInstall = permission === 'unsupported' && isIOS() && !isStandalone();

  const toggle = async () => {
    if (isBusy) return;
    if (isSubscribed) {
      await disable();
      toast.info(t('profile.notificationsOff'));
      return;
    }
    const r = await enable();
    if (r.ok) toast.success(t('profile.notificationsOn'));
    else if (r.error) toast.error(r.error);
  };

  const sub = iosNeedsInstall
    ? t('profile.pushAddToHome')
    : permission === 'unsupported'
      ? t('profile.pushUnsupported')
      : permission === 'denied'
        ? t('profile.pushDenied')
        : isSubscribed
          ? t('profile.pushEnabledOnDevice')
          : t('profile.pushDescription');

  const canToggle =
    permission !== 'unsupported' && permission !== 'denied' && !iosNeedsInstall;

  return (
    <div className="flex w-full items-center gap-3 border-b border-border p-3.5 last:border-b-0">
      <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] bg-surface-sunken text-base text-secondary">
        🔔
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-primary">{t('profile.notifications')}</span>
        <span className="block text-xs text-muted">{sub}</span>
      </span>
      {canToggle ? (
        <button
          type="button"
          role="switch"
          aria-checked={isSubscribed}
          aria-label={t('profile.notificationsToggle')}
          disabled={isBusy}
          onClick={toggle}
          // The invisible frame around the 24 px track makes it a 44 px target for a thumb.
          className={`relative h-6 w-11 flex-shrink-0 rounded-full transition-colors before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] disabled:opacity-50 ${
            isSubscribed ? 'bg-brand' : 'bg-border'
          }`}
        >
          {/* left-0: a button centres its content, so without it the knob started mid-track and slid out of sight. */}
          <span
            className={`absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
              isSubscribed ? 'translate-x-[22px]' : 'translate-x-0.5'
            }`}
          />
        </button>
      ) : (
        <span className="text-base text-faint">🔕</span>
      )}
    </div>
  );
}
