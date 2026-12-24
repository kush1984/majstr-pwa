import { useGoBack } from '@/hooks/useGoBack.ts';
import { useEffect, useState } from 'react';
import { TEMP_FREE_GETS_ESTIMATE_IMPORT } from '@/features/plan/tempFreeUnlocks.ts';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/Badge.tsx';
import { Button } from '@/components/Button.tsx';
import { Modal } from '@/components/Modal.tsx';
import { ConfirmDialog } from '@/components/ConfirmDialog.tsx';
import { Spinner } from '@/components/Spinner.tsx';
import { IconTile } from '@/components/IconTile.tsx';
import { EmptyState } from '@/components/EmptyState.tsx';
import { ErrorState } from '@/components/ErrorState.tsx';
import { usePlanLimits, isAtLimit, objectCaps } from '@/features/plan/usePlanLimits.ts';
import { ReadOnlyObjectBanner } from '@/features/plan/ReadOnlyObjectBanner.tsx';
import { useSenderGate } from '@/features/sender/senderGate.ts';
import { estimatesApi } from '@/api/estimates.ts';
import { toast } from '@/hooks/useToast.ts';
import { toAppError } from '@/api/errors.ts';
import { formatMoney, initials } from '@/lib/format.ts';
import { ESTIMATE_STATUS_VARIANT, OBJECT_STAGE_VARIANT } from '@/lib/labels.ts';
import { ActionMenu, ActionMenuItem } from '@/components/ActionMenu.tsx';
import { economyPairHint, shouldShowSupersedeBanner } from './economyNote.ts';
import { config, routes } from '@/lib/config.ts';
import { useMe } from '@/features/auth/useMe.ts';
import { track } from '@/lib/posthog.ts';
import { CLIENT_DRIVEN_QUERY, anyAwaitingClientInterval } from '@/lib/clientDrivenQuery.ts';
import { ShoppingObjectRow } from '@/features/shopping/ShoppingObjectRow.tsx';
import type { EstimateSummary } from '@/api/types.ts';
import { useProject, useObjectStatusAction, isTerminalStage, useUpdateProject, useDeleteProject } from './useProjects.ts';
import { InlineTextCell } from '@/components/InlineTextCell.tsx';
import { ObjectStatusMenuItems, ObjectStatusConfirmDialog } from './ObjectStatusActions.tsx';
import { useEstimate, useCreateEstimate } from '@/features/estimate/useEstimate.ts';
import { estimateName } from '@/features/estimate/estimateName.ts';
import { SharePortalSheet } from './SharePortalSheet.tsx';
import { ConsolidateSheet } from '@/features/estimate/ConsolidateSheet.tsx';
import { TemplatePickerSheet, type TemplatePick } from '@/features/estimate/TemplatePickerSheet.tsx';
import { PhotosSection } from '@/features/photos/PhotosSection.tsx';
import { TemplateNotCachedError, useApplyTemplate } from '@/features/estimate/useEstimateTemplates.ts';
import { ClientEditModal } from '@/features/clients/ClientEditModal.tsx';
import { MessagesSection } from '@/features/messages/MessagesSection.tsx';
import { ChatLinkSheet } from '@/features/messages/ChatLinkSheet.tsx';
import { Fab } from '@/components/Fab.tsx';
import { ObjectEconomySection } from '@/features/economy/ObjectEconomySection.tsx';
import { MeasurementsSection } from '@/features/measurements/MeasurementsSection.tsx';
import { ActsSection } from '@/features/acts/ActsSection.tsx';
import { useNotes } from '@/features/notes/useNotes.ts';
import { TasksNotesSheet } from '@/features/tasks/TasksNotesSheet.tsx';
import { useTasks } from '@/features/tasks/useTasks.ts';
import { useOnlineGuard } from '@/hooks/useOnlineGuard.ts';

// Reopen (SIGNED → DRAFT) is back (owner, 2026-11-23) — same flip point as EstimateEditorPage.tsx's
// REOPEN_ENABLED.
const REOPEN_ENABLED: boolean = true;

export type Tab = 'estimate' | 'measurements' | 'photos' | 'economy' | 'acts';
const TABS: { key: Tab; labelKey: string }[] = [
  { key: 'estimate', labelKey: 'projects.tabEstimates' }, // «Кошториси»
  { key: 'measurements', labelKey: 'projects.tabMeasurements' },
  { key: 'photos', labelKey: 'projects.tabPhotos' },
  { key: 'economy', labelKey: 'projects.tabEconomy' }, // «Економіка» (was 'act')
  { key: 'acts', labelKey: 'projects.tabActs' }, // «Акти» — the real work-acts tab (Prompt 1)
];

/** The `?tab=` URL param → an active {@link Tab}, defaulting to «Кошторис» for anything
 *  unrecognized (absent, malformed, or a stale value from a since-removed tab key) — the same
 *  fallback direct entry always had. Pulled out of the component so the URL↔tab mapping has a
 *  test that doesn't need to mount the whole page (economy-nav-and-discount iteration). */
export function resolveTab(tabParam: string | null): Tab {
  // `?tab=act` was «Економіка об'єкту» before the real acts tab took that name over (acts
  // iteration). Old links and bookmarks are in the wild, and the unknown-value fallback would
  // silently drop them on «Кошториси» — map them to the renamed tab instead.
  if (tabParam === 'act') return 'economy';
  return TABS.some((def) => def.key === tabParam) ? (tabParam as Tab) : 'estimate';
}

export function ProjectDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const goBack = useGoBack(routes.projects);
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { guard } = useOnlineGuard(); // for the server-only actions (portal share)
  const project = useProject(id);
  // The training sample (V197) is deleted from its own banner, at any stage.
  const deleteProject = useDeleteProject();
  const [confirmDeleteSample, setConfirmDeleteSample] = useState(false);
  // The active tab lives in the URL (economy-nav-and-discount iteration), not plain state — so
  // opening an act/estimate and coming back (in-app «← назад» OR the browser's own back) restores
  // the tab the master was actually on, instead of always landing back on «Кошторис». `replace`
  // on every tab switch: browser back from a fresh tab pick should leave the page, not step
  // through a stack of tabs the master never asked to navigate between.
  const [searchParams, setSearchParams] = useSearchParams();
  const tab: Tab = resolveTab(searchParams.get('tab'));
  const setTab = (next: Tab) => {
    setSearchParams(next === 'estimate' ? {} : { tab: next }, { replace: true });
  };
  const [shareOpen, setShareOpen] = useState(false);
  const [chatLinkOpen, setChatLinkOpen] = useState(false);
  // Tasks and notes share one ⋮ entry and one sheet (2026-12-02); its label counts both.
  // Cheap, cached queries — the sheet reads the same ones.
  const [jotsOpen, setJotsOpen] = useState(false);
  const notes = useNotes(id);
  const noteCount = notes.data?.length ?? 0;
  const ensureSender = useSenderGate();
  const updateProject = useUpdateProject();
  // Open tasks only — a done one asks nothing more of the master.
  const tasks = useTasks(id);
  const openTaskCount = tasks.data?.filter((task) => !task.done).length ?? 0;
  // Only what is there: «· 0 · 1» read as a riddle (2026-12-02).
  const jotsCounts = [openTaskCount > 0 && `☑️ ${openTaskCount}`, noteCount > 0 && `📝 ${noteCount}`]
    .filter(Boolean).join(' · ');
  const jotsLabel = jotsCounts
    ? t('projects.tasksNotesWithCount', { counts: jotsCounts })
    : t('projects.tasksNotes');
  const [editClientOpen, setEditClientOpen] = useState(false);
  // The action a row asked for, waiting on its confirm dialog.
  const [confirm, setConfirm] = useState<{ kind: 'delete' | 'reopen'; est: EstimateSummary } | null>(null);
  // Object-level manual transitions (object-status-unification) — shared with the list row menu
  // (ProjectRowMenu) via useObjectStatusAction, so a master can do this without opening the object.
  const { objectAction, chooseAction: setObjectAction, confirm: confirmObjectAction, isPending: objectActionPending } = useObjectStatusAction(id);

  const estimates = useQuery({
    ...CLIENT_DRIVEN_QUERY,
    queryKey: ['project-estimates', id],
    queryFn: () => estimatesApi.listForProject(id),
    enabled: Boolean(id),
    // While any estimate waits for the client, the object screen asks again by itself — the same
    // rule as the open estimate (review P1-14); it stops once nothing here is SENT.
    refetchInterval: (query) => anyAwaitingClientInterval(query.state.data),
  });
  const limits = usePlanLimits();
  const { data: me } = useMe();
  // Import is PRO; on FREE the same button offers to type the paper in for him (a person, not a model).
  // FREE gets the file import too while the temporary unlock is on (tempFreeUnlocks.ts).
  const conciergeImport = (me?.plan ?? 'FREE') === 'FREE' && !TEMP_FREE_GETS_ESTIMATE_IMPORT;

  const invalidateAfterRowAction = () => {
    void qc.invalidateQueries({ queryKey: ['project-estimates', id] });
    void qc.invalidateQueries({ queryKey: ['projects'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
    setConfirm(null);
  };
  // Row-level delete / reopen reuse the SAME backend logic as the in-estimate
  // actions — just a second access point. id is passed at mutate time (per row).
  const rowDelete = useMutation({
    mutationFn: (estId: string) => estimatesApi.remove(estId),
    onSuccess: () => {
      invalidateAfterRowAction();
      toast.success(t('estimate.estimateDeleted'));
    },
    onError: (err) => toast.error(toAppError(err).message),
  });
  const rowReopen = useMutation({
    mutationFn: (estId: string) => estimatesApi.reopen(estId),
    onSuccess: () => {
      invalidateAfterRowAction();
      toast.success(t('estimate.reopened'));
    },
    onError: (err) => toast.error(toAppError(err).message),
  });
  const dismissSuperseded = useMutation({
    mutationFn: (estId: string) => estimatesApi.dismissSuperseded(estId),
    onSuccess: () => invalidateAfterRowAction(),
    onError: (err) => toast.error(toAppError(err).message),
  });

  // Offline-first (useCreateEstimate handles optimistic cache + queueing); we just navigate.
  const createEstimate = useCreateEstimate();
  const createEmptyEstimate = () =>
    createEstimate.mutate(
      { projectId: id, req: {} },
      {
        onSuccess: (e) => { void navigate(routes.estimate(e.id)); },
        onError: (err) => toast.error(toAppError(err).message),
      },
    );

  // New estimate here is a choice: empty, or start from a template (defaults +
  // own). Applying a template reuses the backend apply-to-project endpoint.
  const applyTemplate = useApplyTemplate();
  const [estimateChoiceOpen, setEstimateChoiceOpen] = useState(false);
  // Right after «Створити об'єкт» (object-first) the object opens with «Що далі?» up — once: the flag
  // rides the navigation state and is cleared on arrival, so a reload or a later visit does not
  // reopen it.
  const location = useLocation();
  const [justCreated, setJustCreated] = useState(false);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  useEffect(() => {
    const state = location.state as { justCreated?: boolean; openTemplates?: boolean } | null;
    if (state?.justCreated) {
      setJustCreated(true);
      setEstimateChoiceOpen(true);
    } else if (state?.openTemplates) {
      // Back from «Вибрати напрям» in the empty picker: the trade is saved, so its bundles are what
      // he went for — reopen the picker rather than make him press «Новий кошторис» again.
      setTemplatePickerOpen(true);
    } else {
      return;
    }
    void navigate(location.pathname + location.search, { replace: true, state: null });
  }, [location.state, location.pathname, location.search, navigate]);
  const closeChoice = () => {
    setEstimateChoiceOpen(false);
    setJustCreated(false);
  };
  const [consolidateOpen, setConsolidateOpen] = useState(false);

  if (project.isPending) {
    return (
      <div className="flex min-h-[60dvh] items-center justify-center text-brand">
        <Spinner size="lg" />
      </div>
    );
  }
  // Data first: a failed offline refetch must not hide an object we still have cached.
  if (!project.data) {
    // Transient failure (offline / backend down / 5xx) is NOT "не знайдено" —
    // offer a retry instead of suggesting the project doesn't exist.
    const status = project.error ? toAppError(project.error).status : 404;
    if (project.isError && status !== 404 && status !== 403) {
      return (
        <ErrorState
          error={project.error}
          what={t('offline.dataProject')}
          onRetry={() => void project.refetch()}
        />
      );
    }
    return (
      <EmptyState
        icon="⚠️"
        title={t('projects.notFoundTitle')}
        action={<Button onClick={() => navigate(routes.projects)}>{t('projects.toList')}</Button>}
      />
    );
  }

  const p = project.data;
  const list = estimates.data ?? [];
  // A SIGNED estimate lives only in «Економіка» now (economy-rework iteration) — this tab shows
  // the working set (DRAFT/SENT/REJECTED) only. `list` itself stays the full set: the estimate
  // limit and "share with client" still need every estimate.
  const activeList = list.filter((s) => s.status !== 'SIGNED');
  // FREE caps estimates per project (closes the unlimited-drafts hole). Block
  // "new estimate" preemptively once this project hits the cap. Backend still enforces it.
  // A one-off paid object (V214) takes PRO's caps.
  const caps = objectCaps(limits.data, p.paid);
  // The cap counts every estimate EVER made here, deleted ones too (iteration-read-only-objects),
  // so the live list alone would offer a slot the server refuses.
  const atEstimateLimit = isAtLimit(Math.max(list.length, p.estimatesCreated ?? 0), caps.maxEstimatesPerProject);
  // A view-only object: FREE past its first objects. Read, share, print, money — no change.
  const readOnly = p.readOnly === true;
  const addEstimate = () => {
    if (createEstimate.isPending || applyTemplate.isPending) return;
    if (readOnly) {
      toast.info(t('limits.readOnlyObject', { max: limits.data?.maxProjects ?? 2 }));
      return;
    }
    if (atEstimateLimit) {
      toast.info(t('limits.estimatesHint', { max: caps.maxEstimatesPerProject }));
      return;
    }
    setEstimateChoiceOpen(true);
  };
  const createEmpty = () => {
    closeChoice();
    createEmptyEstimate();
  };
  // Works offline: `useApplyTemplate` composes the estimate on the device from the cached
  // template and catalog (same name-matching rule as the server) and queues it. This is the
  // second entry point for that action — the wizard has the other one, and both must behave
  // the same, or the master just meets the wall from a different screen.
  const onPickTemplate = async (picks: TemplatePick[]) => {
    setTemplatePickerOpen(false);
    closeChoice();
    try {
      const e = await applyTemplate.mutateAsync({
        projectId: id,
        picks: picks.map((p) => ({ templateId: p.template.id, itemIds: p.itemIds ?? undefined })),
        req: {},
      });
      void qc.invalidateQueries({ queryKey: ['project-estimates', id] });
      void navigate(routes.estimate(e.id));
    } catch (err) {
      toast.error(err instanceof TemplateNotCachedError
        ? t('offline.templateNotCached')
        : toAppError(err).message);
    }
  };
  const saveHeader = (change: { name?: string; address?: string }) => {
    if (!project.data) return;
    const current = project.data;
    void updateProject.mutateAsync({
      id: current.id,
      req: {
        name: change.name ?? current.name,
        address: change.address ?? current.address ?? '',
        description: current.description ?? undefined,
        clientId: current.clientId ?? undefined,
      },
    }).then(() => toast.success(t('projects.saved'))).catch((err) => toast.error(toAppError(err).message));
  };

  // Sharing mints a portal link on the server — online-only, so say so plainly when offline.
  const openShare = guard(() => {
    if (list.length === 0) {
      toast.info(t('projects.createEstimateFirst'));
      return;
    }
    // The portal carries his name in its header (V190: registration no longer asks for it).
    void ensureSender().then((sender) => { if (sender !== 'cancelled') setShareOpen(true); });
  });

  return (
    <>
      <SharePortalSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        project={p}
        mode={tab === 'economy' ? 'economy' : 'portal'}
      />
      {p.clientId && (
        <ClientEditModal
          open={editClientOpen}
          onClose={() => setEditClientOpen(false)}
          clientId={p.clientId}
        />
      )}


      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.kind === 'reopen' ? t('estimate.reopen') : t('estimate.deleteEstimate')}
        message={confirm?.kind === 'reopen' ? t('estimate.reopenConfirm') : t('estimate.deleteConfirm')}
        confirmLabel={confirm?.kind === 'reopen' ? t('estimate.reopen') : t('common.delete')}
        loading={rowDelete.isPending || rowReopen.isPending}
        onConfirm={() => {
          if (!confirm) return;
          if (confirm.kind === 'reopen') rowReopen.mutate(confirm.est.id);
          else rowDelete.mutate(confirm.est.id);
        }}
        onClose={() => setConfirm(null)}
      />

      <ObjectStatusConfirmDialog
        objectAction={objectAction}
        loading={objectActionPending}
        onConfirm={confirmObjectAction}
        onClose={() => setObjectAction(null)}
      />

      <ConfirmDialog
        open={confirmDeleteSample}
        title={t('sample.deleteTitle')}
        message={t('sample.deleteConfirm')}
        confirmLabel={t('sample.delete')}
        loading={deleteProject.isPending}
        onConfirm={() => deleteProject.mutate(id, {
          onSuccess: () => {
            setConfirmDeleteSample(false);
            toast.success(t('sample.deleted'));
            void navigate(routes.projects, { replace: true });
          },
          onError: (err) => toast.error(toAppError(err).message),
        })}
        onClose={() => setConfirmDeleteSample(false)}
      />

      {/* «Що далі?» — how the estimate starts. A template is the usual answer, so it leads. Right
          after the object was made the title says so; from the tab it is just «Новий кошторис». */}
      <Modal
        open={estimateChoiceOpen}
        onClose={closeChoice}
        title={justCreated ? t('projects.nextTitleCreated') : t('common.newEstimate')}
      >
        <div className="space-y-2">
          {/* «Помічник» first (iteration-assistant-2a): tell the job, get the priced estimate on this object. */}
          <Button
            fullWidth
            className="py-3.5 text-base"
            onClick={() => {
              closeChoice();
              void navigate(`${routes.assistant}?project=${encodeURIComponent(project.data.id)}`);
            }}
          >
            🎤 {t('assistant.entry.inObject')}
          </Button>
          <Button
            fullWidth
            variant="secondary"
            onClick={() => {
              setEstimateChoiceOpen(false);
              setTemplatePickerOpen(true);
            }}
          >
            📋 {t('projects.nextFromTemplate')}
          </Button>
          <Button fullWidth variant="secondary" onClick={createEmpty} loading={createEstimate.isPending}>
            {t('projects.nextEmpty')}
          </Button>
          {/* Import a ready estimate onto this object (Excel/photo → LLM, PRO). On FREE it used to
              end on «Доступно у плані PRO»; there the paper goes to us and we type it in. */}
          {conciergeImport ? (
            <Button
              fullWidth
              variant="secondary"
              className="h-auto whitespace-normal py-3 leading-snug"
              onClick={() => {
                track('concierge_import_tapped');
                window.open(config.conciergeUrl, '_blank', 'noopener');
                closeChoice();
              }}
            >
              {t('projects.nextConcierge')}
            </Button>
          ) : (
            <Button
              fullWidth
              variant="secondary"
              onClick={() => {
                closeChoice();
                void navigate(routes.importEstimate(id));
              }}
            >
              {t('projects.nextFromFile')}
            </Button>
          )}
          <button type="button" onClick={closeChoice}
            className="w-full py-2 text-center text-sm font-semibold text-muted">
            {t('projects.nextLater')}
          </button>
        </div>
      </Modal>

      <TemplatePickerSheet
        open={templatePickerOpen}
        onClose={() => { setTemplatePickerOpen(false); setJustCreated(false); }}
        onPick={onPickTemplate}
        onSkip={() => { setTemplatePickerOpen(false); createEmpty(); }}
        applying={applyTemplate.isPending || createEstimate.isPending}
      />

      <ConsolidateSheet
        open={consolidateOpen}
        onClose={() => setConsolidateOpen(false)}
        projectId={id}
        estimates={activeList}
        onDone={(newId) => {
          setConsolidateOpen(false);
          void qc.invalidateQueries({ queryKey: ['project-estimates', id] });
          void qc.invalidateQueries({ queryKey: ['projects'] });
          void navigate(routes.estimate(newId));
        }}
      />

      <div className="mb-3 flex items-center gap-3">
        <button
          type="button"
          onClick={goBack}
          aria-label={t('common.back')}
          className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface-sunken text-lg text-primary"
        >
          ←
        </button>
        <span className="text-sm text-muted">{t('projects.detailLabel')}</span>
      </div>

      {/* Hero */}
      <div className="relative mb-4 rounded-card border border-border bg-surface-sunken p-4">
          {/* What the FAB menu used to carry (object-first): the «＋» is now the open tab's own action.
              Share and the chat link reach the server, so they go through `guard`, and are hidden on a
              closed object; Notes stay readable there. */}
          <div className="absolute right-2 top-2">
            <ActionMenu ariaLabel={t('projects.actionsMenu')}>
              {(close) => (
                <>
                  {!isTerminalStage(p.stage) && (
                    <>
                      <ActionMenuItem icon="📤" label={t('projects.shareWithClient')}
                        onClick={() => { close(); openShare(); }} />
                      <ActionMenuItem icon="💬" label={t('messageLink.title')}
                        onClick={() => { close(); guard(() => setChatLinkOpen(true))(); }} />
                    </>
                  )}
                  <ActionMenuItem
                    icon="📋"
                    label={jotsLabel}
                    onClick={() => { close(); setJotsOpen(true); }}
                  />
                  <div className="border-t border-border">
                    <ObjectStatusMenuItems stage={p.stage} onChoose={(a) => { close(); setObjectAction(a); }} />
                  </div>
                </>
              )}
            </ActionMenu>
          </div>
        <div className="mb-1.5 flex items-center gap-2 pr-10 text-[17px] font-bold text-primary">
          <IconTile tone="brand" size={32}>
            📁
          </IconTile>
          {/* An object is named and addressed after the CLIENT («Квартира Петренка», the street
              he lives on), so the header is personal data in a replay even though no field on it
              is called a name. Same treatment as the client block below. */}
          {/* What the header shows, the header edits (V192 made the address optional, so it must be
              addable later): the name may not be emptied, the address may. */}
          <InlineTextCell
            className="ph-mask min-w-0 flex-1"
            value={p.name}
            readOnly={readOnly}
            ariaLabel={t('projects.editName')}
            onCommit={(name) => saveHeader({ name })}
          />
        </div>
        <div className="ph-mask mb-3 flex items-center gap-1 text-xs text-muted">
          <span aria-hidden>📍</span>
          <InlineTextCell
            className="min-w-0 flex-1"
            value={p.address ?? ''}
            readOnly={readOnly}
            allowEmpty
            maxLength={512}
            placeholder={t('projects.addAddress')}
            ariaLabel={t('projects.editAddress')}
            onCommit={(address) => saveHeader({ address })}
          />
        </div>
        <Badge variant={OBJECT_STAGE_VARIANT[p.stage]}>{t('status.stage.' + p.stage)}</Badge>
        {p.clientFullName && (
          <div className="ph-mask mt-3 flex items-center gap-2 border-t border-border pt-3">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-soft text-[11px] font-bold text-brand">
              {initials(p.clientFullName)}
            </span>
            <span className="text-xs text-primary">
              <strong className="font-semibold">{p.clientFullName}</strong>
            </span>
            {p.clientId && !readOnly && (
              <button
                type="button"
                onClick={() => setEditClientOpen(true)}
                className="ml-auto text-xs font-semibold text-brand"
              >
                {t('common.edit')}
              </button>
            )}
          </div>
        )}
      </div>

      {p.sample === true && (
        <section data-testid="sample-banner" className="mb-4 rounded-card border border-brand/30 bg-brand-soft p-4">
          <h2 className="text-sm font-bold text-primary">{t('sample.bannerTitle')}</h2>
          <p className="mt-1 text-xs leading-snug text-muted">{t('sample.bannerText')}</p>
          <Button variant="secondary" fullWidth className="mt-3 min-h-[44px]"
            onClick={() => setConfirmDeleteSample(true)}>
            {t('sample.delete')}
          </Button>
        </section>
      )}

      {readOnly && <ReadOnlyObjectBanner projectId={id} />}

      <ShoppingObjectRow projectId={id} />

      {/* Tabs */}
      <div className="mb-4 flex gap-1.5 border-b border-border">
        {TABS.map((tabItem) => (
          <button
            key={tabItem.key}
            type="button"
            onClick={() => setTab(tabItem.key)}
            className={
              'flex-1 border-b-2 py-2.5 text-center text-[13px] font-semibold transition-colors ' +
              (tab === tabItem.key
                ? 'border-brand text-brand'
                : 'border-transparent text-muted')
            }
          >
            {t(tabItem.labelKey)}
          </button>
        ))}
      </div>

      {tab === 'measurements' ? (
        <MeasurementsSection objectId={id} readOnly={readOnly} />
      ) : tab === 'photos' ? (
        <PhotosSection projectId={id} paid={p.paid} readOnly={readOnly} />
      ) : tab === 'economy' ? (
        <ObjectEconomySection objectId={id} objectCreatedAt={p.createdAt} />
      ) : tab === 'acts' ? (
        <ActsSection objectId={id} objectCreatedAt={p.createdAt} readOnly={readOnly} />
      ) : (
        <>
          {/* The two share links used to be full-width cards here. On a phone they pushed the
              estimates below the fold for actions taken once a job, so they moved into the FAB. */}
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[13px] font-bold uppercase tracking-wide text-primary">
              {t('projects.estimatesCount', { count: activeList.length })}
            </h2>
            <div className="flex items-center gap-3">
              {/* Only what is still being worked on is combined (owner, 2026-11-20): a rollup of what
                  the client already SIGNED repeats «Економіка» — which already totals the contract —
                  and the rollup itself is excluded from the money, so it only confused. */}
              {activeList.length >= 2 && !readOnly && (
                <button
                  type="button"
                  onClick={() => setConsolidateOpen(true)}
                  disabled={atEstimateLimit || readOnly}
                  title={atEstimateLimit ? t('limits.atLimitTooltip') : undefined}
                  className="text-[13px] font-semibold text-brand disabled:opacity-60"
                >
                  {t('consolidate.addButton')}
                </button>
              )}
            </div>
          </div>

          {list.length > activeList.length && activeList.length > 0 && (
            // Only the moment it's actually true for this object — a master with no signed
            // estimates yet has nowhere for this hint to point to. With NOTHING left here the empty
            // state below says it instead.
            <p className="mb-3 text-xs text-muted">{t('projects.signedMovedToEconomyHint')}</p>
          )}

          {atEstimateLimit && !readOnly && (
            <ReadOnlyObjectBanner projectId={id} reason="estimates" />
          )}

          {estimates.isPending ? (
            <p className="py-6 text-center text-sm text-muted">{t('common.loading')}</p>
          ) : activeList.length === 0 && list.length > 0 ? (
            // Every estimate is signed and moved to «Економіка». «Ще немає кошторисів» on an object
            // with a signed one read as if it had been lost.
            <EmptyState
              icon="✅"
              title={t(list.length > 1 ? 'projects.allSignedTitleMany' : 'projects.allSignedTitle')}
              text={t('projects.allSignedText')}
              // The next estimate is the likely next step (more work, an extra), so it is the one
              // button; the signed ones are a quiet link away (owner, 2026-11-20).
              action={
                <div className="flex flex-col items-center gap-1">
                  {!readOnly && (
                    <Button
                      onClick={addEstimate}
                      disabled={atEstimateLimit}
                      loading={createEstimate.isPending || applyTemplate.isPending}
                    >
                      ＋ {t('common.newEstimate')}
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => setTab('economy')}
                    className="min-h-[44px] px-2 text-sm font-semibold text-brand"
                  >
                    {t('projects.allSignedToEconomy')}
                  </button>
                </div>
              }
            />
          ) : activeList.length === 0 ? (
            <EmptyState
              icon="🧾"
              title={t('projects.noEstimatesTitle')}
              text={t('projects.noEstimatesText')}
              action={readOnly ? undefined : (
                <Button
                  onClick={addEstimate}
                  disabled={atEstimateLimit}
                  loading={createEstimate.isPending || applyTemplate.isPending}
                >
                  {t('projects.createEstimate')}
                </Button>
              )}
            />
          ) : (
            <div className="space-y-2">
              {activeList.map((s) => (
                <EstimateRow
                  key={s.id}
                  summary={s}
                  // A handful of estimates per object, so a scan beats memoising a Set.
                  isCrewSource={list.some((other) => other.duplicatedFromId === s.id)}
                  // Both sides of a supersede pair belong to the same project's full list — the
                  // duplicate that superseded this row is SIGNED, so it only lives in `list`, not
                  // `activeList`.
                  supersededByName={(() => {
                    const by = list.find((other) => other.id === s.supersededByEstimateId);
                    return by ? estimateName(by.name, by.createdAt) : null;
                  })()}
                  onClick={() => navigate(`${routes.estimate(s.id)}?from=${tab}`)}
                  // A view-only object (iteration-read-only-objects): no reopen, no delete.
                  onReopen={readOnly ? undefined : () => setConfirm({ kind: 'reopen', est: s })}
                  onDelete={readOnly ? undefined : () => setConfirm({ kind: 'delete', est: s })}
                  onDismissSuperseded={() => dismissSuperseded.mutate(s.id)}
                />
              ))}
              {/* Its own width, set apart from the last row — full width it read as part of the list. */}
              {!readOnly && (
                <div className="flex justify-center pt-4">
                  <Button
                    onClick={addEstimate}
                    disabled={atEstimateLimit}
                    title={atEstimateLimit ? t('limits.atLimitTooltip') : undefined}
                    loading={createEstimate.isPending || applyTemplate.isPending}
                  >
                    ＋ {t('common.newEstimate')}
                  </Button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <MessagesSection
        projectId={id}
        onGetChatLink={
          isTerminalStage(p.stage) ? undefined : guard(() => setChatLinkOpen(true))
        }
      />

      <ChatLinkSheet
        open={chatLinkOpen}
        onClose={() => setChatLinkOpen(false)}
        projectId={id}
        allowRevoke
      />

      {/* Read-only in a terminal stage: our golden rule is «limit creating new, NEVER take away
          access to what already exists», so the master can still open and read tasks and notes on
          a closed object — the sheet hides adding and editing via `readOnly`. */}
      <TasksNotesSheet
        open={jotsOpen}
        onClose={() => setJotsOpen(false)}
        objectId={id}
        readOnly={readOnly || isTerminalStage(p.stage)}
      />

      {/* «＋» does the open tab's main action (object-first). This page owns the estimates tab's;
          every other tab's section renders its own. */}
      {tab === 'estimate' && !readOnly && <Fab ariaLabel={t('common.newEstimate')} onClick={addEstimate} />}
    </>
  );
}

/** Loads the full estimate to show the backend-computed total + item count.
 *  A separate ⋮ button opens quick actions (delete / reopen) — kept outside the
 *  row's main button to avoid invalid nested buttons. */
function EstimateRow({
  summary,
  isCrewSource,
  supersededByName,
  onClick,
  onReopen,
  onDelete,
  onDismissSuperseded,
}: {
  summary: EstimateSummary;
  /** True when a marked-up copy of this estimate exists — i.e. this is the crew's price list. */
  isCrewSource: boolean;
  /** Set when this estimate was auto-reopened because this duplicate got signed instead —
   *  its name, for the banner. Null in the ordinary case. */
  supersededByName: string | null;
  onClick: () => void;
  onReopen?: () => void;
  onDelete?: () => void;
  onDismissSuperseded: () => void;
}) {
  const { t } = useTranslation();
  const full = useEstimate(summary.id);
  const pairHint = economyPairHint(summary, isCrewSource);
  return (
    <div className="rounded-card border border-border bg-brand-soft">
      {/* A duplicate got signed while this one was still SIGNED. As of the acts iteration the
          parent is NO LONGER auto-reopened — it keeps its signature and just stops counting in the
          economy (shown on its Економіка panel instead). The only rows that still carry a
          supersede flag here are legacy DRAFTs reopened by the old behavior; the «Повернуто в
          чернетки» wording reads wrong on a plain draft, so it's suppressed for DRAFT. */}
      {shouldShowSupersedeBanner(summary.status, supersededByName) && (
        <div className="flex items-start gap-2 rounded-t-card border-b border-amber/30 bg-amber-soft px-3.5 py-2.5">
          <span className="text-sm leading-none" aria-hidden>⚠️</span>
          <p className="min-w-0 flex-1 text-[11px] leading-snug text-primary">
            {t('estimate.supersededBanner', { name: supersededByName })}
          </p>
          <button
            type="button"
            onClick={onDismissSuperseded}
            aria-label={t('common.close')}
            className="flex-shrink-0 text-sm text-muted"
          >
            ✕
          </button>
        </div>
      )}
      <div className="flex items-stretch">
        <button
          type="button"
          onClick={onClick}
          className="min-w-0 flex-1 px-3.5 py-3 text-left transition-transform active:scale-[0.99]"
        >
          {/* The name wraps instead of truncating — what tells «Зведений кошторис» from «Зведений
              кошторис +15%» is at the end, and on a phone that is precisely what the ellipsis ate.
              items-start keeps the total on the first line while the name grows downward. */}
          <div className="flex items-start justify-between gap-2">
            <span className="min-w-0 break-words text-sm font-medium leading-snug text-primary">
              {estimateName(summary.name, summary.createdAt)}
            </span>
            <span className="whitespace-nowrap text-sm font-bold text-primary">
              {full.data ? formatMoney(full.data.total) : '—'}
            </span>
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <Badge variant={ESTIMATE_STATUS_VARIANT[summary.status]}>
              {summary.status === 'DRAFT' && summary.textSentAt
                ? t('status.estimate.textSent')
                : summary.status === 'SIGNED' && summary.agreedOffline
                  ? t('status.estimate.agreedOffline')
                  : t('status.estimate.' + summary.status)}
            </Badge>
            <span className="ml-auto text-xs text-muted">
              {full.data ? t('projects.itemsCount', { count: full.data.items.length }) : '…'}
            </span>
          </div>
        </button>
        {(summary.status === 'SIGNED' ? REOPEN_ENABLED && onReopen : onDelete) && (
          <ActionMenu ariaLabel={t('estimate.actions')}>
            {(close) =>
              summary.status === 'SIGNED' ? (
                <ActionMenuItem
                  icon="🔓"
                  label={t('estimate.reopen')}
                  onClick={() => { close(); onReopen?.(); }}
                />
              ) : (
                <ActionMenuItem
                  icon="🗑"
                  danger
                  label={t('estimate.deleteEstimate')}
                  onClick={() => { close(); onDelete?.(); }}
                />
              )
            }
          </ActionMenu>
        )}
      </div>
      {/* economy-polish: the "Враховувати в економіці" checkbox used to live here, but every row
          on this tab is now DRAFT/SENT (SIGNED estimates moved to «Економіка» — economy-rework
          iteration), and toggling it before a client has even signed is a decision with nothing
          to act on yet. The control moved to the act's own ⋮ menu in ObjectEconomySection, where
          it actually matters. */}
      {pairHint && (
        <p className="border-t border-border px-3.5 py-2 text-[11px] leading-snug text-muted">
          ℹ️ {t(pairHint, { percent: Math.abs(summary.markupPercent ?? 0) })}
        </p>
      )}
    </div>
  );
}
