import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge } from './Badge.tsx';
import { IconTile } from './IconTile.tsx';
import { formatMoney } from '@/lib/format.ts';
import { OBJECT_STAGE_VARIANT } from '@/lib/labels.ts';
import { routes } from '@/lib/config.ts';
import type { ProjectResponse } from '@/api/types.ts';
import { ProjectRowMenu } from '@/features/projects/ProjectRowMenu.tsx';
import { ProgressStrip, progressPct } from './ProgressStrip.tsx';

/**
 * Project (site) list card. The badge shows the object's derived {@link ObjectStage}
 * (object-status-unification) — the ONE status vocabulary, everywhere. It used to switch between
 * the latest estimate's own status and the object's raw status depending on whether an estimate
 * existed yet — two different vocabularies in the same badge slot, which is what let the
 * dashboard's "Очікує" metric and this card's own filter chip disagree on the same object.
 */
export function ProjectCard({ project }: { project: ProjectResponse }) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const showProgress = project.stage === 'IN_PROGRESS' && (project.progress?.contracted ?? 0) > 0;
  const badge = {
    label: t('status.stage.' + project.stage),
    variant: OBJECT_STAGE_VARIANT[project.stage],
  };

  return (
    // The menu is a SIBLING of the card button, not a child: a button inside a button is invalid and
    // the inner one's taps get swallowed. Overlaid on the right with `pr-11` keeping the badge column
    // clear of it, so the whole card stays tappable.
    <div className="relative">
      <button
        type="button"
        onClick={() => navigate(routes.project(project.id))}
        className="block w-full rounded-card border border-border bg-surface p-3.5 pr-11 text-left transition-transform active:scale-[0.99]"
      >
        <div className="flex items-start gap-3">
          <IconTile tone="brand">📁</IconTile>
          {/* `ph-mask`: an object's name is a street, and the line under it is the address and the
              client's own name. Every other surface that shows them redacts them in session replay;
              the card they are shown on most — the dashboard and the object list — did not (P-25). */}
          <div className="ph-mask min-w-0 flex-1">
            {/* Wraps rather than truncates. A master names objects by street or by client, so what
                tells «Квартира на Зубрівській» from «Квартира на Зеленій» sits at the END — precisely
                what an ellipsis eats first on a 375 px screen. The address line wraps for the same
                reason: cut to «вул. С. Б…» it identifies nothing. */}
            <div className="break-words text-sm font-semibold leading-snug text-primary">
              {project.name}
            </div>
            {/* The training sample (V197): visibly not a real object, so it is never mistaken for one. */}
            {project.sample === true && (
              <span data-testid="sample-badge"
                className="mt-1 inline-block rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand">
                {t('sample.badge')}
              </span>
            )}
            {/* View-only on his plan (iteration-read-only-objects): said on the list, before he opens it. */}
            {project.readOnly === true && (
              <span data-testid="read-only-badge"
                className="mt-1 inline-block rounded-full bg-surface-sunken px-2 py-0.5 text-[11px] font-semibold text-muted">
                🔒 {t('limits.readOnlyBadge')}
              </span>
            )}
            {/* «Очікує оплату» (V238): the money still owed, on the card — no opening objects to find it. */}
            {project.stage === 'AWAITING_PAYMENT' && (project.clientOwes ?? 0) > 0 && (
              <span data-testid="client-owes" className="mt-1 block text-xs font-semibold text-amber-strong">
                {t('projects.clientOwes')}{' '}
                <span className="whitespace-nowrap">{formatMoney(project.clientOwes ?? 0)}</span>
              </span>
            )}
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
              {project.address && <span className="break-words">{project.address}</span>}
              {project.clientFullName && (
                <>
                  {project.address && <span className="h-[3px] w-[3px] flex-shrink-0 rounded-full bg-faint" />}
                  <span className="break-words">{project.clientFullName}</span>
                </>
              )}
            </div>
          </div>
          {/* Capped, so a long badge («Очікує оплату») wraps inside itself instead of squeezing the name
              and address into a sliver. */}
          <div className="flex max-w-[32%] flex-shrink-0 flex-col items-end gap-1">
            {project.unreadQuestions > 0 && (
              <span className="whitespace-nowrap rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-bold text-white">
                💬 {project.unreadQuestions}
              </span>
            )}
            {project.latestEstimateTotal != null && (
              // Outside the card's masked text block, so it carries its own (review P-67).
              <span className="ph-mask whitespace-nowrap text-sm font-bold text-primary">
                {formatMoney(project.latestEstimateTotal)}
              </span>
            )}
            <Badge variant={badge.variant} className="text-right leading-tight">{badge.label}</Badge>
          </div>
        </div>
        {/* «Роботи N % · Оплата N %» on an object «В роботі» (object-card-progress): the economy's works
            axis at a glance, no opening objects to read it. Full card width, so two bars fit at 375 px. */}
        {showProgress && project.progress && (
          <div data-testid="card-progress" className="mt-2.5 grid grid-cols-2 gap-3">
            <CardProgress label={t('projects.progressWork')} value={project.progress.done}
              total={project.progress.contracted} />
            <CardProgress label={t('projects.progressPaid')} value={project.progress.paid}
              total={project.progress.contracted} />
          </div>
        )}
      </button>
      {/* Centred on a one-row card; with the progress line under it, it stays beside the name row
          instead of sliding down onto the bars. */}
      <div className={`absolute right-1 ${showProgress ? 'top-3.5' : 'top-1/2 -translate-y-1/2'}`}>
        <ProjectRowMenu project={project} />
      </div>
    </div>
  );
}

/** One share on the card — the same {@link ProgressStrip} and percent rule as the economy's axis. */
function CardProgress({ label, value, total }: { label: string; value: number; total: number }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted">
        {label} <span className="font-mono font-semibold tabular-nums text-secondary">{progressPct(value, total)}%</span>
      </p>
      <ProgressStrip value={value} total={total} />
    </div>
  );
}
