import {
  useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent,
} from 'react';
import { takeHighlight } from './pendingHighlight.ts';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/Badge.tsx';
import { Button } from '@/components/Button.tsx';
import { Input } from '@/components/Input.tsx';
import { Modal } from '@/components/Modal.tsx';
import { InfoPopover } from '@/components/InfoPopover.tsx';
import { Fab } from '@/components/Fab.tsx';
import { ActionMenu, ActionMenuItem } from '@/components/ActionMenu.tsx';
import { ConfirmDialog } from '@/components/ConfirmDialog.tsx';
import { reopenBlockFixableInActs, reopenBlockMessage } from './reopenBlock.ts';
import { Spinner } from '@/components/Spinner.tsx';
import { EmptyState } from '@/components/EmptyState.tsx';
import { ErrorState } from '@/components/ErrorState.tsx';
import { estimatesApi } from '@/api/estimates.ts';
import { estimateShareApi } from '@/api/portal.ts';
import { reservePdfTab, type PdfTab } from '@/lib/openPdfTab.ts';
import { toast } from '@/hooks/useToast.ts';
import { flushOutbox, listOutbox } from '@/lib/outbox/outbox.ts';
import { bodyScrollLocked, scrollRowIntoView } from '@/lib/scrollRowIntoView.ts';
import { toAppError } from '@/api/errors.ts';
import { formatMoney, formatNumber, initials } from '@/lib/format.ts';
import { markedUpPrice, parseMoney, roundMoney, sumMoney } from '@/lib/decimal.ts';
import { ESTIMATE_STATUS_VARIANT } from '@/lib/labels.ts';
import { routes } from '@/lib/config.ts';
import type { EstimateItemResponse, EstimateResponse, ProjectResponse } from '@/api/types.ts';
import { TradeSelect, type TradeChoice } from './TradeSelect.tsx';
import { useProject } from '@/features/projects/useProjects.ts';
import { ReadOnlyObjectBanner } from '@/features/plan/ReadOnlyObjectBanner.tsx';
import { ItemForm } from './ItemForm.tsx';
import { EstimateItemsBoard } from './EstimateItemsBoard.tsx';
import { EstimateNextStep, FillQuantitiesHint } from './EstimateNextStep.tsx';
import { EstimateReceipts } from './EstimateReceipts.tsx';
import { AddItemSheet } from './AddItemSheet.tsx';
import { moveToRoom, toRooms } from './estimateRooms.ts';
import { isTilingLine, tileLayoutRoute } from '@/features/materials/tileLayoutModel.ts';
import { SharePortalSheet } from '@/features/projects/SharePortalSheet.tsx';
import { ReceiptImportSheet } from './ReceiptImportSheet.tsx';
import { DictationSheet } from './DictationSheet.tsx';
import { hasOnScreenKeyboard } from '@/lib/deviceInput.ts';
import { speechAvailability } from '@/lib/speech.ts';
import { useOnlineGuard } from '@/hooks/useOnlineGuard.ts';
import { useMe } from '@/features/auth/useMe.ts';
import { isSenderNameRequired, senderSheetStore, useSenderGate } from '@/features/sender/senderGate.ts';
import { estimateName } from './estimateName.ts';
import { crewMarginOf } from './crewMargin.ts';
import { track } from '@/lib/posthog.ts';
import { CATALOG_SYNC_CARD, INLINE_ITEM_EDITING } from '@/lib/featureFlags.ts';
import { CatalogSyncCard } from './CatalogSyncCard.tsx';
import { toastUndoable } from '@/lib/inlineEdit.ts';
import type { InlineCommit } from './InlineItemBody.tsx';
import { itemRequest } from './inlineItem.ts';
import {
  useEstimate,
  useAddItem,
  useRemoveItem,
  useDeleteItems,
  useMarkUpItems,
  useDuplicateEstimate,
  useUpdateItem,
  useUpdateEstimate,
  useReopenEstimate,
  useDeleteEstimate,
  useInvalidateEstimate,
  useReorderItems,
} from './useEstimate.ts';
import { useSaveAsTemplate } from './useEstimateTemplates.ts';
import { usePhotos } from '@/features/photos/usePhotos.ts';
import { useMaterialsAvailability } from '@/features/materials/useMaterialsAvailability.ts';
import { ReceiptPdfSheet } from './ReceiptPdfSheet.tsx';
import { ZeroQuantitySheet, zeroQuantityLines } from './ZeroQuantitySheet.tsx';
import { useClientPreview } from './useClientPreview.ts';

// Reopen (SIGNED → DRAFT) was hidden in the payments-economy-portal iteration and is back (owner,
// 2026-11-23, after masters asked to fix or delete a signed estimate): the client signs again, the
// earlier signature stays in history, payments stay on the object, and any act not REJECTED blocks
// it server-side. See the sibling flip in ProjectDetailPage.tsx's row-level menu.
const REOPEN_ENABLED: boolean = true;

/** Where «← назад» (and a post-delete redirect) should land — the object page, on the SAME tab
 *  the master opened this estimate from (`fromTab`, off this page's own `?from=` param), or the
 *  default Кошторис tab when absent. Pulled out of the component for a test that doesn't need to
 *  mount the whole page (economy-nav-and-discount iteration). */
/**
 * What «Націнка на позиції» may tick. A «%» line rises with the base it measures, so marking it up
 * too would land the markup twice — it alone is refused. Materials are allowed: masters price
 * their own buying, delivery and carrying into them (training 2026-11-24 — a picker that skipped
 * them was the complaint). In delete mode everything is fair game.
 */
export function canPickForMarkup(i: EstimateItemResponse): boolean {
  return i.unit !== 'PERCENT';
}

export function resolveBackUrl(projectId: string, fromTab: string | null): string {
  if (!projectId) return routes.projects;
  return `${routes.project(projectId)}${fromTab ? `?tab=${fromTab}` : ''}`;
}

export function EstimateEditorPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  // Which object tab to return to (economy-nav-and-discount iteration) — `?from=economy` when opened
  // from the Економіка tab's signed-estimate panel, absent (→ default Кошторис tab) everywhere else,
  // including direct entry. (Legacy `?from=act` still resolves via resolveTab's alias.) Read once at
  // mount: navigating away and back re-mounts this page with a fresh `id`/URL anyway.
  const [searchParams] = useSearchParams();
  const fromTab = searchParams.get('from');
  const { t } = useTranslation();
  const estimate = useEstimate(id);
  const projectId = estimate.data?.projectId ?? '';
  const project = useProject(projectId);
  const photos = usePhotos(projectId);
  const updateItem = useUpdateItem(id);
  const removeItem = useRemoveItem(id);
  const updateEstimate = useUpdateEstimate(id);
  const reopenEstimate = useReopenEstimate(id);
  const deleteEstimate = useDeleteEstimate(id);
  const reorder = useReorderItems(id);
  const invalidate = useInvalidateEstimate(id);

  const [addOpen, setAddOpen] = useState(false);
  /** The room of a consolidated estimate whose «Додати позицію» opened the sheet (V232); null = none. */
  const [addRoom, setAddRoom] = useState<string | null>(null);
  /** Every add button but a room's own adds outside any room. */
  const openAdd = (room: string | null = null) => {
    setAddRoom(room);
    setAddOpen(true);
  };
  const [editing, setEditing] = useState<EstimateItemResponse | null>(null);
  // Positions added/edited while the master is on THIS estimate get a faint highlight, so a change
  // doesn't get lost in a long list (especially after an edit on iOS). Session-scoped: cleared when the
  // estimate id changes below, and gone entirely on navigating away (it's local state).
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  // Just the ids from the MOST RECENT edit/add, shown a step brighter than the rest of `touched` —
  // going down a long list, the master can see at a glance which line he last worked on, distinct
  // from everything he already touched earlier in the same pass.
  const [lastTouched, setLastTouched] = useState<ReadonlySet<string>>(() => new Set());
  // A new position lands where its category sorts it, not at the bottom — on a long estimate that is
  // off-screen, and the master had to scroll hunting for the green row (his words: «треба прокручувати
  // і шукати де та позиція додалась»). The highlight is only useful if you can see it.
  const scrollTo = useRef<string | null>(null);
  const markTouched = (ids: string[]) => {
    setTouched((prev) => {
      const next = new Set(prev);
      ids.forEach((tid) => next.add(tid));
      return next;
    });
    setLastTouched(new Set(ids));
    scrollTo.current = ids[0] ?? null;
  };
  /**
   * A value typed into a row: through the same offline queue the dialog uses, then «Збережено ·
   * Скасувати». The undo re-sends the line exactly as it was — again through the queue. Highlighted
   * like any edit, but NOT scrolled to: the row is already in view, and the next cell may be open.
   */
  const commitInline: InlineCommit = (item, patch, field) => {
    const fail = (err: unknown) => toast.error(toAppError(err).message);
    setTouched((prev) => new Set(prev).add(item.id));
    setLastTouched(new Set([item.id]));
    track('inline_edit_commit', { field, screen: 'estimate' });
    updateItem.mutate({ itemId: item.id, req: itemRequest(item, patch) }, { onError: fail });
    toastUndoable(t('inline.saved'), () => {
      updateItem.mutate({ itemId: item.id, req: itemRequest(item) }, { onError: fail });
    });
  };
  const [deletingItem, setDeletingItem] = useState<EstimateItemResponse | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const ensureSender = useSenderGate();
  const [editOpen, setEditOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [reopenConfirmOpen, setReopenConfirmOpen] = useState(false);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateTradeChoice, setTemplateTradeChoice] = useState<TradeChoice>({ trade: null, customTradeId: null });
  const saveAsTemplate = useSaveAsTemplate(id);
  // Bulk selection: picking lines to delete, or to mark up in a copy. `null` = off, which is what
  // keeps the ordinary board's tap meaning exactly one thing.
  const [picked, setPicked] = useState<Set<string> | null>(null);
  // What the selection is FOR. The bar keeps exactly ONE primary action — the count plus three
  // buttons does not fit the ~343px the bar gets on a phone — so the intent is chosen in the menu,
  // on the way in, rather than argued about at the end.
  const [pickFor, setPickFor] = useState<'delete' | 'markup'>('delete');
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [markupOpen, setMarkupOpen] = useState(false);
  const [itemMarkupOpen, setItemMarkupOpen] = useState(false);
  const deleteItems = useDeleteItems(id);
  const addItem = useAddItem(id);
  // «N позицій без кількості» before the estimate leaves: which action asked, and whether the
  // master already said «Залишити як є» on this estimate (then it is not asked again).
  const [zeroAsk, setZeroAsk] = useState<'share' | 'pdf' | null>(null);
  const [zeroKept, setZeroKept] = useState(false);
  const markUpItems = useMarkUpItems(id);
  const duplicate = useDuplicateEstimate(id);

  const [receiptOpen, setReceiptOpen] = useState(false);
  const [dictationOpen, setDictationOpen] = useState(false);
  // Evaluated on render, not once at module load, so a DevTools device-mode toggle is picked up.
  // Two independent ways to dictate, and either one is enough to offer the entry point: the OS
  // keyboard's own microphone (phones and tablets) or the in-app one (any browser that actually has
  // the Web Speech API — which includes a desktop Chrome, where Windows voice typing has no
  // Ukrainian and this is now the only way to try the flow at all).
  const canDictate = hasOnScreenKeyboard() || speechAvailability() === 'ready';
  const [pdfSheetOpen, setPdfSheetOpen] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const { data: me } = useMe(); // for the custom trades on «зберегти як шаблон»
  // Actions that genuinely need the server (PDF, sharing, LLM recognition) say so when offline.
  const { guard } = useOnlineGuard();
  // «Матеріали» is hidden outright on trades V127 can calculate nothing for (V129). Unknown = shown.
  const materialsOffered = useMaterialsAvailability(id);

  // The route component is reused across estimates, so drop the highlight set when the id changes —
  // yesterday's edits must not glow on a different sheet.
  useEffect(() => {
    setTouched(new Set()); setLastTouched(new Set()); scrollTo.current = null; setZeroKept(false);
    // Lines another screen added here (photo markup's «В кошторис») glow like his own adds.
    const handed = takeHighlight(id);
    if (handed.length) {
      setTouched(new Set(handed)); setLastTouched(new Set(handed)); scrollTo.current = handed[0];
    }
  }, [id]);

  // Runs on BOTH the mark and the refetch, because their order is not fixed: an offline add is in the
  // cache before `markTouched`, an online one lands after it. Whichever renders the row last finds it
  // here; the target is cleared only once it actually exists, so the scroll is never silently dropped.
  // It also re-runs when the add sheet / edit modal closes: while one is open the page is frozen
  // (`bodyScrollLocked`) and nothing can scroll — and the manual add deliberately keeps the sheet open
  // to offer «зберегти в каталог», which is exactly the case the master reported as working from the
  // catalog but not by hand. Burning the target there would drop the scroll for good.
  useEffect(() => {
    const target = scrollTo.current;
    if (!target || bodyScrollLocked()) return;
    const row = document.querySelector(`[data-item-id="${target}"]`);
    if (!row) return;
    scrollTo.current = null;
    scrollRowIntoView(row);
  }, [lastTouched, estimate.data, addOpen, editing, dictationOpen, receiptOpen]);

  // The client signed while a sheet was open (review P-62): every one of them writes lines, and a
  // signed estimate refuses them all with 409. Close them the moment the signature lands, rather than
  // let the master type into a form that can no longer be saved.
  const signedNow = estimate.data?.status === 'SIGNED';
  useEffect(() => {
    if (!signedNow) return;
    setAddOpen(false);
    setEditing(null);
    setDictationOpen(false);
    setReceiptOpen(false);
  }, [signedNow]);

  /**
   * Nothing the master changed offline may be missing from what leaves the app (review P-62, the
   * act's own rule since P-37): the PDF and the share link are rendered by the SERVER, from what it
   * holds. Flush, and refuse while an op on this estimate — or one that waits on it — is left.
   */
  const estimateQueueClear = async (): Promise<boolean> => {
    const touching = async () => (await listOutbox())
      .filter((op) => op.entityId === id || op.deps.includes(id)).length;
    if (await touching() === 0) return true;
    await flushOutbox();
    const left = await touching();
    if (left > 0) {
      toast.error(t('estimate.changesNotSynced', { count: left }));
      return false;
    }
    return true;
  };

  const preview = useClientPreview(
    () => estimateShareApi.clientPreview(id).then((r) => r.url), estimateQueueClear);

  if (estimate.isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas text-brand">
        <Spinner size="lg" />
      </div>
    );
  }

  // Only DATA decides whether we can render. Offline the background refetch fails and leaves an
  // error ON the query while the cached estimate is still right there — branching on `isError`
  // first threw that data away, so the second visit to a screen with no signal showed
  // "не знайдено" instead of the estimate the master had just been reading.
  if (!estimate.data) {
    // Transient failure (offline / backend down / 5xx) is NOT "не знайдено" —
    // offer a retry instead of suggesting the estimate doesn't exist.
    const status = estimate.error ? toAppError(estimate.error).status : 404;
    if (estimate.isError && status !== 404 && status !== 403) {
      return (
        <div className="flex min-h-dvh items-center justify-center bg-canvas">
          <ErrorState
            error={estimate.error}
            what={t('offline.dataEstimate')}
            onRetry={() => void estimate.refetch()}
          />
        </div>
      );
    }
    return (
      <div className="min-h-dvh bg-canvas">
        <EmptyState
          icon="⚠️"
          title={t('estimate.notFoundTitle')}
          text={t('estimate.notFoundText')}
          action={<Button onClick={() => navigate(routes.projects)}>{t('estimate.toObjects')}</Button>}
        />
      </div>
    );
  }

  const est = estimate.data;
  const nextSortOrder = est.items.length;
  // The rooms a line can be moved to, in the board's order — null on an estimate without rooms.
  const editRooms = toRooms(est.items);
  // A signed estimate is read-only in the UI (the backend also enforces 409):
  // hide edit/delete, show a "view only" banner with a master-only reopen.
  const signed = est.status === 'SIGNED';
  // A view-only object (FREE past its first objects, iteration-read-only-objects) locks the sheet
  // the same way a signature does: read, share and print, no change. The server refuses it too.
  const readOnlyObject = project.data?.readOnly === true;
  const locked = signed || readOnlyObject;
  // The estimates an act could close (the server's EstimateManualCloseService rule): signed, not an
  // ADDENDUM. «Counted» is the server's to check — this response does not carry it, and an uncounted
  // signed estimate (a superseded parent) is rare; the page then says why. Open on a read-only object
  // too: it records a fact, it edits no document.
  const canClosePositions = est != null && est.status === 'SIGNED' && est.kind !== 'ADDENDUM';
  // Receipts offered (default-on) for embedding in the PDF: this estimate's own, plus — for a
  // consolidated estimate — those of its source estimates (their receipts stay on the sources).
  // The object's progress photos are offered too (default-off) for a receipt saved as a plain photo.
  const receiptEstimateIds = new Set([id, ...(est.sourceEstimateIds ?? [])]);
  const receipts = (photos.data ?? []).filter(
    (p) => p.source === 'RECEIPT' && p.estimateId != null && receiptEstimateIds.has(p.estimateId),
  );
  const otherPhotos = (photos.data ?? []).filter((p) => p.source === 'MANUAL');

  // A sheet that sums to 0 ₴ keeps «Заповніть кількість» instead — there is nothing to send yet.
  const zeroLines = zeroQuantityLines(est);
  const askAboutZeroLines = () => zeroLines.length > 0 && est.total > 0 && !zeroKept;

  const continueAfterZero = (asked: 'share' | 'pdf', removed: number | null) => {
    if (asked === 'share') {
      void onShare(true);
    } else if (removed === null) {
      // The question spent the tap the PDF tab would have been opened in.
      toast.info(t('sender.tapAgainPdf'));
    }
  };

  const removeZeroLines = () => {
    const asked = zeroAsk;
    const lines = zeroLines;
    deleteItems.mutate(lines.map((l) => l.id), {
      onSuccess: () => {
        setZeroAsk(null);
        // Undo puts the lines back as they were — through the same offline queue the delete used.
        toastUndoable(
          t(asked === 'pdf' ? 'estimate.zeroLines.removedTapPdf' : 'estimate.zeroLines.removed',
            { count: lines.length }),
          () => lines.forEach((l) => addItem.mutate(itemRequest(l), {
            onError: (err) => toast.error(toAppError(err).message),
          })),
        );
        if (asked) continueAfterZero(asked, lines.length);
      },
      onError: (err) => toast.error(toAppError(err).message),
    });
  };

  const keepZeroLines = () => {
    const asked = zeroAsk;
    setZeroKept(true);
    setZeroAsk(null);
    if (asked) continueAfterZero(asked, null);
  };

  // Returns to the SAME object tab the master opened this estimate from (economy-nav-and-discount
  // iteration) — `fromTab` came in on this page's own URL, so this works identically whether the
  // master uses this in-app button or the browser's own back (which restores that URL directly).
  const backUrl = resolveBackUrl(projectId, fromTab);
  const goBack = () => navigate(backUrl);

  // The actual download, given the receipts the master chose to attach ([] = none). Shared by the
  // direct path (no receipts) and the picker sheet.
  const runPdf = async (receiptIds: string[], tab: PdfTab = reservePdfTab()) => {
    setPdfLoading(true);
    try {
      // The tab is reserved in the tap itself (see reservePdfTab) — window.open() after an await
      // silently fails on iOS Safari.
      await tab.open(() => estimatesApi.fetchPdf(id, receiptIds), 'koshtorys.pdf');
      setPdfSheetOpen(false);
    } catch (err) {
      const failure = toAppError(err);
      if (isSenderNameRequired(err)) {
        // The cache said there was a name and the server disagrees: ask, then a fresh tap prints.
        setPdfSheetOpen(false);
        if (await senderSheetStore.request()) toast.info(t('sender.tapAgainPdf'));
      } else if (failure.code === 'NETWORK') {
        // The request never left the phone — signal dropped after the guard let it through. Say
        // that, because «Не вдалося сформувати PDF» reads as a fault in the estimate or the server.
        toast.error(failure.message);
      } else {
        toast.error(t('estimate.pdfFailed'));
      }
    } finally {
      setPdfLoading(false);
    }
  };

  const onPdf = async () => {
    // One PDF at a time — a second tap while it is being made used to open a second tab (P1-17).
    if (pdfLoading) return;
    // Before the tab is reserved: the question spends this tap, the next one prints.
    if (askAboutZeroLines()) {
      setZeroAsk('pdf');
      return;
    }
    // Reserved on the FIRST line: the checks below await, and on iOS that spends the tap (P1-18).
    let tab = reservePdfTab();
    // No verified email needed: he hands the PDF over himself (share-without-verification).
    // The PDF prints his name (V190: registration no longer asks for it). The sheet spends the tap the
    // tab was reserved in; its «Зберегти і продовжити» reserves a new one, and the PDF goes on.
    // A PDF is not a link to a client: no phone reminder before it (review — it cost three taps).
    let carriedOn = false;
    const sender = await ensureSender(() => tab.cancel(), {
      remind: false,
      onContinueTap: () => {
        tab = reservePdfTab();
        carriedOn = true;
        return () => tab.cancel();
      },
    });
    if (sender === 'cancelled' || (sender !== 'ready' && !carriedOn)) {
      if (sender !== 'cancelled') toast.info(t('sender.tapAgainPdf'));
      return;
    }
    if (!(await estimateQueueClear())) {
      tab.cancel();
      return;
    }
    // Any photos to offer (linked receipts or object photos) → ask which to attach; else download
    // straight. The sheet's own button is a fresh tap and reserves its own tab.
    if (receipts.length > 0 || otherPhotos.length > 0) {
      tab.cancel();
      setPdfSheetOpen(true);
      return;
    }
    await runPdf([], tab);
  };

  const onShare = async (zeroAnswered = false) => {
    // Lines at 0 ₴ first — the share sheet holds the link, the system share AND the letter.
    if (!zeroAnswered && askAboutZeroLines()) {
      setZeroAsk('share');
      return;
    }
    // The name the client will read on it (V190) is all sharing needs; the email is asked on the
    // sheet's «надіслати листом» alone. A share sheet is no new tab, so it simply opens once the
    // name is saved.
    if ((await ensureSender()) === 'cancelled') return;
    if (!(await estimateQueueClear())) return;
    setShareOpen(true);
  };

  const openEdit = () => {
    setRenameValue(est.name ?? '');
    setEditOpen(true);
  };

  const saveName = async () => {
    try {
      await updateEstimate.mutateAsync({
        status: est.status,
        validUntil: est.validUntil ?? undefined,
        notes: est.notes ?? undefined,
        name: renameValue.trim() || undefined,
      });
      toast.success(t('estimate.saved'));
      setEditOpen(false);
    } catch (err) {
      toast.error(toAppError(err).message);
    }
  };

  // Saving as a template reads the estimate's items on the server — online-only.
  const openSaveTemplate = guard(() => {
    setTemplateName(est.name ?? '');
    setTemplateTradeChoice({ trade: null, customTradeId: null });
    setSaveTemplateOpen(true);
  });

  const saveTemplate = async () => {
    if (!templateName.trim()) return;
    try {
      await saveAsTemplate.mutateAsync({
        name: templateName.trim(),
        trade: templateTradeChoice.trade,
        customTradeId: templateTradeChoice.customTradeId,
      });
      toast.success(t('templates.saved'));
      setSaveTemplateOpen(false);
    } catch (err) {
      toast.error(toAppError(err).message);
    }
  };

  const confirmDeleteItem = async () => {
    if (!deletingItem) return;
    try {
      await removeItem.mutateAsync(deletingItem.id);
      toast.success(t('estimate.deleted'));
      setEditing(null); // close the edit form only after a successful delete
    } catch (err) {
      toast.error(toAppError(err).message);
    } finally {
      setDeletingItem(null);
    }
  };

  const confirmDelete = async () => {
    try {
      await deleteEstimate.mutateAsync();
      toast.success(t('estimate.estimateDeleted'));
      void navigate(backUrl, { replace: true });
    } catch (err) {
      toast.error(toAppError(err).message);
    }
  };

  const confirmReopen = async () => {
    try {
      await reopenEstimate.mutateAsync();
      toast.success(t('estimate.reopened'));
      setReopenConfirmOpen(false);
    } catch (err) {
      toast.error(toAppError(err).message);
    }
  };

  // Lines a quantity still has to be typed into (a «%» line has none of its own) — see FillQuantitiesHint.
  const unpricedLines = est.items.filter((i) => i.unit !== 'PERCENT' && Number(i.quantity) === 0);

  return (
    <div className="min-h-dvh bg-canvas">
      <div className="mx-auto max-w-app px-4 pb-44 pt-4 sm:px-6 lg:px-8 lg:pb-10">
        {/* Header */}
        <div className="mb-4 flex items-center gap-3">
          <button
            type="button"
            onClick={goBack}
            aria-label={t('common.back')}
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-surface-sunken text-lg text-primary"
          >
            ←
          </button>
          <div className="min-w-0 flex-1">
            {/* Wraps rather than truncates: a master names variants to tell them apart («Зведений
                кошторис +15%»), and the part that distinguishes them is at the END, which is
                exactly what an ellipsis eats on a phone. */}
            <div className="break-words text-[17px] font-bold leading-tight text-primary">
              {estimateName(est.name, est.createdAt)}
            </div>
            <div className="truncate text-xs text-muted">
              {project.data ? project.data.name : t('estimate.autosaved')}
            </div>
          </div>
          <Badge variant={ESTIMATE_STATUS_VARIANT[est.status]}>
            {est.status === 'SIGNED' && est.agreedOffline
              ? t('status.estimate.agreedOffline')
              : t('status.estimate.' + est.status)}
          </Badge>
          {/* Everything occasional lives here, and that is the point of the redesign: the FAB is
              now a single «＋ Додати позицію» and the next step is spelled out at the foot of the
              list, so the drawer of seven pills that hid sharing behind an «add» icon is gone. A ⋮
              in a header is the one place a phone user already looks for «what else can I do». */}
          <ActionMenu
            ariaLabel={t('estimate.actionsMenu')}
            triggerClassName="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-surface-sunken text-lg leading-none text-primary"
          >
            {(close) => (
              <>
                {!locked && (
                  <ActionMenuItem icon="✏️" label={t('estimate.menuRename')} onClick={() => { close(); openEdit(); }} />
                )}
                {/* «Закрити позиції» (V236): work done without an act, from the estimate itself. */}
                {canClosePositions && (
                  <ActionMenuItem icon="☑️" label={t('economy.closePositions')}
                    onClick={() => { close(); void navigate(routes.manualClose(est.id)); }} />
                )}
                {/* Entering selection from a named action, not from a long press: on Android a long
                    press competes with text selection and the context menu. */}
                {!locked && est.items.length > 0 && (
                  <ActionMenuItem
                    icon="☑"
                    label={t('estimate.menuSelect')}
                    onClick={() => { close(); setPickFor('delete'); setPicked(new Set()); }}
                  />
                )}
                {/* The same picking mode, a different verb — «деколи роботи при малих обʼємах чи на
                    висоті мають коштувати більше». Applied in place, so it is offered only on a
                    sheet that can still change. */}
                {!locked && est.items.some(canPickForMarkup) && (
                  <ActionMenuItem
                    icon="📈"
                    label={t('estimate.menuMarkupItems')}
                    onClick={() => { close(); setPickFor('markup'); setPicked(new Set()); }}
                  />
                )}
                {/* Duplicating is a whole-sheet decision — «зроби мені клієнтський варіант +15 %» —
                    and it defaults to every WORK line, so no picking mode first. 📑, not 📄: the
                    PDF action a few rows down owns that icon. */}
                {!readOnlyObject && est.items.length > 0 && (
                  <ActionMenuItem
                    icon="📑"
                    label={t('estimate.menuDuplicate')}
                    onClick={() => { close(); setMarkupOpen(true); }}
                  />
                )}
                {/* Typed or dictated. Two microphones and either one qualifies: the OS keyboard's
                    own 🎤 on a phone/tablet, or the in-app Web Speech API in a browser that has it.
                    Online-only: the parse is a model call. */}
                {!locked && canDictate && (
                  <ActionMenuItem
                    icon="🎤"
                    label={t('dictation.fabLabel')}
                    onClick={() => { close(); guard(() => setDictationOpen(true))(); }}
                  />
                )}
                {!locked && (
                  <ActionMenuItem
                    icon="🧾"
                    label={t('receipt.fabLabel')}
                    // Open for everyone since the fiscal-QR iteration: the sheet's QR route is free
                    // and the PRO gate moved inside onto the photo routes.
                    onClick={() => { close(); guard(() => setReceiptOpen(true))(); }}
                  />
                )}
                {/* Also in the footer block as the primary action — kept here because the footer
                    only appears once there are positions, and a master mid-edit still reaches for
                    the menu. Online-only: both reach the server. */}
                <ActionMenuItem
                  icon="📤"
                  label={t('estimate.menuShare')}
                  onClick={() => { close(); guard(() => void onShare())(); }}
                />
                <ActionMenuItem
                  icon="📄"
                  label={t('estimate.menuPdf')}
                  onClick={() => { close(); guard(() => void onPdf())(); }}
                />
                {est.items.length > 0 && (
                  <ActionMenuItem
                    icon="📋"
                    label={t('templates.saveAsTemplate')}
                    onClick={() => { close(); openSaveTemplate(); }}
                  />
                )}
              </>
            )}
          </ActionMenu>
        </div>

        {signed && (
          <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card border border-border bg-brand-soft px-3.5 py-3">
            {/* The whole width to the words, the button under them: side by side on a phone the
                label broke into four lines (375 px screenshot, 2026-11-23). */}
            <span className="flex basis-full items-center gap-1 text-sm font-semibold text-primary">
              {t('estimate.signedViewOnly')}
              <InfoPopover text={t('estimate.signedViewOnlyInfo')} label={t('estimate.signedViewOnly')} />
            </span>
            {/* Blocked (an act on it, or an act's own rollup): say why and what to do right here,
                instead of a button that would only answer with the same refusal (owner, 2026-11-24). */}
            {REOPEN_ENABLED && !readOnlyObject && est.reopenBlock && (
              <>
                <p className="basis-full text-sm text-muted" data-testid="reopen-block">
                  {reopenBlockMessage(t, est.reopenBlock)}
                </p>
                {reopenBlockFixableInActs(est.reopenBlock) && (
                  <Button variant="secondary" onClick={() => navigate(`${routes.project(est.projectId)}?tab=acts`)}>
                    {t('estimate.toActs')}
                  </Button>
                )}
              </>
            )}
            {REOPEN_ENABLED && !readOnlyObject && !est.reopenBlock && (
              <Button variant="secondary" onClick={() => setReopenConfirmOpen(true)}>
                {t('estimate.reopen')}
              </Button>
            )}
          </div>
        )}

        {readOnlyObject && <ReadOnlyObjectBanner projectId={projectId} />}

        {/* Client banner */}
        {project.data && <ClientBanner project={project.data} />}

        {/* Items + summary (two columns on desktop) */}
        <div className="lg:grid lg:grid-cols-[1.7fr_1fr] lg:items-start lg:gap-5">
          {/* ph-mask hangs HERE, not inside the board: EstimateItemsBoard returns a fragment, so it
              has no root of its own. What a replay must not read is the estimate itself — the
              positions, the quantities and every price on them. */}
          <div className="ph-mask">
            {est.items.length === 0 ? (
              <EmptyState
                icon="🧾"
                title={t('estimate.emptyTitle')}
                text={t('estimate.emptyText')}
                action={
                  <Button onClick={() => openAdd()} disabled={locked}>
                    {t('estimate.addItem')}
                  </Button>
                }
              />
            ) : (
              <>
                <EstimateItemsBoard
                  items={est.items}
                  estimateId={id}
                  signed={locked}
                  touched={touched}
                  lastTouched={lastTouched}
                  onEdit={setEditing}
                  onInline={INLINE_ITEM_EDITING ? commitInline : undefined}
                  selection={picked === null ? undefined : {
                    selected: picked,
                    // In markup mode a «%» row carries no tick at all: a checkbox that
                    // does nothing is a worse answer than no checkbox.
                    canSelect: pickFor === 'markup' ? canPickForMarkup : undefined,
                    onToggle: (itemId) => setPicked((prev) => {
                      const next = new Set(prev);
                      if (!next.delete(itemId)) next.add(itemId);
                      return next;
                    }),
                    onToggleSection: (ids, select) => setPicked((prev) => {
                      const next = new Set(prev);
                      ids.forEach((itemId) => (select ? next.add(itemId) : next.delete(itemId)));
                      return next;
                    }),
                  }}
                  onAddInRoom={openAdd}
                  onArrange={(arranged) => {
                    reorder.mutate(arranged, {
                      // The optimistic cache already shows the new arrangement, so a failure has to
                      // put the old one back — otherwise the screen keeps an order the server rejected.
                      onError: (err) => {
                        void invalidate();
                        toast.error(toAppError(err).message);
                      },
                    });
                  }}
                />
                {/* A consolidated estimate adds under each room instead (V232); the «＋» stays the general add. */}
                {!locked && !editRooms && (
                  <button
                    type="button"
                    onClick={() => openAdd()}
                    // ml-8 for the same reason as the selection bar: it belongs to the CARD column,
                    // which starts past the w-7 handle/tick gutter + gap-1 of every item row. The
                    // width has to be spelled out — a <button> shrink-wraps at `width: auto` even
                    // as a block-level flex container, so `w-full` minus the offset it is given.
                    className="mt-1 ml-8 flex w-[calc(100%-2rem)] items-center justify-center gap-2 rounded-xl border border-dashed border-brand py-3 text-sm font-semibold text-brand"
                  >
                    {t('estimate.addItem')}
                  </button>
                )}
                {/*
                  The selection bar lives INSIDE the list column and is sticky, not fixed to the
                  viewport. Fixed meant it could only ever guess its width — first the whole screen,
                  then the page's max width — while the positions it acts on sit in a narrower
                  column beside the client card. Sticky inside the column means it simply IS the
                  width of a position, because it is in the same box as one.

                  The bottom offset clears the fixed mobile nav (~4.2rem + safe area), which is
                  `lg:hidden` — hence the plain `bottom-4` back on desktop.

                  `ml-8` is not a nudge: an item row is `w-7` tick column + `gap-1`, so the CARD
                  starts exactly 2rem in. The bar acts on the cards, so it lines up with them, not
                  with the column they sit in. Keep it in step with ItemRow if that gutter changes.
                */}
                {picked !== null && (
                  <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 ml-8 mt-2 flex items-center gap-3 rounded-2xl bg-ink px-4 py-3 shadow-card-lg lg:bottom-4">
                    <span className="flex-shrink-0 text-sm font-semibold text-white">
                      {t('estimate.selectedCount', { count: picked.size })}
                    </span>
                    {/* The count reports, the buttons act — so they sit at the far edge instead of
                        stretching to fill. Sized to their words; the 44px height is the tap target,
                        which is a floor and not a look. */}
                    <div className="ml-auto flex flex-shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={picked.size === 0}
                        onClick={() => (pickFor === 'markup' ? setItemMarkupOpen(true) : setBulkDeleteOpen(true))}
                        className={`min-h-[44px] rounded-xl px-5 text-sm font-semibold text-white disabled:bg-white/15 disabled:text-white/40 ${
                          pickFor === 'markup' ? 'bg-brand' : 'bg-danger'
                        }`}
                      >
                        {pickFor === 'markup' ? t('estimate.markup') : t('common.delete')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPicked(null)}
                        className="min-h-[44px] rounded-xl px-3 text-sm font-semibold text-white/70"
                      >
                        {t('common.cancel')}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Receipts attached to this estimate — sits directly under the Materials group (the
                last block above), and shows even for an estimate with no lines (a receipt kept
                without moving its positions in). Renders nothing when there are no receipts. */}
            <EstimateReceipts
              projectId={projectId}
              estimateId={id}
              sourceEstimateIds={est.sourceEstimateIds}
              signed={locked}
            />

            {/* «Що далі» — the end of the document, and the answer to the question the master has
                when he stops adding positions. Only once there ARE positions: with an empty list
                the EmptyState above already says the one thing to do. */}
            {est.items.length > 0 && est.status === 'DRAFT' && est.total <= 0 ? (
              unpricedLines.length > 0 && (
                <FillQuantitiesHint
                  count={unpricedLines.length}
                  onGo={() => {
                    const row = document.querySelector(`[data-item-id="${unpricedLines[0].id}"]`);
                    if (row) scrollRowIntoView(row);
                  }}
                />
              )
            ) : est.items.length > 0 && (
              <EstimateNextStep
                status={est.status}
                signedAt={est.signedAt}
                onShare={guard(() => void onShare())}
                // From inside one estimate the act is THAT estimate's (owner, 2026-12-09) — the same
                // `scope` the economy panel's «Згенерувати акт» passes; the Acts tab offers them all.
                onCreateAct={est.kind === 'ADDENDUM' || readOnlyObject ? undefined
                  : () => void navigate(`${routes.newAct(projectId)}&scope=${est.id}`)}
                onClosePositions={canClosePositions ? () => void navigate(routes.manualClose(est.id)) : undefined}
                // The calculator asks the server for every figure it shows and caches nothing, so
                // offline it opens on a spinner that never resolves. Say so at the door instead.
                onMaterials={guard(() => void navigate(routes.materials(est.id)))}
                showMaterials={materialsOffered}
                onPdf={guard(() => void onPdf())}
                pdfLoading={pdfLoading}
                zeroCount={est.total > 0 ? zeroLines.length : 0}
              />
            )}
            {CATALOG_SYNC_CARD && !locked && <CatalogSyncCard estimateId={id} items={est.items} />}
          </div>

          {/* Desktop summary */}
          <div className="hidden lg:sticky lg:top-8 lg:block">
            <SummaryCard est={est} project={project.data} />
          </div>
        </div>
      </div>

      {/* Mobile summary — a peek bar that taps / swipes up to ~a third of the screen so the totals
          stop eating the list. Hidden while selecting (the selection bar owns the bottom then). The
          FAB floats above it (z-50) in the sheet's reserved bottom dock, so it never covers a number
          and never jumps up with the sheet. */}
      {picked === null && <MobileSummarySheet est={est} />}

      {/* ONE action, no drawer. The «＋» now means what it looks like it means; everything else
          moved to the header ⋮ and to the next-step block at the foot of the list. Hidden on a
          signed estimate, which cannot gain positions, and while selecting: it sat on top of the
          selection bar's «Скасувати». */}
      {!locked && picked === null && <Fab ariaLabel={t('estimate.addItemTitle')} onClick={() => openAdd()} />}

      {pdfSheetOpen && (
        <ReceiptPdfSheet
          receipts={receipts}
          otherPhotos={otherPhotos}
          downloading={pdfLoading}
          onConfirm={runPdf}
          onClose={() => setPdfSheetOpen(false)}
        />
      )}
      {project.data && (
        <SharePortalSheet
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          project={project.data}
          singleEstimateId={id}
          onPreview={guard(() => void preview.open())}
          previewOpening={preview.opening}
        />
      )}
      <ZeroQuantitySheet
        open={zeroAsk !== null}
        count={zeroLines.length}
        removing={deleteItems.isPending}
        onRemove={removeZeroLines}
        onKeep={keepZeroLines}
        onClose={() => setZeroAsk(null)}
      />

      <AddItemSheet
        estimateId={id}
        objectId={locked ? undefined : projectId}
        // The other lines and the current total: a «%» line needs something to be a
        // percentage OF, and the live figure under the picker is what makes it checkable.
        siblings={est.items}
        nextSortOrder={nextSortOrder}
        room={addRoom}
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={markTouched}
      />

      <DictationSheet open={dictationOpen} onClose={() => setDictationOpen(false)} estimateId={id} onAdded={markTouched} />

      {projectId && (
        <ReceiptImportSheet
          open={receiptOpen}
          onClose={() => setReceiptOpen(false)}
          estimateId={id}
          projectId={projectId}
        />
      )}

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={t('estimate.editItem')}>
        {/* «Розкласти плитку» (iteration-tile-layout): the line's tiles counted wall by wall. The line
            itself is not changed there — only what is bought for it. */}
        {editing && isTilingLine(editing) && (
          <button
            type="button"
            onClick={() => {
              const itemId = editing.id;
              setEditing(null);
              void navigate(tileLayoutRoute(id, itemId), { state: { from: routes.estimate(id) } });
            }}
            className="mb-3 flex min-h-11 w-full items-center gap-2 rounded-xl bg-brand-soft px-3 text-left text-sm font-semibold text-brand-700"
          >
            🧱 {t('tileLayout.openFromLine')}
          </button>
        )}
        {editing && !locked && editRooms && (
          // A line moves to another room here, not by dragging: each room's sections are their own
          // drag area (works and materials too), so a drag could never reach the next room.
          <div className="mb-3 flex items-center gap-2">
            <label htmlFor="item-room" className="text-sm font-semibold text-muted">
              {t('estimate.roomLabel')}
            </label>
            <select
              id="item-room"
              value={editing.room?.trim() ?? ''}
              onChange={(e) => {
                const room = e.target.value || null;
                reorder.mutate(moveToRoom(est.items, editing.id, room), {
                  onError: (err) => {
                    void invalidate();
                    toast.error(toAppError(err).message);
                  },
                });
                setEditing({ ...editing, room });
                markTouched([editing.id]);
                toast.success(t('estimate.roomMoved', { room: room ?? t('estimate.noRoom') }));
              }}
              className="min-h-11 min-w-0 max-w-full rounded-lg border border-border bg-surface px-3 text-base"
            >
              {editRooms.map((r) => (
                <option key={r.name ?? ''} value={r.name ?? ''}>{r.name ?? t('estimate.noRoom')}</option>
              ))}
              {!editRooms.some((r) => r.name === null) && <option value="">{t('estimate.noRoom')}</option>}
            </select>
          </div>
        )}
        {editing && (
          <ItemForm
            key={editing.id}
            initial={editing}
            objectId={locked ? undefined : projectId}
            siblings={est.items}
            submitLabel={t('common.save')}
            submitting={updateItem.isPending}
            deleting={removeItem.isPending}
            onSubmit={async (req) => {
              try {
                await updateItem.mutateAsync({ itemId: editing.id, req });
                markTouched([editing.id]);
                toast.success(t('estimate.saved'));
                setEditing(null);
              } catch (err) {
                toast.error(toAppError(err).message);
              }
            }}
            onDelete={() => {
              // Ask before deleting, but KEEP the edit form open (the confirm
              // stacks on top): Cancel returns to it with the user's changes
              // intact; only a confirmed delete closes it.
              setDeletingItem(editing);
            }}
          />
        )}
      </Modal>

      {/* Edit estimate (pencil) — rename + delete only. */}
      <Modal open={editOpen} onClose={() => setEditOpen(false)} title={t('estimate.editTitle')}>
        <label htmlFor="est-name" className="mb-1.5 block text-[13px] font-semibold text-muted">
          {t('estimate.nameLabel')}
        </label>
        <Input
          id="est-name"
          value={renameValue}
          maxLength={255}
          placeholder={t('estimate.namePlaceholder')}
          onChange={(e) => setRenameValue(e.target.value)}
        />
        <Button fullWidth loading={updateEstimate.isPending} onClick={saveName} className="mt-3">
          {t('common.save')}
        </Button>
        <button
          type="button"
          onClick={() => {
            setEditOpen(false);
            setDeleteConfirmOpen(true);
          }}
          className="mt-4 w-full rounded-lg border border-danger/40 py-2.5 text-sm font-semibold text-danger"
        >
          {t('estimate.deleteEstimate')}
        </button>
      </Modal>

      <Modal
        open={saveTemplateOpen}
        onClose={() => setSaveTemplateOpen(false)}
        title={t('templates.saveAsTemplate')}
      >
        <p className="mb-3 text-sm text-muted">{t('templates.saveAsTemplatePrompt')}</p>
        <Input
          value={templateName}
          maxLength={255}
          placeholder={t('templates.namePlaceholder')}
          onChange={(e) => setTemplateName(e.target.value)}
          className="mb-3"
        />
        <div className="mb-4">
          <TradeSelect
            value={templateTradeChoice}
            onChange={setTemplateTradeChoice}
            label={t('templates.tradeLabel')}
            trades={me?.trades ?? []}
            customTrades={me?.customTrades ?? []}
          />
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" fullWidth onClick={() => setSaveTemplateOpen(false)}>
            {t('common.cancel')}
          </Button>
          <Button fullWidth loading={saveAsTemplate.isPending} onClick={saveTemplate}>
            {t('common.save')}
          </Button>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirmOpen}
        title={t('estimate.deleteEstimate')}
        message={t('estimate.deleteConfirm')}
        confirmLabel={t('common.delete')}
        loading={deleteEstimate.isPending}
        onConfirm={confirmDelete}
        onClose={() => setDeleteConfirmOpen(false)}
      />

      <ConfirmDialog
        open={reopenConfirmOpen}
        title={t('estimate.reopen')}
        message={t('estimate.reopenConfirm')}
        confirmLabel={t('estimate.reopenShort')}
        loading={reopenEstimate.isPending}
        onConfirm={confirmReopen}
        onClose={() => setReopenConfirmOpen(false)}
      />

      <ConfirmDialog
        open={deletingItem !== null}
        title={t('estimate.deleteItemTitle')}
        message={t('estimate.deleteItemConfirm', { name: deletingItem?.name ?? '' })}
        confirmLabel={t('common.delete')}
        loading={removeItem.isPending}
        onConfirm={confirmDeleteItem}
        onClose={() => setDeletingItem(null)}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        title={t('estimate.deleteSelectedTitle')}
        // The COUNT, not a list of names: at thirty-plus lines a list is unreadable, and the number
        // is the thing worth checking before an irreversible tap.
        message={t('estimate.deleteSelectedConfirm', { count: picked?.size ?? 0 })}
        confirmLabel={t('common.delete')}
        loading={deleteItems.isPending}
        onConfirm={() => {
          const ids = [...(picked ?? [])];
          setBulkDeleteOpen(false);
          deleteItems.mutate(ids, {
            onSuccess: () => {
              setPicked(null);
              toast.success(t('estimate.deletedCount', { count: ids.length }));
            },
            onError: (err) => toast.error(toAppError(err).message),
          });
        }}
        onClose={() => setBulkDeleteOpen(false)}
      />

      <ItemMarkupSheet
        open={itemMarkupOpen}
        items={picked ? est.items.filter((i) => picked.has(i.id)) : []}
        loading={markUpItems.isPending}
        onClose={() => setItemMarkupOpen(false)}
        onConfirm={(percent, discount) => {
          const itemIds = picked ? [...picked] : [];
          markUpItems.mutate({ itemIds, percent, discount }, {
            onSuccess: () => {
              toast.success(t('estimate.markupItemsDone', { count: itemIds.length }));
              setItemMarkupOpen(false);
              // The selection has served its purpose. Leaving it up would invite a second tap on
              // the same lines, and +10 % twice is +21 % — honest, but not what he meant.
              setPicked(null);
            },
            onError: (err) => toast.error(toAppError(err).message),
          });
        }}
      />

      <MarkupSheet
        open={markupOpen}
        count={est.items.filter((i) => i.type === 'WORK').length}
        loading={duplicate.isPending}
        onClose={() => setMarkupOpen(false)}
        onConfirm={(percent, discount) => {
          duplicate.mutate(
            // The name is composed HERE, not on the server, because «Кошторис від 10 липня» is a
            // display fallback the client invents for an estimate whose stored name is null. The
            // server sees that null and could only ever produce a bare «Кошторис (копія)» — a copy
            // whose name has nothing to do with the sheet it came from.
            //
            // The RATE is deliberately NOT in the name any more (review B-74). This name is printed
            // on the client's portal page and in the act's group headers, so «Санвузол +20%» handed
            // him one division and the crew's prices — the one number in this product he must never
            // see. The direction stays visible to the master: the copy's own panel words it.
            //
            // No itemIds: the server reads that as every WORK line and leaves materials at cost,
            // which is the foreman's normal case. Materials are bought at their price and passed
            // through — re-pricing them by default would move a client's estimate unasked.
            {
              markupPercent: percent,
              discount,
              name: `${estimateName(est.name, est.createdAt)} ${t('estimate.copySuffix')}`,
            },
            {
              onSuccess: (created) => {
                setMarkupOpen(false);
                // The copy lands in the Кошториси tab, a screen the master isn't looking at (they
                // duplicated while viewing the source). Don't yank them there — tell them where it
                // went and offer a one-tap jump. Leaving them put is the golden rule: the decision
                // to switch context is the master's, not ours.
                toast.success(
                  t('estimate.duplicatedToEstimatesTab', {
                    name: estimateName(created.name, created.createdAt),
                  }),
                  { action: { label: t('common.open'), onClick: () => void navigate(routes.estimate(created.id)) } },
                );
              },
              onError: (err) => toast.error(toAppError(err).message),
            },
          );
        }}
      />
    </div>
  );
}

/**
 * How much to add, and what it does to this estimate's works total.
 *
 * The preview is the point: a foreman is deciding a margin, and «+15 %» means nothing next to
 * «2 430 ₴ → 2 795 ₴». Online only — see {@link useDuplicateEstimate} for why composing a copy
 * offline would silently misreport the earnings.
 */
function MarkupSheet({
  open, count, loading, onClose, onConfirm,
}: {
  open: boolean;
  count: number;
  loading: boolean;
  onClose: () => void;
  onConfirm: (percent: number, discount: boolean) => void;
}) {
  const { t } = useTranslation();
  const { online, offlineTitle } = useOnlineGuard();
  // Націнка (up) or Уцінка (down) — the same copy, only the sign of the change differs.
  const [discount, setDiscount] = useState(false);
  const [value, setValue] = useState('15');
  // `Number('')` is 0 and `Number('15 ')` is 15 but `Number('1 5')` is NaN — so an EMPTY field read
  // as a valid «0 %» and the sheet confirmed a copy at the same prices while saying it had marked
  // them up (review P-32). A percentage has to be a figure, and 0 is not a decision.
  // The server's own bounds (review P-58, B-106): two decimals, a markup up to 999,99 % (what
  // `markup_percent NUMERIC(5,2)` holds) and a discount strictly below 100 % — 100 % floored every
  // price at 0,01 ₴. `parseDecimal` let 12,345 and 1000 through to a 400.
  const parsed = parseMoney(value, { max: discount ? 99.99 : 999.99 });
  const percent = parsed ?? 0;
  const valid = parsed !== null;

  return (
    <Modal open={open} onClose={onClose} title={t('estimate.duplicateWithMarkup')}>
      <div className="space-y-4">
        <div className="flex gap-1 rounded-xl bg-surface-sunken p-1">
          {[false, true].map((d) => (
            <button
              key={String(d)}
              type="button"
              onClick={() => setDiscount(d)}
              aria-pressed={discount === d}
              className={
                'flex-1 rounded-lg py-2 text-sm font-semibold transition-colors ' +
                (discount === d ? 'bg-surface text-primary shadow-card' : 'text-muted')
              }
            >
              {d ? t('estimate.discount') : t('estimate.markup')}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted">
          {t(discount ? 'estimate.discountHint' : 'estimate.markupHint', { count })}
        </p>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-muted">
            {t(discount ? 'estimate.discountPercent' : 'estimate.markupPercent')}
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="h-12 w-full rounded-xl border border-border bg-surface px-3.5 text-base text-primary"
          />
        </label>
        {!online && <p className="text-xs text-danger">{offlineTitle}</p>}
        <Button
          fullWidth
          loading={loading}
          disabled={!valid || count === 0 || !online}
          onClick={() => onConfirm(percent, discount)}
        >
          {t('estimate.duplicateCreate')}
        </Button>
      </div>
    </Modal>
  );
}

/**
 * «Націнка на позиції» — the same percent control as {@link MarkupSheet}, applied IN PLACE.
 *
 * <p>Two deliberate differences from its sibling. There is no online gate: this only edits prices the
 * master already owns, so it queues offline, whereas a duplicate has to flip the source out of the
 * economy and stamp provenance, which a device cannot compose. And the hint gives way to the one
 * number that answers «а скільки це дасть» — what the picked lines total now, and after.</p>
 *
 * <p>That total is computed the way the SERVER computes it: round the UNIT price to the kopeck
 * (`markedUpPrice`, B-47), multiply by the quantity, round the line, and sum the lines in kopecks.</p>
 */
function ItemMarkupSheet({
  open, items, loading, onClose, onConfirm,
}: {
  open: boolean;
  items: EstimateItemResponse[];
  loading: boolean;
  onClose: () => void;
  onConfirm: (percent: number, discount: boolean) => void;
}) {
  const { t } = useTranslation();
  const [discount, setDiscount] = useState(false);
  const [value, setValue] = useState('15');
  // Same rule as the duplicate sheet: an empty field is not «0 %», it is «he has not answered».
  const parsed = parseMoney(value, { max: discount ? 99.99 : 999.99 }); // the server's bounds (P-58)
  const percent = parsed ?? 0;
  const valid = parsed !== null;
  const factor = 1 + (discount ? -percent : percent) / 100;
  // In kopecks, line by line, as the server sums stored lines (review P-66): an unrounded Σ of
  // price × quantity printed 2 677,51 where the saved estimate then said 2 677,52.
  const before = sumMoney(items.map((i) => i.lineTotal));
  const after = valid
    ? sumMoney(items.map((i) => roundMoney(markedUpPrice(i.unitPrice, factor) * i.quantity)))
    : before;

  return (
    <Modal open={open} onClose={onClose} title={t('estimate.markupItemsTitle')}>
      <div className="space-y-4">
        <div className="flex gap-1 rounded-xl bg-surface-sunken p-1">
          {[false, true].map((d) => (
            <button
              key={String(d)}
              type="button"
              onClick={() => setDiscount(d)}
              aria-pressed={discount === d}
              className={
                'flex-1 rounded-lg py-2 text-sm font-semibold transition-colors ' +
                (discount === d ? 'bg-surface text-primary shadow-card' : 'text-muted')
              }
            >
              {d ? t('estimate.discount') : t('estimate.markup')}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted">{t('estimate.markupItemsHint')}</p>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-muted">
            {t(discount ? 'estimate.discountPercent' : 'estimate.markupPercent')}
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="h-12 w-full rounded-xl border border-border bg-surface px-3.5 text-base text-primary"
          />
        </label>
        {/* The before → after pair wraps rather than shrinking: on a 375 px screen two six-figure
            sums plus an arrow do not fit one line, and a truncated price is worse than a second row. */}
        <div className="rounded-xl bg-surface-sunken p-3">
          <div className="flex items-center justify-between text-xs font-semibold text-muted">
            <span>{t('estimate.markupItemsSum')}</span>
            <span className="tabular-nums">{items.length}</span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-sm tabular-nums text-muted">{formatMoney(before)}</span>
            <span className="text-sm text-muted">→</span>
            <span className="text-base font-bold tabular-nums text-primary">{formatMoney(after)}</span>
          </div>
        </div>
        <Button
          fullWidth
          loading={loading}
          disabled={!valid || items.length === 0}
          onClick={() => onConfirm(percent, discount)}
        >
          {t('estimate.markupItemsApply')}
        </Button>
      </div>
    </Modal>
  );
}


/**
 * Mobile summary — a bottom sheet that peeks with just «До сплати» and taps / swipes up to about a
 * third of the screen to show the breakdown (works, materials, загальна знижка, deposit). It replaces
 * the always-on bar that ate the bottom of every list.
 *
 * <p>The peek is LEFT-aligned and the expanded content reserves a tall bottom padding on purpose: the
 * FAB is a separate fixed element (`bottom-20 right-4 z-50`) that floats ABOVE this sheet in that
 * empty right/bottom «dock». So the FAB never covers a number, and — because it is anchored to the
 * viewport, not to the sheet — it does not jump up when the sheet expands.</p>
 */
function MobileSummarySheet({ est }: { est: EstimateResponse }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { guard } = useOnlineGuard();
  const [expanded, setExpanded] = useState(false);
  const dragStartY = useRef<number | null>(null);

  // An estimate of works alone is where the calculator earns its keep — «0 ₴ матеріалів» under a
  // priced works figure is the moment the master notices the half he has not costed yet. Unless we
  // can calculate nothing for these trades, in which case the offer is noise (V129); the probe
  // shares its query key with the editor's, so asking here costs no second request.
  const materialsOffered = useMaterialsAvailability(est.id);
  const noMaterials =
    est.items.some((i) => i.type === 'WORK') && !est.items.some((i) => i.type === 'MATERIAL');

  // The only line that can be negative is a «−% від кошторису»; their sum is the загальна знижка to
  // flag. It is NOT subtracted again — est.total already includes it.
  const discount = est.items.reduce((sum, i) => (i.lineTotal < 0 ? sum + i.lineTotal : sum), 0);
  const hasDiscount = discount < 0;

  const onPointerDown = (e: ReactPointerEvent) => { dragStartY.current = e.clientY; };
  const onPointerUp = (e: ReactPointerEvent) => {
    if (dragStartY.current == null) return;
    const dy = e.clientY - dragStartY.current;
    dragStartY.current = null;
    // A real swipe wins; a small movement falls through to the onClick toggle.
    if (dy < -24) setExpanded(true);
    else if (dy > 24) setExpanded(false);
  };

  return (
    <>
      {/* Scrim while expanded — dims the list and taps to collapse. */}
      {expanded && (
        <button
          type="button"
          aria-label={t('common.close')}
          onClick={() => setExpanded(false)}
          className="fixed inset-0 z-30 bg-ink/40 lg:hidden"
        />
      )}
      {/* `ph-mask`: the phone's summary carries the same figures as the desktop card — the total,
          the breakdown and «Бригаді / Твоя націнка» (reviews P-25, P-44). 95 % of masters are on a
          phone, so this is the copy that actually gets recorded. */}
      <div className="ph-mask fixed inset-x-0 bottom-0 z-40 rounded-t-2xl bg-ink pb-[env(safe-area-inset-bottom)] text-white shadow-card-lg lg:hidden">
        <div onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
          <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-white/25" aria-hidden />
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="flex w-full flex-col items-start px-5 pb-3 pt-1 text-left"
          >
            <span className="text-xs text-white/60">{t('estimate.toPay')}</span>
            <span className="flex items-center gap-2">
              <span data-testid="estimate-total" className="text-2xl font-extrabold tracking-tight">
                {formatMoney(est.total)}
              </span>
              {hasDiscount && !expanded && (
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white/75">
                  {t('estimate.summaryDiscount')} {formatMoney(Math.abs(discount))}
                </span>
              )}
            </span>
          </button>
        </div>

        {/* The big bottom padding IS the FAB dock — content stops well above the floating button. */}
        {expanded && (
          <div className="px-5 pb-[9.5rem]">
            <div className="border-t border-white/10 pt-3">
              <TypeBreakdown items={est.items} type="WORK" subtotal={est.worksSubtotal} label={t('estimate.works')} />
              <TypeBreakdown items={est.items} type="MATERIAL" subtotal={est.materialsSubtotal} label={t('estimate.materials')} />
              <AdjustNote items={est.items} />
              <CrewMarginLine est={est} counts />
              {noMaterials && materialsOffered && (
                <button
                  type="button"
                  onClick={guard(() => void navigate(routes.materials(est.id)))}
                  className="mt-2 min-h-11 w-full rounded-xl bg-white/10 px-3 text-sm font-medium text-white"
                >
                  🧮 {t('estimate.summaryCountMaterials')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

/**
 * A works/materials row in the dark summary (card + sheet), with the estimate-level «% від кошторису»
 * broken out as a small sub-line («Надбавка 12 % +1 776» / «Знижка 5 % −725»). The main figure is the
 * BASE (the type's subtotal minus that adjustment), so base + adjustment reconciles to the subtotal the
 * total is built from — which is exactly what removes the «14 801 vs 16 577» confusion.
 */
/**
 * «Бригаді 60 000 ₴ · Твоя націнка +9 000 ₴» under the total, in the dark summary — on a marked-up
 * copy only, and on nothing else.
 *
 * <p>It is here so the бригадир sees what the copy leaves him BEFORE he sends it, not after the
 * client has signed it. Recomputed on the device ({@link crewMarginOf}) rather than read off the
 * server's figure: the editor is offline-first, and a margin that lags five edits behind the prices
 * on screen is worse than none.</p>
 *
 * <p>White/60 like the rest of the secondary lines here — a difference between two prices, not an
 * earning to celebrate in green.</p>
 */
/** Whether the `lg:` layout is the one on screen — asked once per mount, a resize is not a view. */
function isDesktop(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(min-width: 1024px)').matches;
}

export function CrewMarginLine({ est, counts = false }: {
  est: EstimateResponse;
  /**
   * Whether THIS copy is the one that reports being seen.
   *
   * <p>The line renders twice — once in the desktop `SummaryCard` and once in the phone's
   * `MobileSummarySheet` — and both are mounted at once, each hidden by a `lg:` breakpoint. So
   * `crew_margin_viewed` fired from the desktop card on every phone, which is 95 % of masters
   * (review P-51): the event measured mounting, not seeing. Only the surface that is actually
   * visible sends it.</p>
   */
  counts?: boolean;
}) {
  const { t } = useTranslation();
  // `useMemo` because this walks every line of the estimate and the sheet re-renders on each
  // keystroke of a quantity field.
  const margin = useMemo(() => crewMarginOf(est), [est]);
  // Once per estimate, not once per keystroke: the question is whether he reaches the figure at
  // all, and every edit recomputes it.
  const shown = counts && margin != null;
  useEffect(() => {
    if (shown) track('crew_margin_viewed', { scope: 'editor' });
  }, [shown]);
  if (!margin) return null;
  // `-0 ₴` — what `formatMoney` prints for a margin between −0,5 and 0 — reads as a bug rather than
  // as «нічого». A sign is shown only where there is one.
  const marginShown = Math.abs(margin.margin) < 0.005 ? 0 : margin.margin;
  return (
    <p className="mt-1 text-[11px] text-white/60" data-testid="crew-margin-line">
      {t('economy.crewTotal')} {formatMoney(margin.crewTotal)}
      {' · '}
      {t('economy.crewMargin')} {marginShown > 0 ? '+' : ''}{formatMoney(marginShown)}
    </p>
  );
}

export function TypeBreakdown({ items, type, subtotal, label }: {
  items: EstimateItemResponse[];
  type: 'WORK' | 'MATERIAL';
  subtotal: number;
  label: string;
}) {
  const { t } = useTranslation();
  const totalLines = items.filter(
    (i) => i.type === type && i.unit === 'PERCENT' && (i.percentBaseKind ?? 'MANUAL') === 'TOTAL',
  );
  const adjust = totalLines.reduce((s, i) => s + i.lineTotal, 0);
  // The percent is shown only when there is exactly ONE such line (the case the validation enforces);
  // a legacy estimate with several shows just the summed amount, no single percent.
  const percent = totalLines.length === 1 ? totalLines[0].quantity : null;
  // Lines frozen into a consolidated rollup — always kind=MANUAL now, so the TOTAL breakdown
  // above never sees them, and without this they'd fold silently into the base line with no hint
  // that part of it is a carried-over discount/markup rather than a fresh position. Split by
  // sign rather than netted: the type may carry BOTH a carried-over discount and a carried-over
  // markup (from different source estimates), and a single netted row would hide one against the
  // other — "we already know which is which" is the whole point of naming them separately.
  const frozenLines = items.filter((i) => i.type === type && i.unit === 'PERCENT' && i.baseOriginLabel);
  const frozenMarkup = sumMoney(frozenLines.filter((i) => i.lineTotal > 0).map((i) => i.lineTotal));
  const frozenDiscount = sumMoney(frozenLines.filter((i) => i.lineTotal < 0).map((i) => i.lineTotal));
  const base = roundMoney(subtotal - adjust - frozenMarkup - frozenDiscount);
  return (
    <div className="mb-2.5">
      <div className="flex justify-between text-[13px] text-white/75">
        <span>{label}</span>
        <span>{formatMoney(base)}</span>
      </div>
      {adjust !== 0 && (
        <div className="mt-0.5 flex justify-between pl-3 text-xs text-white/55">
          <span>
            {t(adjust > 0 ? 'estimate.summaryMarkup' : 'estimate.summaryDiscount')}
            {percent != null ? ` ${formatNumber(Math.abs(percent), 2)}%` : ''}
          </span>
          <span>{adjust > 0 ? `+${formatMoney(adjust)}` : formatMoney(adjust)}</span>
        </div>
      )}
      {frozenDiscount !== 0 && (
        <div className="mt-0.5 flex justify-between pl-3 text-xs text-white/55">
          <span>{t('estimate.summaryFrozenDiscount')}</span>
          <span>{formatMoney(frozenDiscount)}</span>
        </div>
      )}
      {frozenMarkup !== 0 && (
        <div className="mt-0.5 flex justify-between pl-3 text-xs text-white/55">
          <span>{t('estimate.summaryFrozenMarkup')}</span>
          <span>{`+${formatMoney(frozenMarkup)}`}</span>
        </div>
      )}
    </div>
  );
}

/**
 * Estimate-wide «Від кошторису» totals, folded across both types (markup ≥ 0, discount ≤ 0).
 * Also folds in FROZEN (consolidated-rollup) percent lines — a plain estimate never has any, so
 * this widening is a no-op there; a consolidated one otherwise showed no recap under «До
 * сплати» at all, since a frozen line is always kind=MANUAL, never TOTAL.
 */
export function adjustTotals(items: EstimateItemResponse[]): { markup: number; discount: number } {
  let markup = 0;
  let discount = 0;
  for (const i of items) {
    const isTotalPercent = i.unit === 'PERCENT' && (i.percentBaseKind ?? 'MANUAL') === 'TOTAL';
    const isFrozenPercent = i.unit === 'PERCENT' && Boolean(i.baseOriginLabel);
    if (isTotalPercent || isFrozenPercent) {
      if (i.lineTotal > 0) markup += i.lineTotal;
      else if (i.lineTotal < 0) discount += i.lineTotal;
    }
  }
  return { markup, discount };
}

/** The small grand-total note under «До сплати»: «Надбавка 1 776 ₴ · Знижка 725 ₴». */
function AdjustNote({ items }: { items: EstimateItemResponse[] }) {
  const { t } = useTranslation();
  const { markup, discount } = adjustTotals(items);
  if (markup <= 0 && discount >= 0) return null;
  const parts = [
    markup > 0 ? `${t('estimate.summaryMarkup')} ${formatMoney(markup)}` : null,
    discount < 0 ? `${t('estimate.summaryDiscount')} ${formatMoney(-discount)}` : null,
  ].filter(Boolean);
  return <div className="text-xs text-white/55">{parts.join(' · ')}</div>;
}

function ClientBanner({ project }: { project: ProjectResponse }) {
  const { t } = useTranslation();
  // `ph-mask`: the client's own name and the object's address, which is the pair the privacy
  // policy promises never leaves the device (review P-25).
  return (
    <div className="ph-mask mb-4 flex items-center gap-3 rounded-card border border-brand-soft-2 bg-gradient-to-br from-brand-soft to-brand-soft-2 p-3.5">
      <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-brand text-sm font-bold text-white">
        {initials(project.clientFullName) || '🏠'}
      </span>
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold text-primary">
          {project.clientFullName ?? t('estimate.noClient')}
        </div>
        {project.address && <div className="truncate text-xs text-ink-2/70">{project.address}</div>}
      </div>
    </div>
  );
}

function SummaryCard({
  est,
  project,
}: {
  est: EstimateResponse;
  project: ProjectResponse | undefined;
}) {
  const { t } = useTranslation();
  // `ph-mask`: the client's name, the object's name and — since the crew-margin round — what the
  // BRIGADE is paid and what the master keeps (reviews P-25, P-44).
  return (
    <div className="ph-mask rounded-card bg-ink p-5 text-white">
      {project && (
        <div className="mb-4 flex items-center gap-2.5 border-b border-white/10 pb-4">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand text-[13px] font-bold">
            {initials(project.clientFullName) || '🏠'}
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">
              {project.clientFullName ?? t('estimate.noClient')}
            </div>
            <div className="truncate text-xs text-white/60">{project.name}</div>
          </div>
        </div>
      )}
      <TypeBreakdown items={est.items} type="WORK" subtotal={est.worksSubtotal} label={t('estimate.works')} />
      <TypeBreakdown items={est.items} type="MATERIAL" subtotal={est.materialsSubtotal} label={t('estimate.materials')} />
      <div className="mt-1 border-t border-white/10 pt-3 text-[13px] font-semibold">{t('estimate.toPay')}</div>
      <div data-testid="estimate-total" className="my-1.5 text-2xl font-extrabold tracking-tight">
        {formatMoney(est.total)}
      </div>
      <AdjustNote items={est.items} />
      {/* The desktop card reports being seen only where it IS the visible copy (review P-72): the
          phone sheet does so on phones, and nothing did on a desktop. */}
      <CrewMarginLine est={est} counts={isDesktop()} />
    </div>
  );
}
