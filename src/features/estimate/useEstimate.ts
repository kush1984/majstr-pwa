import {
  onlineManager, useMutation, useQuery, useQueryClient, type QueryClient,
} from '@tanstack/react-query';
import { estimatesApi } from '@/api/estimates.ts';
import { newUuid } from '@/lib/uuid.ts';
import { markedUpPrice, roundMoney } from '@/lib/decimal.ts';
import { track } from '@/lib/posthog.ts';
import { estimateCreated } from '@/features/analytics/productEvents.ts';
import { isNetworkError, offlineMutate } from '@/lib/outbox/offlineMutation.ts';
import i18n from '@/lib/i18n.ts';
import { toast } from '@/hooks/useToast.ts';
import { enqueue } from '@/lib/outbox/outbox.ts';
import { CATALOG_KEY } from '@/features/catalog/useCatalog.ts';
import { CLIENT_DRIVEN_QUERY, awaitingClientInterval } from '@/lib/clientDrivenQuery.ts';
import { MATERIALS_AVAILABILITY_KEY } from '@/features/materials/useMaterialsAvailability.ts';
import { baseIdsOf } from './percentLine.ts';
import type {
  BatchCatalogItemEntry,
  CatalogItemResponse,
  EstimateCreateRequest,
  EstimateDuplicateRequest,
  EstimateItemFromCatalogRequest,
  EstimateItemRequest,
  EstimateItemResponse,
  EstimateItemsMarkupRequest,
  EstimateItemsOrderRequest,
  EstimateResponse,
  EstimateSummary,
  EstimateUpdateRequest,
} from '@/api/types.ts';

export const ESTIMATE_KEY = ['estimate'] as const;

// The server's HALF_UP, not `Math.round(n * 100) / 100` (review P-39): that ties toward +∞, so a
// NEGATIVE «%» line — a discount, the line this pass exists for — disagreed with the stored amount
// on 5,89 % of cases, and a figure the master read on the estimate is not the one he was billed.
const round2 = roundMoney;

/**
 * The sum of a «% від позицій» line's bases (V221), or null — the line keeps its last amount — when
 * none is named or one is missing: the mirror of `EstimateMath.sumOf`.
 */
function sumOfBases(ids: string[], amountById: Map<string, number>): number | null {
  if (ids.length === 0) return null;
  let sum = 0;
  for (const id of ids) {
    const amount = amountById.get(id);
    if (amount == null) return null;
    sum += amount;
  }
  return round2(sum);
}

/**
 * The three-step pass, mirroring the server's EstimateMath — <b>change the two together</b>.
 *
 * <p>«%» is a share OF something, which turns a flat list of independent multiplications into a
 * small dependency graph. The order below is the design, not an implementation detail:</p>
 *   1. ordinary lines — quantity × price;
 *   2. percentages of a LINE or of a hand-typed sum;
 *   3. percentages of the ESTIMATE («% від кошторису»), each against the subtotal of ITS OWN type
 *      (works or materials) — the split the master sees on the summary card.
 *
 * <p>A percent of a percent is impossible by construction, so there is no graph to walk and no
 * cycle to detect. Every «% від кошторису» of one type shares that type's base — compounding them
 * would make the answer depend on which was entered first. Such a line may be signed: a minus is a
 * discount off that subtotal.</p>
 *
 * <p>This computes for DISPLAY only. `lineTotal` is written by the server and never sent back;
 * offline the master sees the right numbers until the sync re-derives them.</p>
 */
export function recomputeLines(source: EstimateItemResponse[]): EstimateItemResponse[] {
  const items = source.map((i) => ({ ...i }));
  const amountById = new Map<string, number>();

  for (const i of items) {
    if (i.unit !== 'PERCENT') {
      i.lineTotal = round2(i.quantity * i.unitPrice);
      amountById.set(i.id, i.lineTotal);
    }
  }

  const kindOf = (i: EstimateItemResponse) => i.percentBaseKind ?? 'MANUAL';
  const share = (i: EstimateItemResponse, base: number | null) =>
    // A missing base keeps the last computed amount: the master is charging for this line, and
    // zeroing it because its base was deleted would be data loss dressed up as tidiness.
    base == null ? i.lineTotal : round2((base * i.quantity) / 100);

  for (const i of items) {
    if (i.unit !== 'PERCENT' || kindOf(i) === 'TOTAL') continue;
    const base = i.baseDetached
      ? null
      : kindOf(i) === 'MANUAL'
        ? i.unitPrice
        : sumOfBases(baseIdsOf(i), amountById);
    i.lineTotal = share(i, base);
  }

  const baseOfType = (type: 'WORK' | 'MATERIAL') =>
    round2(items
      .filter((i) => !(i.unit === 'PERCENT' && kindOf(i) === 'TOTAL') && i.type === type)
      .reduce((s, i) => s + i.lineTotal, 0));
  const worksBase = baseOfType('WORK');
  const materialsBase = baseOfType('MATERIAL');
  for (const i of items) {
    if (i.unit === 'PERCENT' && kindOf(i) === 'TOTAL') {
      const base = i.baseDetached ? null : (i.type === 'WORK' ? worksBase : materialsBase);
      i.lineTotal = share(i, base);
    }
  }
  return items;
}

/**
 * Recompute the estimate's derived totals after an optimistic item edit — the same arithmetic the
 * server does, so an offline estimate shows correct sums until it syncs (the server stays the
 * source of truth and re-derives on reconnect). Mirrors: line amounts via {@link recomputeLines};
 * works/materials subtotals by type; total = works + materials; balance = total − deposit (clamped).
 */
function recompute(est: EstimateResponse): EstimateResponse {
  const items = recomputeLines(est.items);
  const sum = (t: 'WORK' | 'MATERIAL') =>
    round2(items.filter((i) => i.type === t).reduce((s, i) => s + i.lineTotal, 0));
  const worksSubtotal = sum('WORK');
  const materialsSubtotal = sum('MATERIAL');
  const total = round2(worksSubtotal + materialsSubtotal);
  const balance = Math.max(0, round2(total - (est.depositAmount ?? 0)));
  return { ...est, items, worksSubtotal, materialsSubtotal, total, balance };
}

/** The cached lines of one estimate, or null when nothing is cached yet. */
function cachedItems(qc: QueryClient, estimateId: string): EstimateItemResponse[] | null {
  return qc.getQueryData<EstimateResponse>([...ESTIMATE_KEY, estimateId])?.items ?? null;
}

/**
 * Stop the fetches an optimistic patch is about to overwrite (review P-31).
 *
 * <p>A GET already in flight resolves AFTER the patch and writes server state — which does not yet
 * contain the queued op — straight over it. The line the master just typed vanishes for as long as
 * that request takes, and in a basement that is the feature failing in front of him. Handed to
 * `offlineMutate` as its `cancel`, so it runs immediately before the patch on the queued path.</p>
 */
const cancelEstimate = (qc: QueryClient, estimateId: string) => () =>
  qc.cancelQueries({ queryKey: [...ESTIMATE_KEY, estimateId] });

/** Apply a change to the cached estimate detail (if present) and re-derive totals. */
function patchEstimate(qc: QueryClient, estimateId: string, edit: (items: EstimateItemResponse[]) => EstimateItemResponse[]): void {
  qc.setQueryData<EstimateResponse>([...ESTIMATE_KEY, estimateId], (old) =>
    old ? recompute({ ...old, items: edit(old.items) }) : old);
}

/** Estimates already told about in this session — the hint is said once, not on every edit. */
const toldSentChange = new Set<string>();

/**
 * After a line of a SENT estimate changes: the client reads the change at the same link (B-86 keeps
 * him from signing the old figures), so there is nothing to re-send and nothing to be afraid of.
 * Without saying so, masters re-sent the link or avoided editing at all.
 *
 * <p>Read off the cached estimate, so every door that changes a line — the form, the catalog,
 * delete, markup, reorder, dictation, a receipt — calls this one function. DRAFT and SIGNED say
 * nothing. Offline the change waits in the queue, so that text does not promise it is live.</p>
 */
export function noticeSentChange(qc: QueryClient, estimateId: string): void {
  const est = qc.getQueryData<EstimateResponse>([...ESTIMATE_KEY, estimateId]);
  if (est?.status !== 'SENT' || toldSentChange.has(estimateId)) return;
  toldSentChange.add(estimateId);
  toast.info(i18n.t(onlineManager.isOnline() ? 'estimate.sentChangeLive' : 'estimate.sentChangeQueued'));
}

/** Tests only: a fresh session. */
export function resetSentChangeNotice(): void {
  toldSentChange.clear();
}

export function useEstimate(id: string) {
  return useQuery({
    ...CLIENT_DRIVEN_QUERY,
    queryKey: [...ESTIMATE_KEY, id],
    queryFn: () => estimatesApi.get(id),
    enabled: Boolean(id),
    // The client may be signing right now — see awaitingClientInterval.
    refetchInterval: (query) => awaitingClientInterval(query.state.data?.status),
  });
}

/**
 * The FULL set of screens an estimate change affects. Exported so every writer uses the
 * same one: the receipt import used to invalidate only the estimate itself, so appending a
 * ₴5 000 receipt left the object list, the dashboard and the economy showing the old total
 * until they happened to refetch.
 */
export function useInvalidateEstimate(estimateId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: [...ESTIMATE_KEY, estimateId] });
    // The object screen's estimate list shows the NAME — without this a rename
    // stays stale until a manual refresh (the summaries live under their own key).
    void qc.invalidateQueries({ queryKey: ['project-estimates'] });
    // project cards + dashboard show estimate-derived sums/status.
    void qc.invalidateQueries({ queryKey: ['projects'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
    // object economy is derived from estimate totals + deposits — refresh it too
    // (deposit or item edits must recompute contracted / received / cash live).
    void qc.invalidateQueries({ queryKey: ['object-economy'] });
    // Whether «Матеріали» is offered depends on WHICH positions the estimate holds, so adding or
    // removing one can change the answer. Nothing invalidated this before: a «no» cached while the
    // estimate was still empty outlived every line the master then added, and the button stayed
    // away until the page was left and reopened a minute later.
    void qc.invalidateQueries({ queryKey: MATERIALS_AVAILABILITY_KEY(estimateId) });
    // What an act may still close is Σ over this estimate's positions, so an edited quantity or a
    // deleted line moves «виконано раніше» and the per-line cap in an open act editor too.
    void qc.invalidateQueries({ queryKey: ['act-progress'] });
  };
}

/**
 * Create an estimate on a project — offline-first. A client-generated UUID lets it open instantly
 * (empty, DRAFT) and the create ride the outbox (idempotent via the id header), depending on the
 * project so it never lands before the object exists. The FREE per-project estimate cap is gated
 * client-side (`isAtLimit` off the cached list) — that works offline too.
 */
export function useCreateEstimate() {
  const qc = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: ({ projectId, req }: { projectId: string; req: EstimateCreateRequest }): Promise<EstimateResponse> => {
      const id = newUuid();
      const now = new Date().toISOString();
      const optimistic: EstimateResponse = {
        id, projectId, name: req.name ?? null, status: 'DRAFT',
        validUntil: req.validUntil ?? null, notes: req.notes ?? null,
        createdAt: now, updatedAt: now, items: [],
        worksSubtotal: 0, materialsSubtotal: 0, total: 0, depositAmount: null, balance: 0,
      };
      return offlineMutate<EstimateResponse>({
        entity: 'estimate', entityId: id, type: 'create',
        payload: { projectId, req }, deps: [projectId],
        online: () => estimatesApi.createForProject(projectId, req, id),
        // Both keys this patch writes, not just the detail.
        cancel: () => Promise.all([
          qc.cancelQueries({ queryKey: [...ESTIMATE_KEY, id] }),
          qc.cancelQueries({ queryKey: ['project-estimates', projectId] }),
        ]),
        onOnlineSuccess: () => {
          estimateCreated(qc);
          void qc.invalidateQueries({ queryKey: ['project-estimates', projectId] });
          void qc.invalidateQueries({ queryKey: ['projects'] });
        },
        optimistic: () => {
          // The other half of this event lives in `useApplyTemplate` — an estimate is born either
          // empty here or composed from bundles there, and both are «створив кошторис».
          track('estimate_created', { itemCount: 0, fromTemplate: false });
          // Offline: the moment he acts; the outbox replay pushes nothing again.
          estimateCreated(qc);
          qc.setQueryData<EstimateResponse>([...ESTIMATE_KEY, id], optimistic);
          const summary: EstimateSummary = {
            id, projectId, name: optimistic.name, status: 'DRAFT',
            validUntil: optimistic.validUntil, createdAt: now, updatedAt: now, countInEconomy: false,
          };
          qc.setQueryData<EstimateSummary[]>(['project-estimates', projectId], (old) => [summary, ...(old ?? [])]);
          return optimistic;
        },
      });
    },
  });
}

export function useAddItem(estimateId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidateEstimate(estimateId);
  return useMutation({
    onSuccess: () => noticeSentChange(qc, estimateId),
    networkMode: 'always', // run offline (default 'online' pauses it) so offlineMutate can queue
    mutationFn: (req: EstimateItemRequest): Promise<EstimateItemResponse> => {
      const id = newUuid();
      return offlineMutate<EstimateItemResponse>({
        entity: 'estimateItem', entityId: id, type: 'create',
        payload: { estimateId, req }, deps: [estimateId],
        online: () => estimatesApi.addItem(estimateId, req, id),
        cancel: cancelEstimate(qc, estimateId),
        onOnlineSuccess: invalidate,
        optimistic: () => {
          const item: EstimateItemResponse = {
            id, type: req.type, name: req.name, category: req.category ?? null,
            unit: req.unit, quantity: req.quantity, unitPrice: req.unitPrice,
            lineTotal: round2(req.quantity * req.unitPrice),
            sortOrder: req.sortOrder ?? 0, measurementRefs: req.measurementRefs ?? [],
            quantityManual: req.quantityManual ?? false,
            // Carried through so the optimistic row is computed by the same rules the server uses;
            // the real amount arrives with the reply and replaces this one.
            percentBaseKind: req.percentBaseKind ?? null,
            percentBaseItemId: req.percentBaseItemIds?.[0] ?? req.percentBaseItemId ?? null,
            percentBaseItemIds: req.percentBaseItemIds ?? (req.percentBaseItemId ? [req.percentBaseItemId] : []),
            baseDetached: false,
            baseOriginLabel: null,
            closedByActs: null,
            note: req.note?.trim() || null,
            noteVisible: req.noteVisible ?? true,
            room: req.room?.trim() || null,
          };
          patchEstimate(qc, estimateId, (items) => [...items, item]);
          return item;
        },
      });
    },
  });
}

/**
 * Add a line copied from a catalog position — offline-capable.
 *
 * Picking from the catalog is how estimates actually get built; typing every line by hand on
 * a phone is not a real alternative, so "make estimates offline" was only half true while this
 * needed a signal. It replays through the from-catalog endpoint rather than the plain item add,
 * because a catalog position may legally cost 0 while the validated add form demands ≥ 0.01 —
 * routing through it would queue such lines happily and reject them on replay.
 */
export function useAddItemFromCatalog(estimateId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidateEstimate(estimateId);
  return useMutation({
    onSuccess: () => noticeSentChange(qc, estimateId),
    networkMode: 'always',
    mutationFn: (args: { catalogItemId: string; req: EstimateItemFromCatalogRequest }) => {
      const id = newUuid();
      return offlineMutate<void>({
        entity: 'estimateItemFromCatalog', entityId: id, type: 'create',
        payload: { estimateId, catalogItemId: args.catalogItemId, req: args.req },
        deps: [estimateId],
        online: async () => {
          await estimatesApi.addItemFromCatalog(estimateId, args.catalogItemId, args.req, id);
        },
        cancel: cancelEstimate(qc, estimateId),
        onOnlineSuccess: invalidate,
        optimistic: () => patchEstimateWithCatalogLines(qc, estimateId, [
          {
            id, catalogItemId: args.catalogItemId, quantity: args.req.quantity, sortOrder: args.req.sortOrder,
            room: args.req.room,
          },
        ]),
      });
    },
  });
}

/**
 * Add several catalog positions at once (multi-select picker).
 *
 * Stays ONE outbox op carrying the whole selection, not N — so online it is still a single
 * round trip, and offline the master's "add these six" replays as one unit. Each entry carries
 * its own client id, so a partially-applied batch resumes per line instead of duplicating
 * everything that already landed.
 */
export function useAddItemsFromCatalogBatch(estimateId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidateEstimate(estimateId);
  return useMutation({
    onSuccess: () => noticeSentChange(qc, estimateId),
    networkMode: 'always',
    mutationFn: (items: BatchCatalogItemEntry[]) => {
      const withIds = items.map((e) => ({ ...e, id: e.id ?? newUuid() }));
      return offlineMutate<void>({
        entity: 'estimateItemsFromCatalogBatch', entityId: withIds[0].id, type: 'create',
        payload: { estimateId, items: withIds },
        // The catalog positions too: one created from a search moments ago may still be queued,
        // and a line naming it must not reach the server first (a dep not in the queue is no wait).
        deps: [estimateId, ...withIds.map((e) => e.catalogItemId)],
        online: async () => { await estimatesApi.addItemsFromCatalogBatch(estimateId, withIds); },
        cancel: cancelEstimate(qc, estimateId),
        onOnlineSuccess: invalidate,
        optimistic: () => patchEstimateWithCatalogLines(qc, estimateId, withIds),
      });
    },
  });
}

/**
 * Optimistically append catalog lines to the cached estimate.
 *
 * The name/unit/type/price are resolved from the CACHED catalog — the same copy the server
 * performs — so the master sees real lines offline rather than placeholders. The server still
 * does the authoritative copy on replay; if the cached catalog were stale, its version wins.
 */
function patchEstimateWithCatalogLines(
  qc: QueryClient,
  estimateId: string,
  entries: (BatchCatalogItemEntry & { id: string })[],
): void {
  const catalog = qc.getQueryData<CatalogItemResponse[]>([...CATALOG_KEY, 'list', 'all']) ?? [];
  patchEstimate(qc, estimateId, (items) => {
    const lines = entries.flatMap<EstimateItemResponse>((e) => {
      const src = catalog.find((c) => c.id === e.catalogItemId);
      // Not in the cached catalog (never prefetched, or added on another device) — skip the
      // preview rather than invent a line; the server still adds it correctly on replay.
      if (!src) return [];
      // A «%» position comes in empty, as the server adds it: no percentage, no base chosen yet.
      const percent = src.unit === 'PERCENT';
      return [{
        id: e.id,
        type: src.type,
        name: src.name,
        // The row's own trade and folder, as the server files it: every trade holds its own rows.
        category: src.category,
        trade: src.trade,
        unit: src.unit,
        quantity: percent ? 0 : e.quantity,
        unitPrice: percent ? 0 : src.defaultPrice,
        // The position's comment rides along, as the server copies it (V207).
        note: src.note ?? null,
        noteVisible: true,
        room: e.room?.trim() || null,
        lineTotal: 0, // patchEstimate re-derives every lineTotal and the subtotals
        sortOrder: e.sortOrder ?? 0,
        measurementRefs: [],
        quantityManual: false,
        percentBaseKind: percent ? 'POSITION' : null,
        percentBaseItemId: null, percentBaseItemIds: [],
        baseDetached: false, baseOriginLabel: null, closedByActs: null,
      }];
    });
    return [...items, ...lines];
  });
}

export function useUpdateItem(estimateId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidateEstimate(estimateId);
  const key = [...ESTIMATE_KEY, estimateId];
  const apply = (itemId: string, req: EstimateItemRequest) => {
    patchEstimate(qc, estimateId, (items) => items.map((i) => (i.id === itemId ? {
      ...i, type: req.type, name: req.name, category: req.category ?? null,
      unit: req.unit, quantity: req.quantity, unitPrice: req.unitPrice,
      measurementRefs: req.measurementRefs ?? i.measurementRefs,
      quantityManual: req.quantityManual ?? i.quantityManual,
      // Absent = untouched, exactly as the server reads it (V206).
      note: req.note === undefined ? i.note : (req.note.trim() || null),
      // A comment he wrote replaces the library's hint for good (V208).
      description: req.note === undefined ? i.description : null,
      noteVisible: req.noteVisible ?? i.noteVisible,
      // Absent = stays in its room, '' = out of every room — as the server reads it (V232).
      room: req.room === undefined ? i.room : (req.room.trim() || null),
    } : i)));
  };
  const mutationKey = ['estimate-item-update', estimateId];
  // A refetch while a NEXT cell's save is still in the air would bring back its old figure for a
  // moment; the last save in a run refetches for all of them.
  const settle = () => {
    if (qc.isMutating({ mutationKey }) <= 1) invalidate();
  };
  return useMutation({
    mutationKey,
    // ONLINE too: the row shows the typed figure at once, not after the PUT and the refetch that
    // follows it (2-3 s of the old number after a click away from an inline cell).
    onMutate: async ({ itemId, req }: { itemId: string; req: EstimateItemRequest }) => {
      await cancelEstimate(qc, estimateId)();
      const before = qc.getQueryData<EstimateResponse>(key);
      apply(itemId, req);
      return { before };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.before) qc.setQueryData(key, ctx.before);
      invalidate();
    },
    onSuccess: () => noticeSentChange(qc, estimateId),
    networkMode: 'always',
    mutationFn: ({ itemId, req }: { itemId: string; req: EstimateItemRequest }): Promise<void> => {
      return offlineMutate<void>({
        entity: 'estimateItem', entityId: itemId, type: 'update',
        payload: { estimateId, req }, deps: [estimateId],
        online: async () => { await estimatesApi.updateItem(estimateId, itemId, req); },
        cancel: cancelEstimate(qc, estimateId),
        onOnlineSuccess: settle,
        optimistic: () => apply(itemId, req),
      });
    },
  });
}

/**
 * Persist the arrangement a drag produced: the caller passes the lines in their new order, each
 * already carrying the category (section) it now belongs to, and this states that whole arrangement
 * to the server.
 *
 * `coalesce` because dragging four times offline means the master wants the fourth arrangement —
 * every request overwrites the whole order anyway, so replaying the abandoned three would only cost
 * round trips to reach where the last one already points.
 */
export function useReorderItems(estimateId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidateEstimate(estimateId);
  return useMutation({
    onSuccess: () => noticeSentChange(qc, estimateId),
    networkMode: 'always',
    mutationFn: (arranged: EstimateItemResponse[]): Promise<void> => {
      const req: EstimateItemsOrderRequest = {
        // The room rides along too (V232): a line moved to another room is the same one request.
        // '' = out of every room; every line states its own, so nothing is left to guess.
        items: arranged.map((i) => ({ id: i.id, category: i.category, room: i.room ?? '' })),
      };
      return offlineMutate<void>({
        entity: 'estimateItemOrder', entityId: estimateId, type: 'update',
        payload: { req }, deps: [estimateId], coalesce: true,
        online: async () => { await estimatesApi.reorderItems(estimateId, req); },
        cancel: cancelEstimate(qc, estimateId),
        onOnlineSuccess: invalidate,
        // sortOrder is renumbered from the position so the cached estimate re-groups into the same
        // sections the master just dragged — grouping reads sortOrder, not the array order.
        optimistic: () => {
          patchEstimate(qc, estimateId, () => arranged.map((i, idx) => ({ ...i, sortOrder: idx })));
        },
      });
    },
  });
}

export function useRemoveItem(estimateId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidateEstimate(estimateId);
  return useMutation({
    onSuccess: () => noticeSentChange(qc, estimateId),
    networkMode: 'always',
    mutationFn: (itemId: string): Promise<void> => {
      return offlineMutate<void>({
        entity: 'estimateItem', entityId: itemId, type: 'delete',
        payload: { estimateId }, deps: [estimateId],
        online: async () => { await estimatesApi.removeItem(estimateId, itemId); },
        cancel: cancelEstimate(qc, estimateId),
        onOnlineSuccess: invalidate,
        optimistic: () => {
          patchEstimate(qc, estimateId, (items) => items.filter((i) => i.id !== itemId));
        },
      });
    },
  });
}

/**
 * Delete several lines at once — the answer to «створив зі шаблону 167 позицій, треба 37 видалити».
 *
 * ONE outbox op for the whole selection, not one per line: the master watched the trim finish on
 * screen, and a replay that stops half-way would leave him an estimate he has already stopped
 * checking. Offline-capable — trimming a template down is exactly what happens on site.
 */
export function useDeleteItems(estimateId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidateEstimate(estimateId);
  return useMutation({
    onSuccess: () => noticeSentChange(qc, estimateId),
    networkMode: 'always',
    mutationFn: (itemIds: string[]): Promise<void> => {
      return offlineMutate<void>({
        entity: 'estimateItemsBulkDelete', entityId: estimateId, type: 'delete',
        payload: { itemIds }, deps: [estimateId],
        online: async () => { await estimatesApi.deleteItems(estimateId, itemIds); },
        cancel: cancelEstimate(qc, estimateId),
        onOnlineSuccess: invalidate,
        optimistic: () => {
          const gone = new Set(itemIds);
          patchEstimate(qc, estimateId, (items) => items.filter((i) => !gone.has(i.id)));
        },
      });
    },
  });
}

/**
 * Raise (or lower) the price of the chosen lines IN this estimate — «Націнка на вибрані позиції».
 *
 * The everyday sibling of {@link useDuplicateEstimate}: same formula, no copy. «Деколи роботи при
 * малих обʼємах чи на висоті мають коштувати більше» — and the alternative is opening eight
 * positions and re-typing eight prices.
 *
 * <b>Offline-capable, unlike the duplicate</b>, and the difference is the whole reason this is
 * cheap: a duplicate has to flip the source out of the economy and stamp provenance, which a device
 * cannot compose. This just edits prices the master already owns. The optimistic patch rounds the
 * same way the server does — `markedUpPrice`, scale 2 HALF_UP with a kopeck floor since review B-47,
 * NOT the whole hryvnia this comment used to claim — and `patchEstimate` re-runs the percent pass,
 * so a «% від кошторису» line lifts on screen exactly as it will on the server.
 */
export function useMarkUpItems(estimateId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidateEstimate(estimateId);
  return useMutation({
    onSuccess: () => noticeSentChange(qc, estimateId),
    networkMode: 'always',
    mutationFn: async (req: EstimateItemsMarkupRequest): Promise<void> => {
      const factor = 1 + (req.discount ? -req.percent : req.percent) / 100;
      const picked = new Set(req.itemIds);
      // PERCENT lines are skipped for the same reason the server skips them: they are a share of a
      // base that is itself moving, so `recomputeLines` lifts them already. Marking them up here
      // too would show the master a number the sync then takes back.
      const affected = (cachedItems(qc, estimateId) ?? [])
        .filter((i) => picked.has(i.id) && i.unit !== 'PERCENT');

      // Applied ONCE, before either path: the queued path below must not add the markup a second
      // time to a cache the online attempt has already moved. Cancelled first for the same reason
      // every other patch here is (review P-31) — a GET in flight would land the old prices back.
      await cancelEstimate(qc, estimateId)();
      patchEstimate(qc, estimateId, (items) => items.map((i) => (
        picked.has(i.id) && i.unit !== 'PERCENT'
          ? { ...i, unitPrice: markedUpPrice(i.unitPrice, factor) }
          : i)));

      if (onlineManager.isOnline()) {
        try {
          await estimatesApi.markUpItems(estimateId, req);
          invalidate();
          return;
        } catch (e) {
          if (!isNetworkError(e)) {
            invalidate(); // put the screen back on the server's own prices
            throw e;
          }
        }
      }

      /**
       * Offline, a percentage is queued as the PRICES it produces — one ordinary line update each
       * (review P-41).
       *
       * <p>«+10 %» is not idempotent, and the op that carried it could replay: the server applied
       * it, the answer was lost on a dying link, the op stayed queued, and the next flush applied
       * it again — +21 %, on a sheet the master had already shown a client. A target price is
       * idempotent by construction, replays through an endpoint that already exists, and makes the
       * queue say what it actually means: «this line now costs 57,50 ₴».</p>
       *
       * <p>The figures come from the cache the master is looking at, through the same
       * `markedUpPrice` the server rounds with (scale 2 HALF_UP, B-47), so the two agree to the
       * kopeck. Nothing is queued for a line whose price does not move.</p>
       */
      for (const item of affected) {
        const unitPrice = markedUpPrice(item.unitPrice, factor);
        if (unitPrice === item.unitPrice) continue; // nothing to say about a price that holds
        await enqueue({
          entity: 'estimateItem',
          entityId: item.id,
          type: 'update',
          payload: {
            estimateId,
            req: {
              type: item.type, name: item.name, category: item.category ?? undefined,
              unit: item.unit, quantity: item.quantity, unitPrice,
              percentBaseKind: item.percentBaseKind, percentBaseItemIds: baseIdsOf(item),
              measurementRefs: item.measurementRefs, quantityManual: item.quantityManual,
            } satisfies EstimateItemRequest,
          },
          deps: [estimateId],
        });
      }
    },
  });
}

/**
 * Copy this estimate with a markup on the chosen lines — the foreman's crew price vs client price.
 *
 * <b>Online only, and that is a money decision rather than a shortcut.</b> The server-side copy
 * atomically flips the SOURCE out of the economy (`countInEconomy=false`) and stamps the copy's
 * provenance (`duplicatedFromId`, per-line `sourceUnitPrice`). Composing it on the device through
 * the ordinary "new estimate + N lines" path would do neither: both estimates would count in «За
 * договором» until the master noticed, and the supersede-on-sign banner would never fire. A clear
 * "потрібен інтернет" beats quietly wrong money. (Note: `sourceUnitPrice` is provenance data —
 * the economy itself is the V95 simplified model: profit = contracted − expense journal.)
 */
export function useDuplicateEstimate(estimateId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: EstimateDuplicateRequest) => estimatesApi.duplicate(estimateId, req),
    onSuccess: (created) => {
      // Both estimates changed: the copy is new, and the source just stopped counting in the
      // economy, which the object screen shows.
      void qc.invalidateQueries({ queryKey: ['project-estimates', created.projectId] });
      // `['economy', …]` was never a key this app reads — the economy lives under
      // `['object-economy', …]`, so the panel the comment above describes was never refreshed
      // (review P-48). The object card and the dashboard read the same figures.
      void qc.invalidateQueries({ queryKey: ['object-economy', created.projectId] });
      void qc.invalidateQueries({ queryKey: ['projects'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: [...ESTIMATE_KEY, estimateId] });
    },
  });
}

/**
 * Edit the estimate's own fields — status, name, valid-until, notes. Money moved to
 * `project_payment` (payments-economy-portal iteration) — no deposit field here anymore.
 *
 * Offline-capable: marking an estimate «Надіслано» or naming a variant on site is core work,
 * and it used to go straight to the network and fail. `SIGNED` never reaches here from the UI
 * (the server rejects it — a signature may only come from the portal), so a queued status
 * change is always one the server will accept.
 */
export function useUpdateEstimate(estimateId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidateEstimate(estimateId);
  return useMutation({
    networkMode: 'always', // run offline (the default 'online' PAUSES) so offlineMutate can queue
    mutationFn: (req: EstimateUpdateRequest) =>
      offlineMutate<void>({
        entity: 'estimate', entityId: estimateId, type: 'update', payload: { req },
        deps: [],
        online: async () => { await estimatesApi.update(estimateId, req); },
        // The list as well as the detail — this patch writes a status and a name onto both.
        cancel: () => Promise.all([
          cancelEstimate(qc, estimateId)(),
          qc.cancelQueries({ queryKey: ['project-estimates'] }),
        ]),
        onOnlineSuccess: invalidate,
        optimistic: () => {
          qc.setQueryData<EstimateResponse>([...ESTIMATE_KEY, estimateId], (old) =>
            old ? { ...old, ...req } : old);
          // The object's estimate list shows status + name on each card.
          qc.setQueriesData<EstimateSummary[]>({ queryKey: ['project-estimates'] }, (old) =>
            (old ?? []).map((e) => (e.id === estimateId ? { ...e, status: req.status, name: req.name ?? e.name } : e)));
        },
      }),
  });
}

/** Reopen a SIGNED estimate (owner) → DRAFT, signature cleared. */
export function useReopenEstimate(estimateId: string) {
  const invalidate = useInvalidateEstimate(estimateId);
  return useMutation({
    mutationFn: () => estimatesApi.reopen(estimateId),
    onSuccess: invalidate,
  });
}

/**
 * Delete an estimate. Backend forbids deleting SIGNED (reopen first) and is idempotent, so a
 * replayed delete of an already-gone estimate succeeds instead of blocking the queue.
 *
 * Offline-capable — and not merely for convenience: the FREE cap tells a master who is over
 * the limit to delete something, and while this went straight to the network that instruction
 * was impossible to follow without a signal.
 */
export function useDeleteEstimate(estimateId: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: () =>
      offlineMutate<void>({
        entity: 'estimate', entityId: estimateId, type: 'delete', payload: {},
        deps: [],
        online: async () => { await estimatesApi.remove(estimateId); },
        // The LIST is what this patches; the detail is REMOVED outright, which no in-flight fetch
        // can undo — `removeQueries` cancels it on the way out.
        cancel: () => qc.cancelQueries({ queryKey: ['project-estimates'] }),
        onOnlineSuccess: () => {
          void qc.invalidateQueries({ queryKey: ['projects'] });
          void qc.invalidateQueries({ queryKey: ['dashboard'] });
          void qc.invalidateQueries({ queryKey: ['project-estimates'] });
        },
        optimistic: () => {
          qc.setQueriesData<EstimateSummary[]>({ queryKey: ['project-estimates'] }, (old) =>
            (old ?? []).filter((e) => e.id !== estimateId));
          qc.removeQueries({ queryKey: [...ESTIMATE_KEY, estimateId] });
        },
      }),
  });
}
