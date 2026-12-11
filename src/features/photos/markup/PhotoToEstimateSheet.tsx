import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { estimatesApi } from '@/api/estimates.ts';
import { toAppError } from '@/api/errors.ts';
import type { BatchCatalogItemEntry, CatalogItemResponse, EstimateSummary } from '@/api/types.ts';
import { Button } from '@/components/Button.tsx';
import { Modal, ModalFooter } from '@/components/Modal.tsx';
import { useVisibleCatalog } from '@/features/catalog/useCatalog.ts';
import { useAddItemsFromCatalogBatch, useCreateEstimate, useEstimate, useUpdateItem } from '@/features/estimate/useEstimate.ts';
import { itemRequest } from '@/features/estimate/inlineItem.ts';
import { isAtLimit, objectCaps, usePlanLimits } from '@/features/plan/usePlanLimits.ts';
import { useProject } from '@/features/projects/useProjects.ts';
import { toast } from '@/hooks/useToast.ts';
import { routes } from '@/lib/config.ts';
import { formatMoney } from '@/lib/format.ts';
import { track } from '@/lib/posthog.ts';
import { cn } from '@/lib/cn.ts';
import type { MarkupLayer } from './markupModel.ts';
import { addTakenQuantities, takenQuantities } from './markupTaken.ts';
import { handOffHighlight } from '@/features/estimate/pendingHighlight.ts';
import { newUuid } from '@/lib/uuid.ts';
import {
  type PhotoQuantity,
  type PlannedMerge,
  type Suggestion,
  candidates,
  photoQuantities,
  pickList,
  planAdd,
  rememberChoices,
  rememberedChoices,
  suggest,
} from './toEstimate.ts';

/**
 * «В кошторис з фото» — what the photo counts, as lines of one of the object's open estimates. Each
 * row: a tick, the quantity (his to change), a position from HIS catalog (his price). Nothing is
 * added until «Додати»; the lines then go through the same batch add as the catalog picker, so they
 * work offline and land like any other line.
 *
 * <p>No open estimate is no dead end: he marked the photo up to price it, so the sheet creates one
 * and adds into it in the same tap — within the same caps as the object screen.</p>
 */

/** Lines may be added to an estimate the client has not signed or turned down. */
const isOpen = (e: EstimateSummary) => e.status === 'DRAFT' || e.status === 'SENT';
/** Drafts first — a line added to a SENT one reaches the client, so it is never the default when a draft exists. */
const draftsFirst = (a: EstimateSummary, b: EstimateSummary) =>
  Number(a.status !== 'DRAFT') - Number(b.status !== 'DRAFT') || b.updatedAt.localeCompare(a.updatedAt);

export function PhotoToEstimateSheet({ open, projectId, photoId, layer, onClose, onAdded }: {
  open: boolean;
  projectId: string;
  /** What this photo already gave is remembered under it — the sheet offers only what is new. */
  photoId?: string;
  layer: MarkupLayer;
  onClose: () => void;
  /** The lines were added (or queued) — the «Що далі» list ticks this step. */
  onAdded?: () => void;
}) {
  const { t } = useTranslation();
  const estimates = useQuery({
    queryKey: ['project-estimates', projectId],
    queryFn: () => estimatesApi.listForProject(projectId),
    enabled: open,
  });
  const project = useProject(projectId);
  const limits = usePlanLimits();
  const openOnes = useMemo(
    () => (estimates.data ?? []).filter(isOpen).sort(draftsFirst),
    [estimates.data],
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const estimateId = chosen && openOnes.some((e) => e.id === chosen) ? chosen : openOnes[0]?.id ?? null;
  const target = openOnes.find((e) => e.id === estimateId);
  const label = (e: EstimateSummary) => `${e.name || t('markup.toEstimate.unnamed')} · ${t(`status.estimate.${e.status}`)}`;
  const allSigned = (estimates.data ?? []).some((e) => e.status === 'SIGNED');
  const kindName = (q: PhotoQuantity) =>
    q.kind === 'point' ? t(`markup.pointTypes.${q.type}`) : t(`markup.routeTypes.${q.type}`);
  // Only what this photo has NOT given yet (owner, 2026-12-09: «якщо додали — то вже додали, показуємо
  // нове»): each kind less what earlier adds took; a kind fully taken is listed once, quietly, below.
  const { quantities, alreadyTaken } = useMemo(() => {
    const taken = photoId ? takenQuantities(photoId) : {};
    const fresh: PhotoQuantity[] = [];
    const done: { q: PhotoQuantity; n: number }[] = [];
    for (const q of photoQuantities(layer)) {
      const was = taken[q.key] ?? 0;
      const rest = Math.round((q.qty - was) * 1000) / 1000;
      if (was > 0 && rest <= 0) done.push({ q, n: was });
      else fresh.push(was > 0 ? { ...q, qty: rest, taken: was } : q);
    }
    return { quantities: fresh, alreadyTaken: done };
  }, [layer, photoId]);

  // The same caps the object screen applies before «Новий кошторис».
  const p = project.data;
  const caps = objectCaps(limits.data, p?.paid);
  const blocked = !estimateId && p
    ? p.readOnly ? t('limits.readOnlyObject', { max: limits.data?.maxProjects ?? 2 })
      : isAtLimit(Math.max(estimates.data?.length ?? 0, p.estimatesCreated ?? 0), caps.maxEstimatesPerProject)
        ? t('limits.estimatesHint', { max: caps.maxEstimatesPerProject })
        : null
    : null;

  return (
    <Modal open={open} onClose={onClose} title={t('markup.toEstimate.title')} size="lg">
      {quantities.length === 0 ? (
        <p className="text-sm text-muted">
          {alreadyTaken.length ? t('markup.toEstimate.allTaken') : t('markup.toEstimate.nothing')}
        </p>
      ) : estimates.isPending ? (
        <p className="text-sm text-muted">{t('common.loading')}</p>
      ) : blocked ? (
        <p className="text-sm text-muted">{blocked}</p>
      ) : (
        <>
          {openOnes.length > 1 && estimateId && (
            <label className="mb-3 block">
              <span className="mb-1 block text-xs font-semibold text-muted">{t('markup.toEstimate.estimate')}</span>
              <select
                value={estimateId}
                onChange={(e) => setChosen(e.target.value)}
                className="min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-[15px]"
              >
                {openOnes.map((e) => (
                  <option key={e.id} value={e.id}>{label(e)}</option>
                ))}
              </select>
            </label>
          )}
          {openOnes.length === 1 && estimateId && (
            <p className="mb-3 text-[13px] text-muted">
              {t('markup.toEstimate.into', { name: label(openOnes[0]) })}
            </p>
          )}
          {target?.status === 'SENT' && (
            <p className="mb-3 text-[13px] font-semibold text-brand">{t('markup.toEstimate.sentWarning')}</p>
          )}
          {!estimateId && (
            <p className="mb-3 text-[13px] text-muted">
              {allSigned ? t('markup.toEstimate.willCreateExtra') : t('markup.toEstimate.willCreate')}
            </p>
          )}
          <Lines
            key={estimateId ?? 'new'}
            projectId={projectId}
            estimateId={estimateId}
            quantities={quantities}
            onAdded={(target, ids, qtyByKey) => {
              if (photoId) addTakenQuantities(photoId, qtyByKey);
              handOffHighlight(target, ids);
            }}
            onDone={() => { onAdded?.(); onClose(); }}
          />
          {alreadyTaken.length > 0 && (
            <p className="mt-3 text-xs text-muted">
              {t('markup.toEstimate.takenBefore', {
                list: alreadyTaken.map(({ q, n }) => `${kindName(q)} ${String(n).replace('.', ',')}`).join(', '),
              })}
            </p>
          )}
        </>
      )}
    </Modal>
  );
}

/** One kind on the photo: its quantity and the positions it becomes — any number of them (owner,
 *  2026-12-09: a socket is «підрозетник» + «штроблення» + «розетка», not one of them). */
type Row = { on: boolean; qty: string; items: CatalogItemResponse[]; why: Suggestion['why'] | null };

const fmtQty = (n: number) => String(n).replace('.', ',');
const toInput = (n: number) => (n > 0 ? String(n).replace('.', ',') : '');
const fromInput = (s: string) => {
  const n = Number(s.replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : null;
};

function Lines({ projectId, estimateId, quantities, onAdded, onDone }: {
  projectId: string;
  /** Null = the object has no open estimate: «Додати» creates one first. */
  estimateId: string | null;
  quantities: PhotoQuantity[];
  /** The lines landed: the estimate, their ids (to glow there), and how much of each kind was taken. */
  onAdded: (estimateId: string, lineIds: string[], qtyByKey: Record<string, number>) => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const catalog = useVisibleCatalog();
  const createEstimate = useCreateEstimate();
  const [edits, setEdits] = useState<Record<string, Partial<Row>>>({});
  const [picking, setPicking] = useState<PhotoQuantity | null>(null);
  const [sending, setSending] = useState<{
    estimateId: string; entries: BatchCatalogItemEntry[]; merges: PlannedMerge[];
    keys: Record<string, string>; qtyByKey: Record<string, number>;
  } | null>(null);
  // What the estimate already holds — a position there grows instead of repeating.
  const current = useEstimate(estimateId ?? '');
  const lines = estimateId ? current.data?.items ?? [] : [];

  // The pre-filled rows follow the catalog as it loads; what he changed by hand sits on top.
  const rows = useMemo(() => {
    const remembered = rememberedChoices();
    const out: Record<string, Row> = {};
    for (const q of quantities) {
      const s = catalog.data ? suggest(q, catalog.data, remembered[q.key]) : null;
      const base: Row = { on: Boolean(s) && q.qty > 0, qty: toInput(q.qty), items: s ? [s.item] : [], why: s?.why ?? null };
      out[q.key] = { ...base, ...edits[q.key] };
    }
    return out;
  }, [quantities, catalog.data, edits]);
  // No one position won: the closest few, one tap each.
  const maybe = useMemo(() => {
    const out: Record<string, CatalogItemResponse[]> = {};
    for (const q of quantities) out[q.key] = catalog.data ? candidates(q, catalog.data) : [];
    return out;
  }, [quantities, catalog.data]);

  const edit = (key: string, patch: Partial<Row>) => setEdits((e) => ({ ...e, [key]: { ...e[key], ...patch } }));
  /** A tap on a position adds it to the kind's list, a second tap takes it off. */
  const toggleItem = (q: PhotoQuantity, item: CatalogItemResponse) => {
    const r = rows[q.key];
    const has = r.items.some((i) => i.id === item.id);
    const items = has ? r.items.filter((i) => i.id !== item.id) : [...r.items, item];
    edit(q.key, { items, why: null, on: items.length > 0 && (q.qty > 0 || fromInput(r.qty) !== null) });
  };
  const ready = quantities.filter((q) => {
    const r = rows[q.key];
    return r.on && r.items.length > 0 && fromInput(r.qty) !== null;
  });
  const plan = planAdd(ready.flatMap((q) => rows[q.key].items.map((item) => ({ item, quantity: fromInput(rows[q.key].qty)! }))), lines);
  const lineCount = plan.adds.length + plan.merges.length;

  const submit = async () => {
    if (!ready.length || sending || createEstimate.isPending) return;
    const entries = plan.adds.map((a) => ({ id: newUuid(), catalogItemId: a.item.id, quantity: a.quantity }));
    // The first position is the one remembered for next time (the choice store holds one per kind).
    const keys = Object.fromEntries(ready.map((q) => [q.key, rows[q.key].items[0].id]));
    const qtyByKey = Object.fromEntries(ready.map((q) => [q.key, fromInput(rows[q.key].qty)!]));
    let target = estimateId;
    if (!target) {
      try {
        target = (await createEstimate.mutateAsync({ projectId, req: {} })).id;
      } catch (err) {
        toast.error(toAppError(err).message || t('markup.toEstimate.failed'));
        return;
      }
    }
    // A brand-new estimate holds nothing to grow.
    setSending({ estimateId: target, entries, merges: target === estimateId ? plan.merges : [], keys, qtyByKey });
  };

  if (picking) {
    return (
      <Picker
        quantity={picking}
        catalog={catalog.data ?? []}
        onPick={(item) => {
          const r = rows[picking.key];
          if (!r.items.some((i) => i.id === item.id)) edit(picking.key, { items: [...r.items, item], why: null, on: true });
          setPicking(null);
        }}
        onBack={() => setPicking(null)}
      />
    );
  }

  const busy = Boolean(sending) || createEstimate.isPending;
  return (
    <>
      {sending && (
        <Send
          estimateId={sending.estimateId}
          entries={sending.entries}
          merges={sending.merges}
          onSent={() => {
            rememberChoices(sending.keys);
            onAdded(sending.estimateId, [...sending.entries.map((e) => e.id ?? ''), ...sending.merges.map((m) => m.line.id)],
              sending.qtyByKey);
            onDone();
          }}
          onFailed={() => setSending(null)}
        />
      )}
      <ul className="space-y-2">
        {quantities.map((q) => {
          const r = rows[q.key];
          const name = q.kind === 'point' ? t(`markup.pointTypes.${q.type}`) : t(`markup.routeTypes.${q.type}`);
          return (
            <li key={q.key} className={cn('rounded-card border border-border p-3', !r.on && 'opacity-70')}>
              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  aria-label={name}
                  checked={r.on}
                  onChange={() => edit(q.key, { on: !r.on })}
                  className="h-6 w-6 flex-shrink-0 accent-[#f97316]"
                />
                <span className="min-w-0 flex-1 text-[15px] font-semibold leading-tight text-primary">{name}</span>
                <input
                  inputMode="decimal"
                  aria-label={t('markup.toEstimate.quantity', { name })}
                  value={r.qty}
                  placeholder="0"
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => edit(q.key, { qty: e.target.value, on: true })}
                  className="h-11 w-20 flex-shrink-0 rounded-lg border border-border bg-surface px-2 text-right text-[16px] tabular-nums"
                />
                <span className="w-9 flex-shrink-0 text-sm text-muted">
                  {r.items[0] ? t(`units.${r.items[0].unit}`) : q.kind === 'point' ? t('units.PIECE') : t('units.M')}
                </span>
              </div>
              {q.taken != null && (
                <p className="mt-1 pl-9 text-xs text-muted">
                  {t('markup.toEstimate.takenPart', { n: String(q.taken).replace('.', ',') })}
                </p>
              )}
              {(q.estimated || q.unknown > 0) && (
                <p className="mt-1 pl-9 text-xs text-muted">
                  {q.estimated && t('markup.toEstimate.estimated')}
                  {q.estimated && q.unknown > 0 && ' · '}
                  {q.unknown > 0 && t('markup.toEstimate.unknown', { count: q.unknown })}
                </p>
              )}
              {r.on && plan.merges.filter((m) => r.items.some((i) => i.id === m.item.id)).map((m) => (
                <p key={m.line.id} className="mt-1 pl-9 text-xs font-semibold text-brand">
                  {t('markup.toEstimate.mergeHint', {
                    have: fmtQty(m.line.quantity), total: fmtQty(m.quantity), unit: t(`units.${m.line.unit}`),
                  })}
                </p>
              ))}
              {/* His picks that are not among the proposals (the picker, a remembered one) — each removable. */}
              {r.items.filter((it) => !maybe[q.key].some((m) => m.id === it.id)).map((it) => (
                <button
                  key={it.id}
                  type="button"
                  aria-pressed
                  onClick={() => toggleItem(q, it)}
                  className="mt-2 flex min-h-11 w-full items-center gap-2 rounded-lg border-2 border-brand bg-brand-soft px-3 text-left text-sm"
                >
                  <span aria-hidden className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border border-brand bg-brand text-white">✓</span>
                  <span className="min-w-0 flex-1 text-primary">{it.name}</span>
                  <span className="flex-shrink-0 tabular-nums text-muted">{formatMoney(it.defaultPrice)}</span>
                </button>
              ))}
              <div className="mt-2 space-y-1.5">
                {maybe[q.key].length > 0 && (
                  <>
                    <p className="text-xs font-semibold text-muted">{t('markup.toEstimate.proposedMany')}</p>
                    {maybe[q.key].map((item) => {
                      const picked = r.items.some((i) => i.id === item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-pressed={picked}
                          onClick={() => toggleItem(q, item)}
                          className={cn('flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm',
                            picked ? 'border-2 border-brand bg-brand-soft' : 'border border-border')}
                        >
                          <span aria-hidden className={cn('flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border',
                            picked ? 'border-brand bg-brand text-white' : 'border-border')}>{picked ? '✓' : ''}</span>
                          <span className="min-w-0 flex-1 text-primary">{item.name}</span>
                          <span className="flex-shrink-0 tabular-nums text-muted">{formatMoney(item.defaultPrice)}</span>
                        </button>
                      );
                    })}
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setPicking(q)}
                  className="flex min-h-11 w-full items-center gap-2 rounded-lg bg-surface-sunken px-3 text-left text-sm"
                >
                  <span className="flex-1 font-semibold text-brand">
                    {r.items.length || maybe[q.key].length ? t('markup.toEstimate.addAnother') : t('markup.toEstimate.pick')}
                  </span>
                  <span aria-hidden className="text-faint">›</span>
                </button>
              </div>
              {r.why === 'byName' && <p className="mt-1 text-xs text-muted">{t('markup.toEstimate.byName')}</p>}
            </li>
          );
        })}
      </ul>
      <ModalFooter>
        <Button fullWidth onClick={() => void submit()} disabled={!ready.length} loading={busy}>
          {!ready.length ? t('markup.toEstimate.addNone')
            : estimateId && plan.merges.length ? t('markup.toEstimate.addMerging')
            : estimateId ? t('markup.toEstimate.add', { count: lineCount })
              : t('markup.toEstimate.createAndAdd', { count: lineCount })}
        </Button>
      </ModalFooter>
    </>
  );
}

/**
 * The batch add, bound to the estimate it goes into — which may have been created a moment ago, so
 * the hook is mounted only once the id exists. Fires once; offline it queues behind that estimate.
 */
function Send({ estimateId, entries, merges, onSent, onFailed }: {
  estimateId: string;
  entries: BatchCatalogItemEntry[];
  /** Lines already in the estimate that take the photo's quantity on top. */
  merges: PlannedMerge[];
  onSent: () => void;
  onFailed: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const add = useAddItemsFromCatalogBatch(estimateId);
  const update = useUpdateItem(estimateId);
  const fired = useRef(false);
  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    // A merge states the line's new total, not «+4»: replayed after an offline spell it lands on the
    // same 10 rather than adding the four again.
    void Promise.all([
      entries.length ? add.mutateAsync(entries) : undefined,
      ...merges.map((m) => update.mutateAsync({ itemId: m.line.id, req: itemRequest(m.line, { quantity: m.quantity }) })),
    ]).then(() => {
      track('markup_to_estimate', { lines: entries.length, merged: merges.length });
      toast.success(merges.length
        ? t('markup.toEstimate.addedMerged', { added: entries.length, merged: merges.length })
        : t('markup.toEstimate.added', { count: entries.length }), {
        ttlMs: 7000,
        action: { label: t('markup.toEstimate.open'), onClick: () => { void navigate(routes.estimate(estimateId)); } },
      });
      onSent();
    }, (err: unknown) => {
      toast.error(toAppError(err).message || t('markup.toEstimate.failed'));
      onFailed();
    });
  }, [add, update, entries, merges, estimateId, navigate, onFailed, onSent, t]);
  return null;
}

function Picker({ quantity, catalog, onPick, onBack }: {
  quantity: PhotoQuantity;
  catalog: CatalogItemResponse[];
  onPick: (item: CatalogItemResponse) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const list = pickList(quantity, catalog, search).slice(0, 80);
  const name = quantity.kind === 'point' ? t(`markup.pointTypes.${quantity.type}`) : t(`markup.routeTypes.${quantity.type}`);
  return (
    <div className="space-y-2">
      <button type="button" onClick={onBack} className="min-h-11 text-sm font-semibold text-brand">
        ← {t('markup.toEstimate.back')}
      </button>
      <p className="text-[13px] text-muted">{t('markup.toEstimate.pickFor', { name })}</p>
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={t('markup.toEstimate.search')}
        aria-label={t('markup.toEstimate.search')}
        className="min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-[16px]"
      />
      {list.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted">{t('markup.toEstimate.noMatch')}</p>
      ) : (
        <ul className="divide-y divide-border">
          {list.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onPick(item)}
                className="flex min-h-12 w-full items-center gap-2 py-2 text-left text-sm"
              >
                <span className="min-w-0 flex-1 text-primary">{item.name}</span>
                <span className="flex-shrink-0 text-muted">{t(`units.${item.unit}`)}</span>
                <span className="w-20 flex-shrink-0 text-right tabular-nums text-muted">{formatMoney(item.defaultPrice)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
