import {
  PHOTO_MARKUP_ENTITY, type PhotoMarkupOpPayload, type PhotoMarkupRemoveOpPayload, replayPhotoMarkup,
} from '@/features/photos/markup/offlineMarkup.ts';
import { photoMarkupApi } from '@/api/photoMarkup.ts';
import { PROJECT_PHOTO_ENTITY, type ProjectPhotoOpPayload, replayProjectPhoto } from '@/features/photos/offlinePhotos.ts';
import type { QueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { flushOutbox, initSyncStatus, registerOutboxHandler, releaseBlockedTemplateLines, setOutboxErrorClassifier, shouldRefetchAfterFlush, startOutboxSync } from './outbox.ts';
import { isTemplateLine } from './templateLine.ts';
import { clientsApi } from '@/api/clients.ts';
import { projectsApi } from '@/api/projects.ts';
import { estimatesApi } from '@/api/estimates.ts';
import { measurementsApi } from '@/api/measurements.ts';
import { catalogApi } from '@/api/catalog.ts';
import { estimateTemplatesApi } from '@/api/estimateTemplates.ts';
import { notesApi } from '@/api/notes.ts';
import { tasksApi } from '@/api/tasks.ts';
import { inboxApi } from '@/api/inbox.ts';
import { shoppingApi } from '@/api/shopping.ts';
import { economyApi } from '@/api/economy.ts';
import { paymentsApi } from '@/api/payments.ts';
import { cashApi } from '@/api/cash.ts';
import { actsApi } from '@/api/acts.ts';
import { estimateShareApi, portalApi } from '@/api/portal.ts';
import { PORTAL_SUMMARY_ENTITY } from '@/features/projects/usePortalSummaryPlacement.ts';
import { fromQueuedFile } from './queuedFile.ts';
import { ACT_RECEIPT_ENTITY, type ActReceiptOpPayload } from '@/features/acts/offlineReceipts.ts';
import { TILE_LAYOUT_ENTITY, type TileLayoutOpPayload } from '@/features/materials/useTileLayouts.ts';
import { materialsApi } from '@/api/materials.ts';
import type {
  EstimateItemsOrderRequest,
  BatchCatalogItemEntry, CashEntryKind, CashEntryRequest, CatalogItemRequest, CatalogSyncRequest, ClientRequest,
  EstimateCreateRequest,
  EstimateItemFromCatalogRequest, EstimateItemRequest, EstimateItemsMarkupRequest,
  EstimateUpdateRequest, ExpenseRequest, MeasurementItemRequest, MeasurementRoomRequest,
  NoteRequest, TaskRequest, TaskUpdateRequest, InboxCreateRequest, PaymentReceiptEditRequest, PaymentReceiptRequest,
  ProjectRequest,
  ProjectStatus, ShoppingListItemRequest, ShoppingListItemUpdateRequest,
  TemplateItemRequest, TemplateItemsOrderRequest, Trade,
  PortalSummaryRequest,
} from '@/api/types.ts';

/**
 * Wire the outbox at app startup: register a network handler per entity, then auto-flush on every
 * reconnect (`startOutboxSync`) and reconcile the query cache after a successful sync. Called once
 * from `main.tsx` with the shared QueryClient. As more entities gain offline authoring
 * (objects, estimates, measurements) their handlers are registered here.
 */
export function initOutbox(qc: QueryClient): () => void {
  registerOutboxHandler('client', async (op) => {
    const req = op.payload as ClientRequest;
    if (op.type === 'create') {
      await clientsApi.create(req, op.entityId);
    } else if (op.type === 'update') {
      await clientsApi.update(op.entityId, req);
    } else {
      await clientsApi.remove(op.entityId);
    }
  });

  registerOutboxHandler('project', async (op) => {
    const req = op.payload as ProjectRequest;
    if (op.type === 'create') {
      await projectsApi.create(req, op.entityId);
    } else if (op.type === 'update') {
      await projectsApi.update(op.entityId, req);
    } else {
      await projectsApi.remove(op.entityId);
    }
  });

  // Object status — a SEPARATE handler rather than another branch of 'project'. A queue can
  // outlive an app update, and reshaping the existing 'project' update payload would break any
  // op already sitting in a master's IndexedDB. A new entity name costs nothing and can't.
  registerOutboxHandler('projectStatus', async (op) => {
    const p = op.payload as { status: ProjectStatus };
    await projectsApi.setStatus(op.entityId, p.status);
  });

  // Estimate — entityId is the estimate id; create carries the project id in its payload.
  registerOutboxHandler('estimate', async (op) => {
    if (op.type === 'create') {
      const p = op.payload as { projectId: string; req: EstimateCreateRequest };
      await estimatesApi.createForProject(p.projectId, p.req, op.entityId);
    } else if (op.type === 'update') {
      const p = op.payload as { req: EstimateUpdateRequest };
      await estimatesApi.update(op.entityId, p.req);
    } else {
      await estimatesApi.remove(op.entityId);
    }
  });

  // Estimate line items — the op's entityId is the ITEM id; the estimate id rides the payload.
  registerOutboxHandler('estimateItem', async (op) => {
    const p = op.payload as { estimateId: string; req?: EstimateItemRequest };
    if (op.type === 'create' && isTemplateLine(p.req)) {
      // A bundle line applied offline (quantity 0) — the manual door refuses it, this one is what
      // the online application amounts to (review P0-5).
      await estimatesApi.addTemplateLine(p.estimateId, {
        type: p.req!.type,
        name: p.req!.name,
        category: p.req!.category,
        unit: p.req!.unit,
        unitPrice: p.req!.unitPrice,
        sortOrder: p.req!.sortOrder,
      }, op.entityId);
    } else if (op.type === 'create') {
      await estimatesApi.addItem(p.estimateId, p.req!, op.entityId);
    } else if (op.type === 'update') {
      await estimatesApi.updateItem(p.estimateId, op.entityId, p.req!);
    } else {
      await estimatesApi.removeItem(p.estimateId, op.entityId);
    }
  });

  // Trimming many lines at once. entityId is the ESTIMATE, because the op is about a set of its
  // lines rather than any one of them — and it stays ONE op deliberately: queueing 130 separate
  // deletions would give the replay 130 chances to stop half-way through a trim the master already
  // saw finish on screen.
  //
  // Ids already gone are skipped server-side, so a replay after a partial success is a no-op for
  // what landed and completes the rest.
  registerOutboxHandler('estimateItemsBulkDelete', async (op) => {
    const p = op.payload as { itemIds: string[] };
    await estimatesApi.deleteItems(op.entityId, p.itemIds);
  });

  // A price change on several lines at once. NOTHING ENQUEUES THIS ANY MORE (review P-41): a
  // percentage is not idempotent, and a lost response left the op queued to be applied a SECOND
  // time — +10 % twice is +21 %, on a sheet the master had already shown a client. `useMarkUpItems`
  // now queues the PRICES the percentage produces, one ordinary line update each, which is
  // idempotent by construction. The handler stays because a master's phone may still hold an op
  // written by the build before this one; an entity with no handler is skipped in silence.
  registerOutboxHandler('estimateItemsMarkup', async (op) => {
    const p = op.payload as { req: EstimateItemsMarkupRequest };
    await estimatesApi.markUpItems(op.entityId, p.req);
  });

  // The arrangement of an estimate's lines after a drag. entityId is the ESTIMATE — the op is
  // about the whole list, not one line — and it is queued with `enqueueLatest`, so several drags
  // made offline collapse into the one arrangement the master ended on.
  //
  // deps on the estimate id, so an estimate authored offline is created before anything tries to
  // reorder inside it. Lines created in the same offline session are NOT listed as deps: the
  // server keeps any line an arrangement does not mention (appending it after the rest), so a
  // reorder that lands before its lines do is harmless — they simply arrive already positioned.
  registerOutboxHandler('estimateItemOrder', async (op) => {
    const p = op.payload as { req: EstimateItemsOrderRequest };
    await estimatesApi.reorderItems(op.entityId, p.req);
  });

  // Lines copied from the catalog. Replayed through the FROM-CATALOG endpoint, not the plain
  // item add: a catalog position may legally cost 0 (V27/V29 relaxed the CHECKs for exactly
  // that), while the validated add form demands >= 0.01 — so routing these through `addItem`
  // would queue such lines happily and have the server reject them on replay.
  registerOutboxHandler('estimateItemFromCatalog', async (op) => {
    const p = op.payload as {
      estimateId: string; catalogItemId: string; req: EstimateItemFromCatalogRequest;
    };
    await estimatesApi.addItemFromCatalog(p.estimateId, p.catalogItemId, p.req, op.entityId);
  });

  // A multi-select add stays ONE op carrying the whole selection: online it is still a single
  // round trip, and each entry has its own client id, so a partially-applied batch resumes per
  // line instead of duplicating everything that already landed.
  registerOutboxHandler('estimateItemsFromCatalogBatch', async (op) => {
    const p = op.payload as { estimateId: string; items: BatchCatalogItemEntry[] };
    await estimatesApi.addItemsFromCatalogBatch(p.estimateId, p.items);
  });

  // Measurement rooms — entityId is the ROOM id; the object id rides the payload.
  registerOutboxHandler('measurementRoom', async (op) => {
    const p = op.payload as { objectId: string; req?: MeasurementRoomRequest };
    if (op.type === 'create') {
      await measurementsApi.addRoom(p.objectId, p.req!, op.entityId);
    } else if (op.type === 'update') {
      await measurementsApi.updateRoom(p.objectId, op.entityId, p.req!);
    } else {
      await measurementsApi.deleteRoom(p.objectId, op.entityId);
    }
  });

  // Measurement elements — entityId is the ITEM id; object + room ids ride the payload.
  registerOutboxHandler('measurementItem', async (op) => {
    const p = op.payload as { objectId: string; roomId: string; req?: MeasurementItemRequest };
    if (op.type === 'create') {
      await measurementsApi.addItem(p.objectId, p.roomId, p.req!, op.entityId);
    } else if (op.type === 'update') {
      await measurementsApi.updateItem(p.objectId, p.roomId, op.entityId, p.req!);
    } else {
      await measurementsApi.deleteItem(p.objectId, p.roomId, op.entityId);
    }
  });

  // Object notes — entityId is the NOTE id; the object id rides the payload.
  registerOutboxHandler('note', async (op) => {
    const p = op.payload as { objectId: string; req?: NoteRequest };
    if (op.type === 'create') {
      await notesApi.add(p.objectId, p.req!, op.entityId);
    } else if (op.type === 'update') {
      await notesApi.update(p.objectId, op.entityId, p.req!);
    } else {
      await notesApi.remove(p.objectId, op.entityId);
    }
  });

  // An inbox quick add (majster-bot) written with no signal — entityId is the ENTRY id, so the
  // replay is the same entry and the server parses and files it once.
  registerOutboxHandler('inboxEntry', async (op) => {
    const p = op.payload as { req: InboxCreateRequest };
    await inboxApi.create(p.req, op.entityId);
  });

  // Object tasks (majster-bot) — entityId is the TASK id; the object id rides the payload.
  registerOutboxHandler('task', async (op) => {
    const p = op.payload as { objectId: string; req?: TaskRequest & TaskUpdateRequest };
    if (op.type === 'create') {
      await tasksApi.add(p.objectId, { body: p.req!.body }, op.entityId);
    } else if (op.type === 'update') {
      await tasksApi.update(p.objectId, op.entityId, p.req!);
    } else {
      await tasksApi.remove(p.objectId, op.entityId);
    }
  });

  // The shopping list — entityId is the ROW id; the object id rides the payload. This is the one
  // screen the master uses with no signal at all (a builders' merchant is a basement or a metal
  // shed), so every action here queues, ticking a row included. The create replays under the same
  // X-Entity-Uuid, so a retry can never leave him buying the same material twice.
  registerOutboxHandler('shoppingItem', async (op) => {
    if (op.type === 'create') {
      const p = op.payload as { projectId: string; req: ShoppingListItemRequest };
      await shoppingApi.add(p.projectId, p.req, op.entityId);
    } else if (op.type === 'update') {
      const p = op.payload as { projectId: string; req: ShoppingListItemUpdateRequest };
      await shoppingApi.update(p.projectId, op.entityId, p.req);
    } else {
      const p = op.payload as { projectId: string };
      await shoppingApi.remove(p.projectId, op.entityId);
    }
  });

  // Hiding the bought rows. Its own entity keyed on the OBJECT — the op is about the whole list
  // rather than any one row — and coalesced, since it states an end state and two offline taps
  // mean the same thing as one. It hides, never deletes: a deleted bought row comes back unbought
  // on the next recalculation and the material gets bought twice.
  registerOutboxHandler('shoppingClear', async (op) => {
    await shoppingApi.clearBought(op.entityId);
  });

  // «Мої гроші» (V135). ONE entity for both destinations: the server decides from `projectId`
  // whether the row belongs to an object's journal or to his own book, so a queued entry replays
  // the same way either way. The create replays under its own uuid — a retried van-side entry must
  // not bill the same money twice.
  registerOutboxHandler('cashEntry', async (op) => {
    const p = op.payload as { req?: CashEntryRequest; kind?: CashEntryKind };
    if (op.type === 'create') {
      await cashApi.add(p.req!, op.entityId);
    } else if (op.type === 'update') {
      await cashApi.update(op.entityId, p.req!);
    } else {
      // A DELETE carries no body, so the kind rides the op: an older queued op knew only his own
      // rows, which is exactly what the default means.
      await cashApi.remove(op.entityId, p.kind ?? 'PERSONAL');
    }
  });

  // A stage of the payment plan — which no longer exists on either side. A phone may still hold
  // one queued by an older build, and its endpoints are gone, so the op is DISCARDED: a 404 would
  // block it in the sync sheet, asking the master about a thing no screen shows any more. Without
  // a handler at all it would sit in the queue forever (review P-33). Hyphenated names, because
  // a queue outlives an app update.
  registerOutboxHandler('project-payment', async () => {});

  // Received money — the FACT side (`payment_receipt`, V100). entityId is the RECEIPT id.
  //
  // The create replays under its own X-Entity-Uuid, so a retry can never bill the same money
  // twice.
  registerOutboxHandler('payment-receipt', async (op) => {
    const p = op.payload as {
      objectId: string; req?: PaymentReceiptRequest & PaymentReceiptEditRequest;
    };
    if (op.type === 'create') {
      await paymentsApi.addReceipt(p.objectId, p.req!, op.entityId);
    } else if (op.type === 'update') {
      await paymentsApi.editReceipt(p.objectId, op.entityId, p.req!);
    } else {
      await paymentsApi.removeReceipt(p.objectId, op.entityId);
    }
  });

  // Object expenses (PRO) — entityId is the EXPENSE id; the object id rides the payload.
  // An object expense. NOTHING ENQUEUES THIS ANY MORE: the journal screen went with «Прибуток» on
  // the object, so its three hooks are gone, and the one writer left — the estimate-side receipt
  // import's «зберегти як витрату» — calls `economyApi.addExpense` directly and is online-only.
  // The handler STAYS for the same reason `estimateItemsMarkup` does: a master's phone can still
  // hold an op written by a build that had those hooks, and an entity with no handler is skipped in
  // silence by every flush. `updateExpense`/`deleteExpense` are reachable only from here.
  registerOutboxHandler('expense', async (op) => {
    const p = op.payload as { objectId: string; req?: ExpenseRequest };
    if (op.type === 'create') {
      await economyApi.addExpense(p.objectId, p.req!, op.entityId);
    } else if (op.type === 'update') {
      await economyApi.updateExpense(p.objectId, op.entityId, p.req!);
    } else {
      await economyApi.deleteExpense(p.objectId, op.entityId);
    }
  });

  // Catalog positions — entityId is the item id.
  registerOutboxHandler('catalogItem', async (op) => {
    const req = op.payload as CatalogItemRequest;
    if (op.type === 'create') {
      await catalogApi.create(req, op.entityId);
    } else if (op.type === 'update') {
      await catalogApi.update(op.entityId, req);
    } else {
      await catalogApi.remove(op.entityId);
    }
  });

  // «Оновити каталог» from an estimate's card — entityId is the batch id. Create only: the undo is
  // another sync (the old prices) plus the bulk delete of the positions this one added.
  registerOutboxHandler('catalogSync', async (op) => {
    if (op.type !== 'create') throw new Error(`catalogSync: unsupported op type "${op.type}"`);
    await catalogApi.sync(op.payload as CatalogSyncRequest, op.entityId);
  });

  // Own templates — rename / re-file / delete. Templates are never CREATED offline
  // (save-as-template reads a server-side estimate), so there is no create branch.
  registerOutboxHandler('estimateTemplate', async (op) => {
    if (op.type === 'update') {
      const p = op.payload as
        | { op: 'rename'; name: string; description?: string }
        | { op: 'trade'; trade: Trade | null };
      if (p.op === 'rename') {
        // `description` stays THREE-valued across the queue: absent replays as «leave it as it
        // is». Defaulting it to '' here would clear the paragraph the client reads on every
        // offline rename (V121).
        await estimateTemplatesApi.rename(op.entityId, {
          name: p.name, description: p.description,
        });
      } else {
        await estimateTemplatesApi.setTrade(op.entityId, { trade: p.trade });
      }
    } else if (op.type === 'delete') {
      await estimateTemplatesApi.remove(op.entityId);
    } else {
      // A handler that just falls through RESOLVES, and the engine then deletes the op as
      // synced — the write disappears with no error anywhere. Fail loudly instead: the op gets
      // classified, surfaces in the sync sheet, and the master can see something went wrong.
      throw new Error(`estimateTemplate: unsupported op type "${op.type}"`);
    }
  });

  // Template positions — entityId is the ITEM id; the template id rides the payload.
  registerOutboxHandler('templateItem', async (op) => {
    const p = op.payload as { templateId: string; req?: TemplateItemRequest };
    if (op.type === 'create') {
      await estimateTemplatesApi.addItem(p.templateId, p.req!, op.entityId);
    } else if (op.type === 'update') {
      await estimateTemplatesApi.updateItem(p.templateId, op.entityId, p.req!);
    } else if (op.type === 'delete') {
      await estimateTemplatesApi.removeItem(p.templateId, op.entityId);
    } else {
      throw new Error(`templateItem: unsupported op type "${op.type}"`); // see note above
    }
  });

  // The arrangement of a template's positions after a drag. entityId is the TEMPLATE, and it is
  // queued with `enqueueLatest` — several drags made offline collapse into the one the master
  // ended on. Its own entity rather than an `estimateTemplate` update: coalescing keys on
  // entity+entityId+type, so sharing that entity would let a reorder swallow a queued rename.
  //
  // Positions added in the same offline session are NOT deps: the server keeps any position an
  // arrangement does not mention (appending it after the rest), so an order that lands first is
  // harmless.
  // «Надіслано» after the link left the app (review P1-9) — the share happened offline, or the mark
  // itself hit a blip. Idempotent on the server, so a replay of an already-landed mark is harmless.
  registerOutboxHandler('shareMarkSent', async (op) => {
    const p = op.payload as { scope: 'estimate' | 'object' };
    await (p.scope === 'estimate' ? estimateShareApi.markSent(op.entityId) : portalApi.markSent(op.entityId));
  });

  // Where the client's page shows «Зведення» (V202) — the object's whole choice, idempotent.
  registerOutboxHandler(PORTAL_SUMMARY_ENTITY, async (op) => {
    const p = op.payload as { req: PortalSummaryRequest };
    await portalApi.setSummaryAtBottom(op.entityId, p.req);
  });

  registerOutboxHandler('templateItemOrder', async (op) => {
    const p = op.payload as { req: TemplateItemsOrderRequest };
    await estimateTemplatesApi.reorderItems(op.entityId, p.req);
  });

  // A tiling line's layout (V203): its WHOLE state, so a PUT is idempotent on replay; a null `req`
  // is the delete, which is idempotent on the server too.
  registerOutboxHandler(TILE_LAYOUT_ENTITY, async (op) => {
    const p = op.payload as TileLayoutOpPayload;
    if (op.type === 'delete' || p.req === null) {
      await materialsApi.deleteTileLayout(p.estimateId, op.entityId);
    } else {
      await materialsApi.saveTileLayout(p.estimateId, op.entityId, p.req);
    }
  });

  // An act receipt photographed offline (offline-act-receipts). CREATE only, and deliberately so:
  // the master photographs the paper and types the amount and the date, nothing is read for him
  // and nothing is re-read later. The photo rides the payload as BYTES (see queuedFile.ts).
  //
  // Replaying with the op's entityId as X-Entity-Uuid is what makes a retry safe: a receipt that
  // already landed comes back as the existing row instead of duplicating money in the act AND in
  // the ADDENDUM estimate its receipts roll into on signing.
  //
  // The gallery copy needs no second op — `saveToPhotos` rides this same request, and the backend
  // makes that copy in a REQUIRES_NEW transaction it swallows failures from, so it can never cost
  // the master the receipt itself.
  registerOutboxHandler(ACT_RECEIPT_ENTITY, async (op) => {
    const p = op.payload as ActReceiptOpPayload;
    if (op.type !== 'create') {
      // Editing or deleting a receipt that has not synced yet is done in the QUEUE
      // (patchPendingCreate / dropPendingCreate), never as an op of its own — there is no server
      // row to address. Reaching here means a build changed that; fail loudly. See note above.
      throw new Error(`actReceipt: unsupported op type "${op.type}"`);
    }
    await actsApi.addReceipt(p.actId, {
      id: op.entityId,
      label: p.label,
      amount: p.amount,
      issuedAt: p.issuedAt,
      saveToPhotos: p.saveToPhotos,
      // Decoded on the phone while the paper was in his hand — the create is the only call a
      // queued receipt ever makes, so the identity either rides it or is lost (review P-32).
      fiscalFn: p.fiscalFn,
      fiscalId: p.fiscalId,
      file: fromQueuedFile(p.file),
    });
  });

  // An object photo taken offline (O6). CREATE only — a queued photo is deleted by dropping its op.
  // Its id is the phone's and the server keeps it (X-Entity-Uuid), so a replay of one that already
  // landed comes back as that photo, and a markup queued for it (same entityId, later seq) waits.
  registerOutboxHandler(PROJECT_PHOTO_ENTITY, async (op) => {
    if (op.type !== 'create') throw new Error(`projectPhoto: unsupported op type "${op.type}"`);
    await replayProjectPhoto(op.entityId, op.payload as ProjectPhotoOpPayload);
  });

  // «Розмітка на фото» (V233): one op per photo, the last save only (enqueueLatest). A PUT that
  // replaces, so a replay that already landed lands the same markup again — no harm.
  // A queued removal is a DELETE (idempotent on the server); whichever is queued replaced the rest.
  registerOutboxHandler(PHOTO_MARKUP_ENTITY, async (op) => {
    if (op.type === 'delete') {
      const p = op.payload as PhotoMarkupRemoveOpPayload;
      await photoMarkupApi.remove(p.projectId, p.photoId);
      return;
    }
    await replayPhotoMarkup(op.payload as PhotoMarkupOpPayload);
  });

  // Classify replay failures: a NETWORK blip / 5xx / 429 retries; a permanent 4xx blocks the op for
  // a user decision — a 403 with a *_LIMIT_REACHED code means "over the FREE limit → offer PRO".
  setOutboxErrorClassifier((e) => {
    if (axios.isAxiosError(e) && e.response) {
      const s = e.response.status;
      // 401 is an AUTH problem, not a rejected write: the interceptor already tried a refresh, so
      // the session is gone. Keep the op queued, and at no cost to its attempts — telling the master
      // "pay or delete your work" over an expired token would be a lie (and could cost them real data).
      if (s === 401) return 'auth';
      if (s === 403) {
        const code = (e.response.data as { code?: string } | undefined)?.code ?? '';
        // A view-only object (iteration-read-only-objects) is the same decision as a cap — PRO, or
        // drop the change; retrying it eight times would only end in «stuck».
        if (code.includes('LIMIT') || code === 'OBJECT_READ_ONLY') return 'limit';
        // The admin switched a beta off (photo markup): retrying eight times cannot change that —
        // it is refused at once and shown in the sync sheet.
        if (code === 'BETA_NOT_ENABLED') return 'other';
        return 'retry';
      }
      if (s >= 400 && s < 500 && s !== 408 && s !== 429) {
        const code = (e.response.data as { code?: string } | undefined)?.code ?? '';
        return code.includes('LIMIT') ? 'limit' : 'other';
      }
      return 'retry'; // 5xx and the rest — worth another go
    }
    // A network blip has no response but IS an axios error; anything else here is our own bug
    // (a malformed payload from an older build hitting `p.req!`, a missing handler branch).
    // Retrying can't fix code, and pretending it might burned all 8 attempts before the op
    // finally showed up as "stuck" — surface it immediately instead.
    if (axios.isAxiosError(e)) return 'retry';
    return 'other';
  });

  initSyncStatus(); // publish the queued-op count (leftovers from a prior offline session)
  // Bundle lines an older build left blocked (review P0-5) can land now — release them and go.
  void releaseBlockedTemplateLines().then((n) => { if (n > 0) void flushOutbox(); });
  // On reconnect, replay the queue; refetch when the flush landed or was refused AND nothing that
  // can still land is left (`shouldRefetchAfterFlush`). A refusal must send the screen back to the
  // server's own figures, with the sync sheet explaining why (review P-47); a merely failing op
  // must not, or its optimistic row vanishes on every retry (review P-54).
  return startOutboxSync((r) => {
    if (shouldRefetchAfterFlush(r)) void qc.invalidateQueries();
  });
}
