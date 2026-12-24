import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { actsApi } from '@/api/acts.ts';
import { projectsApi } from '@/api/projects.ts';
import { toAppError } from '@/api/errors.ts';
import type { EstimateManualCloseLine, EstimateManualCloseResponse } from '@/api/types.ts';
import { Button } from '@/components/Button.tsx';
import { ConfirmDialog } from '@/components/ConfirmDialog.tsx';
import { ErrorState } from '@/components/ErrorState.tsx';
import { Input } from '@/components/Input.tsx';
import { Section } from '@/components/Section.tsx';
import { Spinner } from '@/components/Spinner.tsx';
import { toast } from '@/hooks/useToast.ts';
import { useGoBack } from '@/hooks/useGoBack.ts';
import { progressKey } from '@/features/acts/useActs.ts';
import { invalidateObjectMoney } from '@/features/economy/useEconomy.ts';
import { ESTIMATE_KEY } from '@/features/estimate/useEstimate.ts';
import { PROJECTS_KEY, useSetProjectStatus } from '@/features/projects/useProjects.ts';
import { formatAmount, formatMoney } from '@/lib/format.ts';
import { parseQuantity, roundMoney } from '@/lib/decimal.ts';
import { routes } from '@/lib/config.ts';

const manualCloseKey = (estimateId: string) => ['manual-close', estimateId] as const;

/** Blank is «no mark»; anything unreadable is `null` and keeps «Зберегти» shut (same rule as acts). */
const qtyOf = (s: string): number | null => (s.trim() === '' ? 0 : parseQuantity(s, { allowZero: true }));
const num = (s: string): number => qtyOf(s) ?? 0;

/** What acts left open on the line — the most a manual mark may cover. */
const openOf = (l: EstimateManualCloseLine): number => Math.max(0, l.quantity - (l.closedByActs ?? 0));

function categorize(lines: EstimateManualCloseLine[]): [string, EstimateManualCloseLine[]][] {
  const map = new Map<string, EstimateManualCloseLine[]>();
  for (const line of lines) {
    const c = (line.category ?? '').trim();
    map.set(c, [...(map.get(c) ?? []), line]);
  }
  return [...map.entries()];
}

/**
 * «Закрити позиції» (V236, iteration-final-act): a master who does not close work with acts ticks
 * what is done on one signed estimate — a tick closes what acts left open, a typed figure closes
 * part. The marks are his alone: the client never sees them, the act editor stops offering the
 * closed quantity, and the economy counts the work as done. When the save leaves nothing open on
 * the whole object, it asks whether to complete the object (owner, 2026-12-09).
 */
export function ManualClosePage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const setProjectStatus = useSetProjectStatus();

  const data = useQuery({
    queryKey: manualCloseKey(id),
    queryFn: () => actsApi.manualClose(id),
    enabled: Boolean(id),
  });
  const [qty, setQty] = useState<Record<string, string>>({});
  const [seeded, setSeeded] = useState(false);
  const [askComplete, setAskComplete] = useState<string | null>(null); // projectId to complete

  useEffect(() => {
    if (seeded || !data.data) return;
    const next: Record<string, string> = {};
    for (const l of data.data.lines) {
      if (l.closedManually) next[l.estimateItemId] = String(l.closedManually);
    }
    setQty(next);
    setSeeded(true);
  }, [data.data, seeded]);

  // «←» and the exit after saving = the system «Назад» (useGoBack): back where he came from, so «Назад» never
  // returns to the finished form; with no history, the object's «Економіка».
  const objectId = data.data?.projectId;
  const back = useGoBack(objectId ? `${routes.project(objectId)}?tab=economy` : routes.projects);

  const save = useMutation({
    mutationFn: (lines: { estimateItemId: string; quantity: number }[]) => actsApi.saveManualClose(id, { lines }),
    onSuccess: (saved: EstimateManualCloseResponse) => {
      qc.setQueryData(manualCloseKey(id), saved);
      void qc.invalidateQueries({ queryKey: [...ESTIMATE_KEY, id] });
      void qc.invalidateQueries({ queryKey: progressKey(saved.projectId) });
      invalidateObjectMoney(qc, saved.projectId);
      if (saved.objectAllClosed && !saved.objectCompleted) {
        setAskComplete(saved.projectId);
      } else {
        toast.success(t('manualClose.saved'));
        back();
      }
    },
    onError: (err) => toast.error(toAppError(err).message),
  });

  const lines = useMemo(() => data.data?.lines ?? [], [data.data]);
  const bad = useMemo(() => {
    const out = new Set<string>();
    for (const l of lines) {
      const v = qtyOf(qty[l.estimateItemId] ?? '');
      if (v === null || v > openOf(l) + 1e-9) out.add(l.estimateItemId);
    }
    return out;
  }, [lines, qty]);
  const changes = useMemo(() => lines
    .filter((l) => Math.round(num(qty[l.estimateItemId] ?? '') * 1000) !== Math.round((l.closedManually ?? 0) * 1000))
    .map((l) => ({ estimateItemId: l.estimateItemId, quantity: num(qty[l.estimateItemId] ?? '') })),
  [lines, qty]);

  if (data.isLoading) return <div className="flex justify-center py-16"><Spinner /></div>;
  if (data.isError || !data.data) {
    return <ErrorState error={data.error} onRetry={() => void data.refetch()} />;
  }

  const toggleLine = (l: EstimateManualCloseLine) => setQty((q) => {
    const next = { ...q };
    if (num(q[l.estimateItemId] ?? '') > 0) delete next[l.estimateItemId];
    else next[l.estimateItemId] = String(openOf(l));
    return next;
  });
  const toggleCategory = (group: EstimateManualCloseLine[]) => setQty((q) => {
    const fillable = group.filter((l) => openOf(l) > 0);
    const allTicked = fillable.every((l) => num(q[l.estimateItemId] ?? '') > 0);
    const next = { ...q };
    for (const l of fillable) {
      if (allTicked) delete next[l.estimateItemId];
      else if (num(q[l.estimateItemId] ?? '') <= 0) next[l.estimateItemId] = String(openOf(l));
    }
    return next;
  });

  const categories = categorize(lines);
  const sectioned = categories.length > 1 || (categories.length === 1 && categories[0][0] !== '');

  return (
    <div className="ph-mask mx-auto max-w-2xl px-4 pb-44 pt-2 sm:px-6">
      <div className="mb-3 flex items-center gap-2">
        <button type="button" onClick={back} aria-label={t('common.back')}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-sunken text-lg text-primary">←</button>
        <span className="truncate text-sm font-semibold text-primary">{t('manualClose.title')}</span>
      </div>
      <p className="mb-3 text-xs text-muted">{t('manualClose.hint')}</p>

      <Section title={data.data.estimateName?.trim() || t('manualClose.estimate')}>
        <div className="space-y-2">
          {categories.map(([cat, group]) => {
            const fillable = group.filter((l) => openOf(l) > 0);
            const allTicked = fillable.length > 0 && fillable.every((l) => num(qty[l.estimateItemId] ?? '') > 0);
            return (
              <div key={cat || '·'} className="space-y-2">
                {sectioned && (
                  <label className="flex items-center gap-2 px-1 pt-1">
                    <input type="checkbox" checked={allTicked} disabled={fillable.length === 0}
                      onChange={() => toggleCategory(group)} className="h-4 w-4 accent-brand" />
                    <span className="text-xs font-semibold text-secondary">{cat || t('acts.noCategory')}</span>
                  </label>
                )}
                {group.map((l) => {
                  const open = openOf(l);
                  const byActs = l.closedByActs ?? 0;
                  const entered = num(qty[l.estimateItemId] ?? '');
                  const isBad = bad.has(l.estimateItemId);
                  const unit = t('units.' + l.unit);
                  return (
                    <div key={l.estimateItemId} className="rounded-card border border-border bg-surface p-3">
                      <div className="flex items-start gap-2">
                        <input type="checkbox" disabled={open <= 0} checked={entered > 0}
                          onChange={() => toggleLine(l)} className="mt-1 h-5 w-5 accent-brand" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-sm font-medium text-primary">{l.name}</span>
                            <span className="whitespace-nowrap text-xs text-muted">{formatMoney(l.unitPrice)}/{unit}</span>
                          </div>
                          <p className="mt-0.5 text-xs text-muted">
                            {open <= 0
                              ? t('manualClose.closedByActs')
                              : byActs > 0
                                ? t('manualClose.lineProgress', {
                                  estimate: formatAmount(l.quantity), acts: formatAmount(byActs),
                                  open: formatAmount(open), unit,
                                })
                                : t('manualClose.lineEstimate', { estimate: formatAmount(l.quantity), unit })}
                          </p>
                          {open > 0 && (
                            <div className="mt-2 flex items-center gap-2">
                              <Input type="text" inputMode="decimal" value={qty[l.estimateItemId] ?? ''} invalid={isBad}
                                onChange={(e) => setQty((q) => ({ ...q, [l.estimateItemId]: e.target.value }))}
                                className="w-28" />
                              <span className="shrink-0 text-xs text-muted">{unit}</span>
                              <span className="ml-auto shrink-0 whitespace-nowrap text-sm font-semibold text-primary">
                                {formatMoney(isBad ? 0 : roundMoney(entered * l.unitPrice))}
                              </span>
                            </div>
                          )}
                          {isBad && <p className="mt-1 text-xs text-danger">{t('manualClose.badQty', { open: formatAmount(open), unit })}</p>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
          {lines.length === 0 && <p className="text-sm text-muted">{t('manualClose.empty')}</p>}
        </div>
      </Section>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3">
        <div className="mx-auto max-w-2xl">
          <Button fullWidth loading={save.isPending} disabled={changes.length === 0 || bad.size > 0}
            onClick={() => save.mutate(changes)}>
            {t('common.save')}
          </Button>
        </div>
      </div>

      <ConfirmDialog open={askComplete !== null} title={t('manualClose.completeTitle')}
        message={t('manualClose.completeText')} confirmLabel={t('manualClose.completeConfirm')}
        loading={setProjectStatus.isPending}
        onConfirm={() => {
          const pid = askComplete;
          if (!pid) return;
          setProjectStatus.mutate({ id: pid, status: 'COMPLETED' }, {
            onSuccess: () => {
              void qc.invalidateQueries({ queryKey: PROJECTS_KEY });
              // With money still owed it is «Очікує оплату», and the status hook already said so (V238).
              void projectsApi.get(pid).then((saved) => {
                if (saved.status === 'COMPLETED') toast.success(t('manualClose.completed'));
              }).catch(() => undefined);
              setAskComplete(null);
              back();
            },
            onError: (err) => toast.error(toAppError(err).message),
          });
        }}
        onClose={() => { const pid = askComplete; setAskComplete(null); toast.success(t('manualClose.saved')); if (pid) back(); }} />
    </div>
  );
}
