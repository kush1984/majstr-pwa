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
import { useAddItemsFromCatalogBatch, useCreateEstimate } from '@/features/estimate/useEstimate.ts';
import { isAtLimit, objectCaps, usePlanLimits } from '@/features/plan/usePlanLimits.ts';
import { useProject } from '@/features/projects/useProjects.ts';
import { toast } from '@/hooks/useToast.ts';
import { routes } from '@/lib/config.ts';
import { formatMoney } from '@/lib/format.ts';
import { track } from '@/lib/posthog.ts';
import { cn } from '@/lib/cn.ts';
import type { MarkupLayer } from './markupModel.ts';
import {
  type PhotoQuantity,
  type Suggestion,
  candidates,
  photoQuantities,
  pickList,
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

export function PhotoToEstimateSheet({ open, projectId, layer, onClose, onAdded }: {
  open: boolean;
  projectId: string;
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
  const quantities = useMemo(() => photoQuantities(layer), [layer]);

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
        <p className="text-sm text-muted">{t('markup.toEstimate.nothing')}</p>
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
            onDone={() => { onAdded?.(); onClose(); }}
          />
        </>
      )}
    </Modal>
  );
}

type Row = { on: boolean; qty: string; item: CatalogItemResponse | null; why: Suggestion['why'] | null };

const toInput = (n: number) => (n > 0 ? String(n).replace('.', ',') : '');
const fromInput = (s: string) => {
  const n = Number(s.replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : null;
};

function Lines({ projectId, estimateId, quantities, onDone }: {
  projectId: string;
  /** Null = the object has no open estimate: «Додати» creates one first. */
  estimateId: string | null;
  quantities: PhotoQuantity[];
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const catalog = useVisibleCatalog();
  const createEstimate = useCreateEstimate();
  const [edits, setEdits] = useState<Record<string, Partial<Row>>>({});
  const [picking, setPicking] = useState<PhotoQuantity | null>(null);
  const [sending, setSending] = useState<{ estimateId: string; entries: BatchCatalogItemEntry[]; keys: Record<string, string> } | null>(null);

  // The pre-filled rows follow the catalog as it loads; what he changed by hand sits on top.
  const rows = useMemo(() => {
    const remembered = rememberedChoices();
    const out: Record<string, Row> = {};
    for (const q of quantities) {
      const s = catalog.data ? suggest(q, catalog.data, remembered[q.key]) : null;
      const base: Row = { on: Boolean(s) && q.qty > 0, qty: toInput(q.qty), item: s?.item ?? null, why: s?.why ?? null };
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
  const ready = quantities.filter((q) => {
    const r = rows[q.key];
    return r.on && r.item && fromInput(r.qty) !== null;
  });

  const submit = async () => {
    if (!ready.length || sending || createEstimate.isPending) return;
    const entries = ready.map((q) => ({ catalogItemId: rows[q.key].item!.id, quantity: fromInput(rows[q.key].qty)! }));
    const keys = Object.fromEntries(ready.map((q) => [q.key, rows[q.key].item!.id]));
    let target = estimateId;
    if (!target) {
      try {
        target = (await createEstimate.mutateAsync({ projectId, req: {} })).id;
      } catch (err) {
        toast.error(toAppError(err).message || t('markup.toEstimate.failed'));
        return;
      }
    }
    setSending({ estimateId: target, entries, keys });
  };

  if (picking) {
    return (
      <Picker
        quantity={picking}
        catalog={catalog.data ?? []}
        onPick={(item) => { edit(picking.key, { item, why: null, on: true }); setPicking(null); }}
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
          onSent={() => {
            rememberChoices(sending.keys);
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
                  {r.item ? t(`units.${r.item.unit}`) : q.kind === 'point' ? t('units.PIECE') : t('units.M')}
                </span>
              </div>
              {(q.estimated || q.unknown > 0) && (
                <p className="mt-1 pl-9 text-xs text-muted">
                  {q.estimated && t('markup.toEstimate.estimated')}
                  {q.estimated && q.unknown > 0 && ' · '}
                  {q.unknown > 0 && t('markup.toEstimate.unknown', { count: q.unknown })}
                </p>
              )}
              {r.item && !maybe[q.key].some((m) => m.id === r.item?.id) ? (
                // His own pick (or the remembered / best one) — the proposals stay listed under it, so
                // trying another position never loses them (owner, 2026-12-08).
                <button
                  type="button"
                  onClick={() => setPicking(q)}
                  aria-label={t('markup.toEstimate.change', { name: r.item.name })}
                  className="mt-2 flex min-h-11 w-full items-center gap-2 rounded-lg border-2 border-brand bg-brand-soft px-3 text-left text-sm"
                >
                  <span aria-hidden className="text-brand">✓</span>
                  <span className="min-w-0 flex-1 truncate text-primary">{r.item.name}</span>
                  <span className="flex-shrink-0 tabular-nums text-muted">{formatMoney(r.item.defaultPrice)}</span>
                  <span aria-hidden className="text-faint">›</span>
                </button>
              ) : null}
              {(maybe[q.key].length > 0 || !r.item) && (
                <div className="mt-2 space-y-1.5">
                  {maybe[q.key].length > 0 && (
                    <>
                      <p className="text-xs font-semibold text-muted">
                        {r.item ? t('markup.toEstimate.proposed') : t('markup.toEstimate.maybe')}
                      </p>
                      {maybe[q.key].map((item) => {
                        const picked = r.item?.id === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            aria-pressed={picked}
                            onClick={() => edit(q.key, { item, why: null, on: q.qty > 0 || fromInput(r.qty) !== null })}
                            className={cn('flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm',
                              picked ? 'border-2 border-brand bg-brand-soft' : 'border border-border')}
                          >
                            {picked && <span aria-hidden className="text-brand">✓</span>}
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
                      {maybe[q.key].length ? t('markup.toEstimate.other') : t('markup.toEstimate.pick')}
                    </span>
                    <span aria-hidden className="text-faint">›</span>
                  </button>
                </div>
              )}
              {r.why === 'byName' && <p className="mt-1 text-xs text-muted">{t('markup.toEstimate.byName')}</p>}
            </li>
          );
        })}
      </ul>
      <ModalFooter>
        <Button fullWidth onClick={() => void submit()} disabled={!ready.length} loading={busy}>
          {!ready.length ? t('markup.toEstimate.addNone')
            : estimateId ? t('markup.toEstimate.add', { count: ready.length })
              : t('markup.toEstimate.createAndAdd', { count: ready.length })}
        </Button>
      </ModalFooter>
    </>
  );
}

/**
 * The batch add, bound to the estimate it goes into — which may have been created a moment ago, so
 * the hook is mounted only once the id exists. Fires once; offline it queues behind that estimate.
 */
function Send({ estimateId, entries, onSent, onFailed }: {
  estimateId: string;
  entries: BatchCatalogItemEntry[];
  onSent: () => void;
  onFailed: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const add = useAddItemsFromCatalogBatch(estimateId);
  const fired = useRef(false);
  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    add.mutate(entries, {
      onSuccess: () => {
        track('markup_to_estimate', { lines: entries.length });
        toast.success(t('markup.toEstimate.added', { count: entries.length }), {
          ttlMs: 7000,
          action: { label: t('markup.toEstimate.open'), onClick: () => { void navigate(routes.estimate(estimateId)); } },
        });
        onSent();
      },
      onError: (err) => {
        toast.error(toAppError(err).message || t('markup.toEstimate.failed'));
        onFailed();
      },
    });
  }, [add, entries, estimateId, navigate, onFailed, onSent, t]);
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
