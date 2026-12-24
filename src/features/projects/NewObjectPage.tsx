import { useGoBack } from '@/hooks/useGoBack.ts';
import { useRef, useState } from 'react';
import { clearSessionDrafts, useSessionDraft } from '@/lib/sessionDraft.ts';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/Input.tsx';
import { Button } from '@/components/Button.tsx';
import { FormField } from '@/components/FormField.tsx';
import { UpgradeBanner } from '@/components/UpgradeBanner.tsx';
import { useObjectPurchase } from '@/features/upgrade/useObjectPurchase.tsx';
import { toast } from '@/hooks/useToast.ts';
import { toAppError } from '@/api/errors.ts';
import { routes } from '@/lib/config.ts';
import { useCreateClient } from '@/features/clients/useClients.ts';
import {
  ClientPicker,
  clientDraftError,
  emptyClientDraft,
  resolveClientId,
  type ClientDraft,
} from '@/features/clients/ClientPicker.tsx';
import { useCreateProject } from '@/features/projects/useProjects.ts';
import { usePlanLimits, isAtLimit, isAtObjectLimit, PLAN_LIMITS_KEY } from '@/features/plan/usePlanLimits.ts';
import { useQueryClient } from '@tanstack/react-query';

/**
 * THE way to start (object-first): an object is the container — name, address, client — and the
 * estimate is made INSIDE it. On success the object screen opens with «Що далі?» already up
 * (`state.justCreated`), which is where the estimate's kind (template / empty / file) is chosen.
 * The old combined form («Новий кошторис» making object, client and estimate at once) is gone, and
 * `/new` redirects here.
 */
export function NewObjectPage() {
  const navigate = useNavigate();
  const goBack = useGoBack(routes.projects);
  const { t } = useTranslation();
  const createClient = useCreateClient();
  const createProject = useCreateProject();
  const limits = usePlanLimits();
  const qc = useQueryClient();
  // The cap counts objects EVER made (V107), not the list: a deleted one still counts, the sample never does.
  const atProjectLimit = isAtObjectLimit(limits.data);
  // At the cap «Створити» stays live and opens the purchase sheet on «Один обʼєкт» (V214).
  const { openPurchase, purchaseModal } = useObjectPurchase();

  // Kept in the tab's session until the object is created (review P1-2).
  const [clientDraft, setClientDraft] = useSessionDraft<ClientDraft>('newObject.client', emptyClientDraft);
  const [project, setProject] = useSessionDraft('newObject.project', { name: '', address: '' });
  const [busy, setBusy] = useState(false);
  // The client is optional, so it is ONE folded row until asked for; open from the start once a
  // client is already in the draft.
  const [clientOpen, setClientOpen] = useState(false);
  const createdClient = useRef<{ id: string | undefined } | undefined>(undefined);

  const submit = async () => {
    if (busy) return;
    if (atProjectLimit) {
      openPurchase();
      return;
    }
    const clientErr = clientDraftError(clientDraft);
    if (clientErr) {
      toast.error(t(clientErr));
      return;
    }
    // A name is enough to find the object again (V192); the address can come later, in its header.
    if (!project.name.trim()) {
      toast.error(t('estimate.enterObjectName'));
      return;
    }

    setBusy(true);
    try {
      // A client made by an attempt whose object then failed is reused, not made again (P0-4).
      createdClient.current ??= { id: await resolveClientId(clientDraft, createClient) };
      const proj = await createProject.mutateAsync({
        name: project.name.trim(),
        address: project.address.trim() || undefined,
        clientId: createdClient.current.id,
      });
      clearSessionDrafts('newObject.');
      void navigate(routes.project(proj.id), { replace: true, state: { justCreated: true } });
    } catch (err) {
      setBusy(false);
      // The cap the cache did not know about (a bought object already spent): offer the purchase,
      // never a message about PRO alone.
      if (toAppError(err).code === 'PROJECT_LIMIT_REACHED') {
        void qc.invalidateQueries({ queryKey: PLAN_LIMITS_KEY });
        openPurchase();
        return;
      }
      toast.error(toAppError(err).message);
    }
  };

  return (
    <div className="min-h-dvh bg-canvas">
      <div className="mx-auto max-w-xl px-4 pb-28 pt-4 sm:px-6">
        <div className="mb-5 flex items-center gap-3">
          <button
            type="button"
            onClick={goBack}
            aria-label={t('common.back')}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface-sunken text-lg text-primary"
          >
            ←
          </button>
          <h1 className="text-xl font-extrabold tracking-tight text-primary">
            {t('estimate.newObjectTitle')}
          </h1>
        </div>

        {/* «Помічник» (iteration-assistant-2a): one phrase fills the object and prices the estimate. The form
            below stays for a master who would rather type the fields himself. */}
        <button
          type="button"
          onClick={() => void navigate(routes.assistant)}
          className="mb-2 flex w-full items-center gap-3.5 rounded-card bg-brand p-4 text-left text-white shadow-cta"
        >
          <span className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-full bg-white text-2xl" aria-hidden="true">🎤</span>
          <span className="flex flex-col">
            <span className="text-lg font-extrabold leading-tight">{t('assistant.entry.title')}</span>
            <span className="mt-0.5 text-sm leading-snug">{t('assistant.entry.text')}</span>
          </span>
        </button>
        {/* PRO+ lives on the tariffs' card only (owner, 2026-12-24): this screen is for starting an object. */}
        <button
          type="button"
          onClick={() => void navigate(`${routes.assistant}?mode=text`)}
          className="mb-5 flex min-h-[64px] w-full flex-col items-start justify-center rounded-card border border-border bg-surface px-3.5 py-2.5 text-left"
        >
          <span className="text-sm font-bold text-primary">✍️ {t('assistant.entry.write')}</span>
          <span className="text-xs text-muted">{t('assistant.entry.writeHint')}</span>
        </button>
        <div className="mb-3 flex items-center gap-2 text-xs text-faint">
          <span className="h-px flex-1 bg-border" />
          {t('assistant.entry.orByHand')}
          <span className="h-px flex-1 bg-border" />
        </div>

        {/* Object */}
        <section className="mb-5">
          <h2 className="mb-2 text-[13px] font-bold uppercase tracking-wide text-primary">
            {t('estimate.object')}
          </h2>
          <div className="space-y-3 rounded-card border border-border bg-surface p-3.5">
            <FormField label={t('common.name')} htmlFor="pr-name" required hint={t('estimate.objectNameHint')}>
              <Input
                id="pr-name"
                value={project.name}
                onChange={(e) => setProject((s) => ({ ...s, name: e.target.value }))}
              />
            </FormField>
            <FormField label={t('common.address')} htmlFor="pr-addr" hint={t('estimate.addressOptionalHint')}>
              <Input
                id="pr-addr"
                placeholder={t('estimate.addressPlaceholder')}
                value={project.address}
                onChange={(e) => setProject((s) => ({ ...s, address: e.target.value }))}
              />
            </FormField>
          </div>
        </section>

        {/* Client — optional; can be added later, before sending an estimate. */}
        <section className="mb-6">
          {clientOpen || clientDraft.mode !== 'none' ? (
            <>
              <h2 className="mb-2 text-[13px] font-bold uppercase tracking-wide text-primary">
                {t('estimate.client')}
              </h2>
              <ClientPicker value={clientDraft} onChange={setClientDraft} />
            </>
          ) : (
            <button
              type="button"
              onClick={() => setClientOpen(true)}
              className="flex min-h-[48px] w-full items-center justify-between rounded-card border border-border bg-surface px-3.5 text-left text-sm font-semibold text-primary"
            >
              {t('estimate.clientOptional')}
              <span aria-hidden="true" className="text-muted">›</span>
            </button>
          )}
        </section>

        {!atProjectLimit && (limits.data?.objectCredits ?? 0) > 0
          && isAtLimit(limits.data?.projectsUsed ?? 0, limits.data?.maxProjects) && (
          <p className="mb-3 rounded-card border border-border bg-brand-soft px-3.5 py-2.5 text-xs text-primary">
            {t('oneOffObject.willBePaid')}
          </p>
        )}
        {atProjectLimit && (
          <UpgradeBanner text={t('limits.objectsHint', { max: limits.data?.maxProjects, used: limits.data?.projectsUsed })} trigger="OBJECT_LIMIT" />
        )}
        <Button
          fullWidth
          variant="secondary"
          loading={busy}
          onClick={submit}
          className="py-3.5 text-base"
        >
          {t('projects.createObject')}
        </Button>
        {purchaseModal}
      </div>
    </div>
  );
}
