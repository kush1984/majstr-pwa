import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMe } from '@/features/auth/useMe.ts';
import { useProjects, isTerminalStage } from '@/features/projects/useProjects.ts';
import { useDashboardMetrics } from './useDashboardMetrics.ts';
import { MetricCard } from '@/components/MetricCard.tsx';
import { ProjectCard } from '@/components/ProjectCard.tsx';
import { Skeleton } from '@/components/Skeleton.tsx';
import { EmptyState } from '@/components/EmptyState.tsx';
import { ErrorState } from '@/components/ErrorState.tsx';
import { Button } from '@/components/Button.tsx';
import { UpgradeBanner } from '@/components/UpgradeBanner.tsx';
import { useObjectPurchase } from '@/features/upgrade/useObjectPurchase.tsx';
import { ObjectCreditNote } from '@/features/upgrade/ObjectCreditNote.tsx';
import { formatMoney } from '@/lib/format.ts';
import { TRADE_EMOJI } from '@/lib/labels.ts';
import { routes } from '@/lib/config.ts';
import { usePlanLimits, isAtObjectLimit } from '@/features/plan/usePlanLimits.ts';
import { ShoppingHomeCard } from '@/features/shopping/ShoppingHomeCard.tsx';
import { CashHomeStrip } from '@/features/cash/CashHomeStrip.tsx';
import { HelpOfferCard } from './HelpOfferCard.tsx';
import { AppReviewPromptCard } from '@/features/appReview/AppReviewPromptCard.tsx';
import { RegionAskCard } from '@/features/region/RegionAskCard.tsx';
import { VerifiedTrialCard } from './VerifiedTrialCard.tsx';
import { AssistantResumeCard } from '@/features/assistant/AssistantResumeCard.tsx';
import { NudgeCard } from '@/features/nudges/NudgeCard.tsx';
import { WhatsNewSheet } from '@/features/whatsNew/WhatsNewSheet.tsx';
import { InstallAppCard, useInstallCardVisible } from '@/features/install/InstallApp.tsx';
import { CalcCarryHandler } from './CalcCarryHandler.tsx';
import { TransferCard } from './TransferCard.tsx';
import { useSampleProject } from '@/features/projects/useSampleProject.ts';
import { AssistantHomeCard } from '@/features/assistant/AssistantHomeCard.tsx';

export function DashboardPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { data: me } = useMe();

  const greeting = (): string => {
    const h = new Date().getHours();
    if (h < 12) return t('dashboard.greetingMorning');
    if (h < 18) return t('dashboard.greetingDay');
    return t('dashboard.greetingEvening');
  };
  const metrics = useDashboardMetrics();
  const projects = useProjects();
  const limits = usePlanLimits();
  const installCard = useInstallCardVisible();
  const sample = useSampleProject();
  // The global CTA creates a NEW object, so the FREE object cap gates it — same
  // as the Об'єкти list. Without this the button led to /new and a dead-end
  // (form fills, "Створити" disabled).
  const atProjectLimit = isAtObjectLimit(limits.data);

  const firstName = me?.fullName?.trim().split(/\s+/)[0] ?? '';
  const trades = me?.trades ?? [];
  // «Останні активні об'єкти» — completed/cancelled objects are clutter on the home screen; the full
  // list (Об'єкти) is where a master reveals them via its FAB.
  const recent = (projects.data ?? []).filter((p) => !isTerminalStage(p.stage)).slice(0, 4);
  const m = metrics.data;

  // ONE creation action (object-first): the object, and the estimate inside it.
  // At the cap the button stays live and opens the purchase sheet on «Один обʼєкт» (V214).
  const { openPurchase, purchaseModal } = useObjectPurchase();
  const newObject = () => {
    if (atProjectLimit) {
      openPurchase();
      return;
    }
    void navigate(routes.newObject);
  };

  const isEmpty = projects.isSuccess && projects.data.length === 0;
  // The training sample (V197) is read by no figure, so with only it the metrics would be three zeros.
  const noRealObject = projects.isSuccess && projects.data.every((p) => p.sample === true);

  // Full outage (both dashboard queries failed) → one page-level error with a
  // single retry instead of two stacked error blocks. A query that failed but still HAS cached
  // data (offline / backend blip) doesn't count as an outage — we show the cache instead.
  if (metrics.isError && !metrics.data && projects.isError && !projects.data) {
    return (
      <ErrorState
        error={projects.error}
        onRetry={() => {
          void metrics.refetch();
          void projects.refetch();
        }}
      />
    );
  }

  return (
      <>
        {/* Greeting + desktop CTA */}
        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-sm text-muted">{greeting()},</div>
            <h1 className="mt-0.5 flex items-center gap-2 text-2xl font-extrabold tracking-tight text-primary">
              {me ? (firstName || t('dashboard.noNameGreeting')) : '...'}
              {trades.length > 0 && (
                  <span className="flex flex-wrap items-center gap-2">
                  {trades.map((trade) => (
                      <span
                          key={trade}
                          className="rounded-full bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand"
                          title={t('trades.' + trade)}
                          aria-label={t('trades.' + trade)}
                      >
        {TRADE_EMOJI[trade]} {t('trades.' + trade)}
      </span>
    ))}
  </span>
            )}
          </h1>
        </div>
        <Button
          onClick={newObject}
          className="hidden lg:inline-flex"
        >
          {t('common.newObject')}
        </Button>
      </div>

      <AssistantResumeCard />
      <NudgeCard />
      {/* «Помічник» in five seconds (2026-12-24): right under the greeting, or under «Продовжити» / a reminder. */}
      <AssistantHomeCard />
      <VerifiedTrialCard />
      <WhatsNewSheet />
      <CalcCarryHandler />
      {projects.isSuccess && (
        <TransferCard realObjects={projects.data.filter((p) => p.sample !== true).length} />
      )}
      {projects.isSuccess && <HelpOfferCard />}
      {/* One question at a time, and never on the very first screen: the region once he has an
          object, the rating only after the region is answered (V218, V219). */}
      {projects.isSuccess && projects.data.some((p) => p.sample !== true) && <RegionAskCard />}
      {/* …and «Постав Majstr на телефон» before the rating: the install helps him every day, the rating
          can wait — still one card at a time (iteration-install-app). */}
      {me?.region && (installCard ? <InstallAppCard /> : <AppReviewPromptCard />)}

      {atProjectLimit && (
        <div className="mb-5">
          <UpgradeBanner text={t('limits.objectsHint', { max: limits.data?.maxProjects, used: limits.data?.projectsUsed })} trigger="OBJECT_LIMIT" />
        </div>
      )}
      <ObjectCreditNote limits={limits.data} />

      {/* Metrics: 2 on mobile, 3 on desktop. An error shows an honest compact
          strip — silently rendering "0 активних" during an outage would lie. None at all before the
          first object: three zeros are all a newcomer would read, above the one thing to do. */}
      {noRealObject ? null : metrics.isError && !metrics.data ? (
        <div className="mb-5 flex items-center justify-between gap-3 rounded-card border border-border bg-surface p-4">
          <p className="text-sm text-muted">⚠️ {t('dashboard.metricsError')}</p>
          <Button variant="secondary" onClick={() => void metrics.refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      ) : (
      <div className="mb-5 grid grid-cols-2 gap-2.5 lg:grid-cols-3 lg:gap-4">
        {metrics.isPending ? (
          <>
            <Skeleton className="h-[104px] rounded-card" />
            <Skeleton className="h-[104px] rounded-card" />
            <Skeleton className="hidden h-[104px] rounded-card lg:block" />
          </>
        ) : (
          <>
            <MetricCard
              label={t('dashboard.metricActive')}
              value={m?.activeProjects ?? 0}
              hint={t('dashboard.metricActiveHint')}
              icon="📁"
              tone="brand"
              onClick={() => navigate(`${routes.projects}?stage=IN_PROGRESS`)}
            />
            <MetricCard
              label={t('dashboard.metricPending')}
              value={m?.pendingObjects ?? 0}
              hint={t('dashboard.metricPendingHint')}
              icon="⏳"
              tone="amber"
              onClick={() => navigate(`${routes.projects}?stage=PENDING_SIGNATURE`)}
            />
            <MetricCard
              className="hidden lg:block"
              label={t('dashboard.metricCompleted')}
              value={m?.completedThisMonth.count ?? 0}
              hint={t('dashboard.metricCompletedHint', {
                amount: formatMoney(m?.completedThisMonth.totalAmount),
              })}
              icon="✓"
              tone="green"
              onClick={() => navigate(`${routes.projects}?stage=COMPLETED`)}
            />
          </>
        )}
      </div>
      )}

      {/* Mobile CTA — secondary since «Помічник» leads (2026-12-24): a price by voice makes the object too. */}
      <Button
        onClick={newObject}
        fullWidth
        variant="secondary"
        className="mb-6 py-3 text-base lg:hidden"
      >
        {t('common.newObject')}
      </Button>

      {/* One LINE, not a card: this screen is already long. The MONTH, not the week — a week here
          was too small a window to be worth a glance (master's call), and the tap carries that
          window into «Мої гроші» so the two surfaces cannot disagree about one figure. */}
      <CashHomeStrip />

      {/* What is left to buy, per object. Renders nothing when there is nothing to buy. */}
      <ShoppingHomeCard />

      {isEmpty ? (
        <EmptyState
          icon="📋"
          title={t('dashboard.createFirstTitle')}
          text={t('dashboard.createFirstText')}
          action={
            <div className="flex flex-col items-center gap-2">
              <Button onClick={newObject}>{t('dashboard.createFirstAction')}</Button>
              {/* A newcomer afraid of spending one of two free objects tries the app on this instead. */}
              <Button variant="secondary" loading={sample.creating} disabled={!sample.online}
                title={sample.offlineTitle} onClick={() => sample.open()}>
                {t('sample.open')}
              </Button>
              <p className="max-w-xs text-center text-xs text-muted">{t('sample.openHint')}</p>
            </div>
          }
        />
      ) : (
        <div className="lg:grid lg:grid-cols-[1.6fr_1fr] lg:items-start lg:gap-5">
          <section className="lg:rounded-card lg:border lg:border-border lg:bg-surface lg:p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[13px] font-bold uppercase tracking-wide text-primary lg:text-[15px] lg:normal-case lg:tracking-normal">
                {t('dashboard.recentProjects')}
              </h2>
              <button
                type="button"
                onClick={() => navigate(routes.projects)}
                className="text-[13px] font-semibold text-brand"
              >
                {t('common.all')} →
              </button>
            </div>

            {projects.isPending ? (
              <div className="space-y-2.5">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-[68px] rounded-card" />
                ))}
              </div>
            ) : projects.isError && !projects.data ? (
              // Only when we have NOTHING to show. With cached objects we render them (offline /
              // backend blip) instead of hiding the master's own data behind an error screen.
              <ErrorState error={projects.error} onRetry={() => void projects.refetch()} />
            ) : (
              <div className="space-y-2.5">
                {recent.map((p) => (
                  <ProjectCard key={p.id} project={p} />
                ))}
              </div>
            )}
          </section>

          {/* Desktop-only quick actions */}
          <aside className="hidden lg:block lg:rounded-card lg:border lg:border-border lg:bg-surface lg:p-5">
            <h2 className="mb-4 text-[15px] font-bold text-primary">{t('dashboard.quickActions')}</h2>
            <div className="flex flex-col gap-2.5">
              <QuickAction
                icon="📋"
                title={t('dashboard.quickNewObject')}
                sub={t('dashboard.quickNewObjectSub')}
                onClick={newObject}
              />
              <QuickAction
                icon="📖"
                title={t('dashboard.quickAddCatalog')}
                sub={t('dashboard.quickAddCatalogSub')}
                onClick={() => navigate(routes.catalog)}
              />
              <QuickAction
                icon="📁"
                title={t('dashboard.quickAllProjects')}
                sub={t('dashboard.quickAllProjectsSub')}
                onClick={() => navigate(routes.projects)}
              />
            </div>
          </aside>
        </div>
      )}
      {purchaseModal}
    </>
  );
}

function QuickAction({
  icon,
  title,
  sub,
  onClick,
  disabled = false,
}: {
  icon: string;
  title: string;
  sub: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex items-center gap-3 rounded-xl bg-surface-sunken p-3 text-left transition-colors hover:bg-border disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-surface-sunken"
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-border bg-surface text-base">
        {icon}
      </span>
      <span>
        <span className="block text-[13px] font-semibold text-primary">{title}</span>
        <span className="block text-[11px] text-muted">{sub}</span>
      </span>
    </button>
  );
}
