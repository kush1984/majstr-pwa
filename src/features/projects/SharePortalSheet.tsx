import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/Modal.tsx';
import { Button } from '@/components/Button.tsx';
import { Input } from '@/components/Input.tsx';
import { Spinner } from '@/components/Spinner.tsx';
import { toast } from '@/hooks/useToast.ts';
import { toAppError } from '@/api/errors.ts';
import { senderSheetStore } from '@/features/sender/senderGate.ts';
import { useEmailGate } from '@/features/email/useEmailGate.ts';
import { EmailVerifyModal } from '@/features/email/EmailVerifyModal.tsx';
import { trialOfferStore } from '@/features/email/trialOffer.ts';
import { telegramOfferStore } from '@/features/inbox/telegramOffer.ts';
import { copyWhenReady } from '@/lib/asyncClipboard.ts';
import { track } from '@/lib/posthog.ts';
import { estimateSent } from '@/features/analytics/productEvents.ts';
import { canShareNatively, shareNatively } from '@/lib/shareLink.ts';
import { markShared } from '@/features/projects/markShared.ts';
import { portalApi, economyPortalApi, estimateShareApi } from '@/api/portal.ts';
import { flushOutbox } from '@/lib/outbox/outbox.ts';
import { useClientPreview } from '@/features/estimate/useClientPreview.ts';
import type { ProjectResponse } from '@/api/types.ts';
import { estimateName } from '@/features/estimate/estimateName.ts';
import { useClient, useCreateClient, useUpdateClient } from '@/features/clients/useClients.ts';
import { useUpdateProject } from '@/features/projects/useProjects.ts';
import { usePortalSummaryPlacement } from '@/features/projects/usePortalSummaryPlacement.ts';
import {
  ClientPicker,
  clientDraftError,
  resolveClientId,
  type ClientDraft,
} from '@/features/clients/ClientPicker.tsx';

/**
 * "Поділитися з клієнтом" — two entry points that mint two genuinely different links, which is why
 * the scope difference is not just a display filter:
 *
 * - **From the object, Кошторис tab** — the master ticks which estimates go out for signing and
 *   they all publish onto the OBJECT's one portal link, as sections of one page. Copy/email
 *   always PUBLISH first (PUT the ticked set), so the URL matches what was just chosen.
 * - **From the object, Економіка tab** — no picker (review B-103): the page is every signed
 *   estimate that counts in the object's economy, so «За договором» there is the master's own
 *   figure. The sheet lists them read-only; the master decides only the payments card, and can
 *   close the link.
 * - **From one estimate's editor** (`singleEstimateId`) — mints that ESTIMATE's own `?t=` link
 *   instead (`estimateShareApi`). One link, one document: no picker, and the object's portal is
 *   neither read nor touched, so sharing one estimate can never add to — or quietly drop things
 *   from — what an already-sent object link shows.
 *
 * Gate handling is shared: sharing and copying need only the name (asked before the sheet opens);
 * «надіслати листом» alone needs a verified email — we send that letter from our domain — so it asks
 * the server first, and an unverified contractor (or a 403 EMAIL_NOT_VERIFIED) gets the verify modal
 * ON TOP of the sheet — «Пізніше» returns him to the link he came for; a missing client email (400 CLIENT_EMAIL_MISSING) reveals the inline
 * add-email field.
 */
export function SharePortalSheet({
  open,
  onClose,
  project,
  singleEstimateId,
  mode,
  onPreview,
  previewOpening = false,
}: {
  open: boolean;
  onClose: () => void;
  project: ProjectResponse;
  /** «Подивитися, як побачить клієнт» for ONE estimate (the page owns it); the object's SIGNATURE
   *  portal previews its ticked set by itself, the ECONOMY one has nothing to preview (no picker). */
  onPreview?: () => void;
  previewOpening?: boolean;
} & (
  /** Sharing ONE estimate on its own `?t=` link — no picker, no set, the object's portal untouched. */
  | { singleEstimateId: string; mode?: never }
  /**
   * Sharing the OBJECT's portal link, in one of its two genuinely separate contexts (different
   * links/tokens on the server):
   * - 'portal' (SIGNATURE, Кошторис tab) — any non-SIGNED estimate, for the client to sign; never
   *   has a payments toggle. A SIGNED estimate lives only in Економіка (economy-rework iteration),
   *   so the picker excludes it here even though the server would technically accept it.
   * - 'economy' (ECONOMY, Економіка tab) — every signed, counted estimate, decided by the server
   *   (no picker), plus an opt-in payments-visibility toggle.
   *
   * Either way, when the filtered list is empty the sheet collapses to just the neutral "nothing
   * yet" message — no picker/payments/publish chrome left dangling over an empty list.
   */
  | { singleEstimateId?: never; mode: 'portal' | 'economy' }
)) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const nativeShare = canShareNatively();
  const ensureEmailVerified = useEmailGate();
  // Over the sheet, never instead of it: closing it on «Пізніше» used to drop him out of sharing.
  const [emailGateOpen, setEmailGateOpen] = useState(false);
  // Object-level share only — a single-estimate share has no set to seed from, so it never asks.
  const portal = useQuery({
    queryKey: ['portal', project.id, mode],
    queryFn: () => (mode === 'economy' ? economyPortalApi.state(project.id) : portalApi.state(project.id)),
    enabled: open && !singleEstimateId,
  });

  // null = "not initialised yet" — seeded from the server state once loaded.
  const [selected, setSelected] = useState<Set<string> | null>(null);
  // Off by default — the master opts in explicitly (mirrors the backend default).
  const [paymentsOn, setPaymentsOn] = useState<boolean | null>(null);
  // «Зведення» at the top (default) or under the positions — saved the moment it is ticked, for every
  // link of the object (V202). Local state so the box answers the tap before the server does.
  const [summaryAtBottom, setSummaryAtBottom] = useState(project.portalSummaryAtBottom ?? false);
  const summaryPlacement = usePortalSummaryPlacement(project.id);
  useEffect(() => {
    if (open) setSummaryAtBottom(project.portalSummaryAtBottom ?? false);
  }, [open, project.portalSummaryAtBottom]);
  const onSummaryAtBottom = (next: boolean) => {
    setSummaryAtBottom(next);
    summaryPlacement.mutate(next, {
      onError: (err) => {
        setSummaryAtBottom(!next);
        toast.error(toAppError(err).message);
      },
    });
  };
  useEffect(() => {
    if (!open) {
      setSelected(null);
      setPaymentsOn(null);
      return;
    }
    if (portal.data && selected === null) {
      const initial = new Set(portal.data.estimates.filter((e) => e.visible).map((e) => e.id));
      // First-ever publish (nothing already shown, no editor-context preselect): default to the
      // obvious choice rather than an empty picker — the one pickable estimate if there's only
      // one, otherwise the most recently created one (the rest stay optional, one tap away).
      if (initial.size === 0 && mode !== 'economy') {
        const pickable = portal.data.estimates.filter((e) => e.status !== 'SIGNED');
        const defaultPick = pickable.length === 1
          ? pickable[0]
          : pickable.reduce<typeof pickable[number] | null>(
              (latest, e) => (!latest || e.createdAt > latest.createdAt ? e : latest),
              null,
            );
        if (defaultPick) initial.add(defaultPick.id);
      }
      setSelected(initial);
      setPaymentsOn(portal.data.paymentsVisible);
    }
  }, [open, portal.data, selected, mode]);

  // A client just attached in this sheet (project prop is from the parent and
  // won't update until it refetches) — fold it in so email becomes available.
  const [attachedClientId, setAttachedClientId] = useState<string | null>(null);
  const clientId = project.clientId ?? attachedClientId;
  const client = useClient(clientId ?? '', open && Boolean(clientId));
  const updateClient = useUpdateClient();
  const createClient = useCreateClient();
  const updateProject = useUpdateProject();
  const [busy, setBusy] = useState<'share' | 'copy' | 'email' | 'hide' | 'revoke' | null>(null);
  const [showAddEmail, setShowAddEmail] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [showClientPicker, setShowClientPicker] = useState(false);
  const [clientDraft, setClientDraft] = useState<ClientDraft>({
    mode: 'existing',
    selectedId: null,
    newClient: { fullName: '', phone: '', email: '' },
  });

  // `handleError` is declared further down (it needs the client-email state); a ref lets the mint
  // effect below use it without re-running whenever its identity changes.
  const handleErrorRef = useRef<(err: unknown) => void>(() => {});
  // The estimate's own link, minted on open. Kept out of react-query on purpose: this is a POST
  // that mints/reuses server state, not a cacheable read.
  const [singleUrl, setSingleUrl] = useState<string | null>(null);
  const [minting, setMinting] = useState(false);
  // A failed mint used to leave the spinner turning forever (review P1-9): now it offers a retry,
  // which bumps this and re-runs the effect.
  const [mintError, setMintError] = useState(false);
  const [mintAttempt, setMintAttempt] = useState(0);
  useEffect(() => {
    if (!open || !singleEstimateId) { setSingleUrl(null); setMintError(false); return; }
    let alive = true;
    setMinting(true);
    setMintError(false);
    // Minting does NOT flip DRAFT→SENT any more — only a share/copy/email does (review P1-9).
    estimateShareApi.create(singleEstimateId)
      .then((link) => { if (alive) setSingleUrl(link.url); })
      // Minting is what trips the plan / verify gates, so a failure here must land in the same
      // place a failed publish does rather than leaving an empty sheet open.
      .catch((err) => { if (alive) { setMintError(true); handleErrorRef.current(err); } })
      .finally(() => { if (alive) setMinting(false); });
    return () => { alive = false; };
  }, [open, singleEstimateId, mintAttempt]);

  // The object's link as last published from THIS sheet, and for which pick — so a share right
  // after a copy does not publish again, and a changed pick never shares a stale set.
  const [published, setPublished] = useState<{ key: string; url: string } | null>(null);
  // Shown when the clipboard refused or the system share was blocked, so the master can still copy
  // the link by hand (the single-estimate sheet always shows it).
  const [showUrl, setShowUrl] = useState(false);
  useEffect(() => {
    if (!open) { setPublished(null); setShowUrl(false); }
  }, [open]);

  const email = client.data?.email ?? null;
  const allEstimates = portal.data?.estimates ?? [];
  // An estimate already published from the OTHER context stays published either way (still
  // counted in `ticked`/`serverVisibleCount` below, computed from the unfiltered list) — this
  // picker just doesn't render or touch it here, it doesn't unpublish it.
  // Economy: the server already answered what the client sees (signed ∧ counted, review B-103).
  const list = mode === 'economy'
    ? allEstimates.filter((e) => e.visible)
    : allEstimates.filter((e) => e.status !== 'SIGNED');
  const ticked = selected ?? new Set<string>();
  const serverVisibleCount = allEstimates.filter((e) => e.visible).length;
  // The object portal's own «як побачить клієнт»: the set ticked NOW, published or not. The flush
  // first — an estimate still in the outbox does not exist on the server yet.
  const portalPreview = useClientPreview(
    () => portalApi.preview(project.id, [...ticked]).then((r) => r.url),
    async () => { await flushOutbox(); return true; },
  );
  const previewAction = singleEstimateId
    ? onPreview
    : mode === 'portal' ? () => void portalPreview.open() : undefined;
  const previewBusy = singleEstimateId ? previewOpening : portalPreview.opening;

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev ?? []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const invalidateAfterShare = () => {
    void qc.invalidateQueries({ queryKey: ['portal', project.id] });
    // Publishing (or minting an estimate link) flips a DRAFT to SENT — refresh everything that
    // shows an estimate status.
    void qc.invalidateQueries({ queryKey: ['projects'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
    void qc.invalidateQueries({ queryKey: ['project-estimates'] });
    void qc.invalidateQueries({ queryKey: ['estimate'] });
  };

  /** Translate a share error to UX; handles all the gates in one place. */
  const handleError = (err: unknown) => {
    const e = toAppError(err);
    if (e.code === 'EMAIL_NOT_VERIFIED') {
      setEmailGateOpen(true);
    } else if (e.code === 'SENDER_NAME_REQUIRED') {
      // Also a 403 — it must not fall through to «only on PRO» below. The opener asks first
      // (useSenderGate); this is the cache that said there was a name when there was none.
      onClose();
      void senderSheetStore.request();
    } else if (e.code === 'CLIENT_EMAIL_MISSING') {
      toast.error(t('estimate.clientEmailMissing'));
      setShowAddEmail(true);
    } else if (e.status === 429) {
      toast.error(t('estimate.tooManyEmails'));
    } else if (e.status === 403) {
      toast.error(t('estimate.portalProOnly'));
    } else {
      toast.error(e.message);
    }
  };

  handleErrorRef.current = handleError;

  // What "there is something to share" means differs per scope: a ticked set for the object's
  // link, a successfully minted URL for the estimate's own one.
  const nothingToShare = singleEstimateId
    ? !singleUrl
    : mode === 'economy' ? list.length === 0 : ticked.size === 0;

  const paymentsTicked = paymentsOn ?? false;
  // Nothing to publish from this context's angle — just say so. Any pick/publish/payments chrome
  // below would dangle over an empty list. A single-estimate share always has its one document.
  const filteredEmpty = !singleEstimateId && !portal.isPending && !portal.isError && list.length === 0;

  /** Publishes on the link that matches `mode` — the SIGNATURE endpoint takes the ticked set and
   *  has no payments concept at all; the ECONOMY one takes only the toggle's current value. */
  const publish = (ids: string[]) =>
    mode === 'economy'
      ? economyPortalApi.update(project.id, paymentsTicked)
      : portalApi.update(project.id, ids);

  const selectionKey = mode === 'economy' ? String(paymentsTicked) : [...ticked].sort().join(',');
  const serverKey = portal.data
    ? (mode === 'economy'
      ? String(portal.data.paymentsVisible)
      : portal.data.estimates.filter((e) => e.visible).map((e) => e.id).sort().join(','))
    : null;
  /** A link that already shows exactly what is picked — sharable without another publish. */
  const readyUrl: string | null = singleEstimateId
    ? singleUrl
    : published?.key === selectionKey
      ? published.url
      : serverKey === selectionKey ? portal.data?.url ?? null : null;

  /** Publishes the current pick and remembers the URL for it. */
  const publishNow = async (): Promise<string> => {
    const state = await publish([...ticked]);
    const url = state.url ?? '';
    setPublished({ key: selectionKey, url });
    invalidateAfterShare();
    return url;
  };

  const shareScope = singleEstimateId ? 'estimate' : 'object';

  /** The link LEFT the app: only now does a DRAFT become SENT, and only now is it counted. */
  const afterLinkLeft = async (channel: 'link' | 'share') => {
    track('estimate_shared', { scope: shareScope, channel });
    estimateSent();
    if (mode !== 'economy') {
      // The link is out either way; a failed mark must not read as a failed share.
      await markShared(qc, shareScope, singleEstimateId ?? project.id).catch(() => {});
    }
  };

  const shareText = t(mode === 'economy' ? 'portal.shareTextEconomy' : 'portal.shareTextEstimate');

  const onShare = async () => {
    setBusy('share');
    try {
      const url = readyUrl ?? await publishNow();
      const outcome = await shareNatively(url, shareText);
      if (outcome === 'shared') {
        await afterLinkLeft('share');
        onClose();
        trialOfferStore.afterSend();
        // An estimate went to its client — the moment the bot's «підписав» is worth something.
        if (mode !== 'economy') telegramOfferStore.afterSend();
      } else if (outcome === 'blocked') {
        // The publish spent the tap (iOS): the link is ready now, one more tap shares it.
        setShowUrl(true);
        toast.info(t('portal.shareTapAgain'));
      }
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(null);
    }
  };

  const onCopy = async () => {
    setBusy('copy');
    try {
      // Clipboard can legitimately fail (no permission, non-secure context,
      // Safari focus rules) while the portal itself published fine — never
      // show "скопійовано" unless it actually landed in the clipboard.
      const { copied, value } = await copyWhenReady(async () => readyUrl ?? publishNow());
      if (copied && value) {
        // Only on a link that actually reached the clipboard. The sheet MINTS the single-estimate
        // link when it opens, so counting the open would repeat the very lie the backend funnel's
        // estimate half still tells («опублікував АБО просто відкрив шторку»).
        await afterLinkLeft('link');
        toast.success(t('estimate.linkCopied'));
        onClose();
        trialOfferStore.afterSend();
        // An estimate went to its client — the moment the bot's «підписав» is worth something.
        if (mode !== 'economy') telegramOfferStore.afterSend();
      } else {
        setShowUrl(true);
        toast.error(t('estimate.linkCopyFailed'));
      }
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(null);
    }
  };

  const onEmail = async () => {
    setBusy('email');
    try {
      // The letter goes from OUR domain, so it alone needs a verified email (share-without-verification).
      if (!(await ensureEmailVerified())) {
        setEmailGateOpen(true);
        return;
      }
      if (singleEstimateId) {
        // The estimate's link is already minted — nothing to publish, just mail it.
        await estimateShareApi.sendEmail(singleEstimateId);
      } else {
        await publish([...ticked]);
        await (mode === 'economy' ? economyPortalApi.sendEmail(project.id) : portalApi.sendEmail(project.id));
      }
      invalidateAfterShare();
      track('estimate_shared', { scope: singleEstimateId ? 'estimate' : 'object', channel: 'email' });
      estimateSent();
      toast.success(t('estimate.emailSent'));
      onClose();
      if (mode !== 'economy') telegramOfferStore.afterSend();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(null);
    }
  };

  /** Unpublish everything — the portal page then tells the client the master removed the estimates. */
  const onHideAll = async () => {
    setBusy('hide');
    try {
      await publish([]);
      invalidateAfterShare();
      toast.success(t('portal.hiddenAll'));
      onClose();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(null);
    }
  };

  /** Economy: nothing to untick, so the page goes away by closing its link (review B-103). */
  const onRevoke = async () => {
    setBusy('revoke');
    try {
      await economyPortalApi.revoke(project.id);
      invalidateAfterShare();
      toast.success(t('portal.linkClosed'));
      onClose();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(null);
    }
  };

  /** Attach an existing/new client to the object so the portal can be emailed. */
  const onAttachClient = async () => {
    const err = clientDraftError(clientDraft);
    if (err) {
      toast.error(t(err));
      return;
    }
    try {
      const newClientId = await resolveClientId(clientDraft, createClient);
      if (!newClientId) return;
      await updateProject.mutateAsync({
        id: project.id,
        req: {
          name: project.name,
          address: project.address,
          description: project.description ?? undefined,
          clientId: newClientId,
        },
      });
      setAttachedClientId(newClientId);
      setShowClientPicker(false);
      void qc.invalidateQueries({ queryKey: ['projects'] });
      toast.success(t('estimate.clientAttached'));
    } catch (err2) {
      toast.error(toAppError(err2).message);
    }
  };

  const onSaveEmail = async () => {
    const c = client.data;
    if (!c || !clientId) return;
    if (!emailInput.includes('@')) {
      toast.error(t('estimate.enterValidEmail'));
      return;
    }
    try {
      await updateClient.mutateAsync({
        id: clientId,
        req: {
          fullName: c.fullName,
          phone: c.phone ?? undefined,
          address: c.address ?? undefined,
          email: emailInput.trim(),
        },
      });
      toast.success(t('estimate.clientEmailSaved'));
      setShowAddEmail(false);
      setEmailInput('');
    } catch (err) {
      toast.error(toAppError(err).message);
    }
  };

  return (
    <>
    <Modal open={open} onClose={onClose} title={t('portal.sheetTitle')}>
      <div className="space-y-3">
        {filteredEmpty ? (
          // Nothing this context can publish — the plain fact, no picker/payments/publish chrome
          // dangling under it (there is nothing here for those to act on).
          <p className="py-4 text-center text-sm text-muted">
            {t(mode === 'economy' ? 'portal.noSignedEstimates' : 'portal.noUnsignedEstimates')}
          </p>
        ) : (
          <>
            {!singleEstimateId && (
              <p className="text-sm text-muted">
                {t(mode === 'economy' ? 'portal.economyHint' : 'portal.pickHint')}
              </p>
            )}

            {singleEstimateId ? (
              // One link, one estimate — no picker, because there is nothing to choose. The URL
              // itself is shown: on a phone the master usually pastes it into a messenger, and
              // seeing it is what makes "this opens only that кошторис" believable.
              mintError && !minting ? (
                <Button variant="secondary" fullWidth onClick={() => setMintAttempt((n) => n + 1)}>
                  {t('portal.mintRetry')}
                </Button>
              ) : minting || !singleUrl ? (
                <div className="py-6 text-center text-brand"><Spinner /></div>
              ) : (
                <Input readOnly value={singleUrl} onFocus={(e) => e.currentTarget.select()} />
              )
            ) : portal.isPending ? (
              <div className="py-6 text-center"><Spinner /></div>
            ) : portal.isError ? (
              <p className="py-4 text-center text-sm text-muted">{t('portal.loadError')}</p>
            ) : mode === 'economy' ? (
              // Read-only: what the client sees is decided by the deal, not by a tick (B-103).
              <ul className="space-y-1.5">
                {list.map((e) => (
                  <li key={e.id}
                    className="flex min-h-[44px] items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2">
                    <span aria-hidden className="text-brand">✓</span>
                    <span className="min-w-0 flex-1 truncate text-sm text-primary">
                      {estimateName(e.name, e.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="space-y-1.5">
                {list.map((e) => (
                  <label key={e.id}
                    className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2">
                    <input
                      type="checkbox"
                      checked={ticked.has(e.id)}
                      onChange={() => toggle(e.id)}
                      className="h-5 w-5 rounded border-border text-brand focus:ring-brand-200"
                    />
                    <span className="min-w-0 flex-1 truncate text-sm text-primary">
                      {estimateName(e.name, e.createdAt)}
                    </span>
                  </label>
                ))}
              </div>
            )}

            {/* Payments visibility is a contract concern — only offered alongside signed acts
                (Економіка); the SIGNATURE picker (mode 'portal') has no payments card at all. */}
            {mode === 'economy' && !singleEstimateId && !portal.isPending && !portal.isError && (
              <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface px-3 py-2">
                <input
                  type="checkbox"
                  checked={paymentsTicked}
                  onChange={() => setPaymentsOn((prev) => !(prev ?? false))}
                  className="mt-0.5 h-5 w-5 rounded border-border text-brand focus:ring-brand-200"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-primary">{t('portal.showPayments')}</span>
                  <span className="block text-xs text-muted">{t('portal.showPaymentsHint')}</span>
                </span>
              </label>
            )}

            {!singleEstimateId && showUrl && readyUrl && (
              <Input readOnly value={readyUrl} onFocus={(e) => e.currentTarget.select()} />
            )}

            {/* On a phone the system share (Viber / Telegram / SMS) leads; copy stays as the
                fallback. A desktop keeps the old order (review P1-8). */}
            {nativeShare && (
              <Button fullWidth disabled={nothingToShare} loading={busy === 'share'} onClick={onShare}>
                {t('estimate.shareNative')}
              </Button>
            )}

            {email && (
              <Button fullWidth variant={nativeShare ? 'secondary' : 'primary'} disabled={nothingToShare}
                loading={busy === 'email'} onClick={onEmail}>
                {t('estimate.sendToEmail', { email })}
              </Button>
            )}

            <Button
              variant={email || nativeShare ? 'secondary' : 'primary'}
              fullWidth
              disabled={nothingToShare}
              loading={busy === 'copy'}
              onClick={onCopy}
            >
              {t('estimate.copyLink')}
            </Button>

            {/* Quiet, after the ways to send: a look before the link leaves, never instead of it. */}
            {previewAction && (
              <button type="button" onClick={previewAction}
                disabled={previewBusy || (!singleEstimateId && ticked.size === 0)} aria-busy={previewBusy}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold text-brand active:bg-surface-sunken disabled:opacity-60">
                <span aria-hidden>👁</span>
                {t('estimate.nextStep.preview')}
              </button>
            )}

            {/* Off by default: the summary stays at the top, as the page has always shown it. */}
            <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface px-3 py-2">
              <input
                type="checkbox"
                checked={summaryAtBottom}
                onChange={(e) => onSummaryAtBottom(e.target.checked)}
                className="mt-0.5 h-5 w-5 rounded border-border text-brand focus:ring-brand-200"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-primary">{t('portal.summaryAtBottom')}</span>
                <span className="block text-xs text-muted">{t('portal.summaryAtBottomHint')}</span>
              </span>
            </label>

            {mode === 'economy' && portal.data?.url && (
              <Button variant="secondary" fullWidth loading={busy === 'revoke'} onClick={onRevoke}>
                {t('portal.closeLink')}
              </Button>
            )}

            {mode === 'portal' && ticked.size === 0 && serverVisibleCount > 0 && (
              <Button variant="secondary" fullWidth loading={busy === 'hide'} onClick={onHideAll}>
                {t('portal.hideAll')}
              </Button>
            )}

            {!clientId && (
              <div className="rounded-xl bg-surface-sunken p-3">
                <p className="mb-2 text-xs text-muted">{t('estimate.noClientShareHint')}</p>
                {showClientPicker ? (
                  <div className="space-y-2">
                    <ClientPicker value={clientDraft} onChange={setClientDraft} allowNone={false} />
                    <div className="flex gap-2">
                      <Button
                        variant="secondary"
                        fullWidth
                        onClick={() => setShowClientPicker(false)}
                      >
                        {t('common.cancel')}
                      </Button>
                      <Button
                        fullWidth
                        loading={createClient.isPending || updateProject.isPending}
                        onClick={onAttachClient}
                      >
                        {t('estimate.addClientToShare')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button variant="secondary" fullWidth onClick={() => setShowClientPicker(true)}>
                    {t('estimate.addClientToShare')}
                  </Button>
                )}
              </div>
            )}

            {!email && clientId && (
              <div className="rounded-xl bg-surface-sunken p-3">
                <p className="mb-2 text-xs text-muted">
                  {t('estimate.addClientEmailHint')}
                </p>
                {showAddEmail ? (
                  <div className="space-y-2">
                    <Input
                      type="email"
                      inputMode="email"
                      placeholder={t('estimate.clientEmailPlaceholder')}
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                    />
                    <div className="flex gap-2">
                      <Button variant="secondary" fullWidth onClick={() => setShowAddEmail(false)}>
                        {t('common.cancel')}
                      </Button>
                      <Button fullWidth loading={updateClient.isPending} onClick={onSaveEmail}>
                        {t('common.save')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button
                    variant="secondary"
                    fullWidth
                    onClick={() => {
                      setEmailInput('');
                      setShowAddEmail(true);
                    }}
                  >
                    {t('estimate.addClientEmail')}
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
    {/* After the sheet, so it stacks above it. */}
    <EmailVerifyModal open={emailGateOpen} onClose={() => setEmailGateOpen(false)} />
    </>
  );
}
