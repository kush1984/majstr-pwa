import { useGoBack } from '@/hooks/useGoBack.ts';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { assistantApi } from '@/api/assistant.ts';
import type { AssistantSketchPlan, AssistantSketchQuestion, AssistantSketchRequest } from '@/api/types.ts';
import { toAppError } from '@/api/errors.ts';
import { upgradeApi } from '@/api/upgrade.ts';
import { Button } from '@/components/Button.tsx';
import { Spinner } from '@/components/Spinner.tsx';
import { ErrorState } from '@/components/ErrorState.tsx';
import { toast } from '@/hooks/useToast.ts';
import { routes } from '@/lib/config.ts';
import { cn } from '@/lib/cn.ts';
import { formatNumber } from '@/lib/format.ts';
import { track } from '@/lib/posthog.ts';
import { UpgradeIntentModal } from '@/features/upgrade/UpgradeIntentModal.tsx';
import { MEASUREMENTS_KEY } from '@/features/measurements/useMeasurements.ts';
import { AssistantHeader } from './AssistantHeader.tsx';
import { AssistantSteps } from './AssistantSteps.tsx';
import { ASSISTANT_OPEN_KEY } from './AssistantPage.tsx';
import { Bottom } from './TellStep.tsx';
import { electricalMarkupMetres } from './markupMetres.ts';
import { newUuid } from '@/lib/uuid.ts';

const TRADE_ICON: Record<string, string> = {
  PLASTER: '🏗️', DRYWALL: '🧱', ELECTRICAL: '⚡', PLUMBING: '🚰', TILING: '🔲', PAINTING: '🎨', FLOORING: '🪵',
};

/** One answer as the screen holds it; rows keyed `room|what`. */
type Answer = { choice?: string | null; number?: string; rows?: Record<string, number> };

const rowKey = (room: string, what: string) => `${room}|${what}`;

function typical(plan: AssistantSketchPlan): Record<string, Answer> {
  const out: Record<string, Answer> = {};
  for (const q of plan.questions) {
    out[q.key] = {
      choice: q.value ?? null,
      number: q.number != null ? String(q.number).replace('.', ',') : '',
      rows: Object.fromEntries(q.rows.map((r) => [rowKey(r.room, r.what), r.n])),
    };
  }
  return out;
}

/** «2,7» or «2.7» → 2.7; anything else → null (the server then takes the typical number). */
function parseNumber(s: string | undefined): number | null {
  if (!s) return null;
  const n = Number(s.replace(',', '.').trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * «Скласти кошторис?» from the object's measurements (iteration-assistant-3): the measured object at a glance, his
 * kinds of work ticked («Твоє»), the others as chips with how many questions each adds, then — only if any — one
 * screen of Так/Ні, chips and «−/+» with typical numbers. Every rule is the server's; the estimate is made by code (no
 * model) and the run goes on at «Ціна» like a told one.
 */
export function SketchEstimatePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const projectId = params.get('project') ?? '';
  const goBack = useGoBack(routes.project(projectId));
  const plan = useQuery({
    queryKey: ['assistant', 'sketch-plan', projectId],
    queryFn: () => assistantApi.sketchPlan(projectId),
    enabled: Boolean(projectId),
    staleTime: 0,
  });
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  // One id per attempt (deep review A4): a retry after a lost answer sends it again and the server answers with the
  // run it already made; it changes only once a run has opened.
  const [attempt] = useState(newUuid);
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  useEffect(() => {
    track('assistant_opened', { entry: 'sketch' });
  }, []);

  useEffect(() => {
    if (!plan.data) return;
    setSelected((s) => s ?? new Set(plan.data.trades.filter((tr) => tr.selected).map((tr) => tr.key)));
    setAnswers((a) => (Object.keys(a).length ? a : typical(plan.data)));
  }, [plan.data]);

  const ticked = useMemo(() => selected ?? new Set<string>(), [selected]);
  const asked = useMemo(
    () => (plan.data?.questions ?? []).filter((q) => (q.trade == null ? true : ticked.has(q.trade))),
    [plan.data, ticked],
  );

  if (plan.isPending) {
    return (
      <div className="flex min-h-[60dvh] items-center justify-center text-brand">
        <Spinner size="lg" />
      </div>
    );
  }
  if (plan.isError) {
    return <ErrorState error={plan.error} onRetry={() => void plan.refetch()} />;
  }
  const p = plan.data;
  const toObject = goBack;
  const trades = p.trades;
  const mine = trades.filter((tr) => tr.mine);
  const more = trades.filter((tr) => !tr.mine);
  const noPrices = trades.filter((tr) => ticked.has(tr.key) && !tr.ownPrices);
  const label = (key: string, fallback: string) => t(`assistant.sketch.trade.${key}`, { defaultValue: fallback });

  const toggle = (key: string) => {
    const next = new Set(ticked);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSelected(next);
  };

  const set = (key: string, patch: Answer) => setAnswers((a) => ({ ...a, [key]: { ...a[key], ...patch } }));

  const build = async () => {
    if (busy || ticked.size === 0) return;
    setBusy(true);
    track('assistant_input', { mode: 'sketch' });
    try {
      const req: AssistantSketchRequest = {
        projectId,
        trades: trades.filter((tr) => ticked.has(tr.key)).map((tr) => tr.key),
        answers: asked.map((q) => {
          const a = answers[q.key] ?? {};
          return {
            key: q.key,
            choice: q.kind === 'YES_NO' || q.kind === 'CHOICE' ? a.choice ?? null : null,
            number: q.kind === 'NUMBER' ? parseNumber(a.number) : null,
            rows: q.kind === 'COUNTS' || q.kind === 'ROOMS'
              ? q.rows.map((r) => ({ room: r.room, what: r.what, n: a.rows?.[rowKey(r.room, r.what)] ?? r.n }))
              : null,
          };
        }),
        markupMetres: ticked.has('ELECTRICAL') ? await electricalMarkupMetres(projectId) : null,
        id: attempt,
      };
      const view = await assistantApi.startFromSketch(req);
      qc.setQueryData(['assistant', 'run', view.id], view);
      void qc.invalidateQueries({ queryKey: ASSISTANT_OPEN_KEY });
      void qc.invalidateQueries({ queryKey: MEASUREMENTS_KEY(projectId) });
      void qc.invalidateQueries({ queryKey: ['project-estimates'] });
      // «Ціна» opens at its top, not where the questions were scrolled to.
      window.scrollTo(0, 0);
      void navigate(routes.assistantRun(view.id), { replace: true, state: { entry: 'object' } });
    } catch (err) {
      const e = toAppError(err);
      if (e.code === 'UPGRADE_REQUIRED') {
        void upgradeApi.click('SKETCH_ESTIMATE');
        setUpgradeOpen(true);
        setBusy(false);
        return;
      }
      // The answer may be what was lost, not the run: if the server made it, open it.
      try {
        const made = await assistantApi.get(attempt);
        qc.setQueryData(['assistant', 'run', made.id], made);
        void navigate(routes.assistantRun(made.id), { replace: true, state: { entry: 'object' } });
        return;
      } catch {
        // not there: the error stands, the answers stay on the screen
      }
      toast.error(e.message);
      setBusy(false);
    }
  };

  const next = () => {
    if (asked.length > 0 && !asking) {
      setAsking(true);
      window.scrollTo(0, 0);
    } else {
      void build();
    }
  };

  const priceNote = noPrices.length > 0 && (
    <p className="mt-3 text-xs leading-snug text-muted">
      {t('assistant.sketch.noPrices', { names: noPrices.map((tr) => label(tr.key, tr.label)).join(', ') })}
    </p>
  );

  if (asking) {
    const global = asked.filter((q) => q.trade == null);
    const byTrade = trades.filter((tr) => ticked.has(tr.key) && asked.some((q) => q.trade === tr.key));
    return (
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col bg-canvas">
        <div className="flex flex-1 flex-col px-4 pt-4">
          <AssistantHeader kicker={p.projectName} title={t('assistant.sketch.askTitle')} onBack={() => setAsking(false)} />
          <AssistantSteps current="tell" />
          <div className="mt-4 space-y-2.5">
            {global.map((q) => (
              <QuestionCard key={q.key} q={q} answer={answers[q.key]} onChange={(a) => set(q.key, a)} />
            ))}
            {byTrade.map((tr) => (
              <section key={tr.key} className="space-y-2.5">
                <h2 className="pt-2 text-[13px] font-bold uppercase tracking-wide text-primary">
                  <span aria-hidden="true">{TRADE_ICON[tr.key]} </span>{label(tr.key, tr.label)}
                </h2>
                {asked.filter((q) => q.trade === tr.key).map((q) => (
                  <QuestionCard key={q.key} q={q} answer={answers[q.key]} onChange={(a) => set(q.key, a)} />
                ))}
              </section>
            ))}
          </div>
          {priceNote}
          <Bottom>
            <Button fullWidth className="py-3.5 text-base shadow-cta" loading={busy} onClick={() => void build()}>
              {t('assistant.sketch.build')}
            </Button>
          </Bottom>
        </div>
        <UpgradeIntentModal open={upgradeOpen} onClose={() => setUpgradeOpen(false)} trigger="SKETCH_ESTIMATE" />
      </div>
    );
  }

  const s = p.summary;
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col bg-canvas">
      <div className="flex flex-1 flex-col px-4 pt-4">
        <AssistantHeader kicker={p.projectName} title={t('assistant.sketch.title')} onBack={toObject} />
        <AssistantSteps current="tell" />
        <div className="mt-4 rounded-card border border-border bg-surface p-3.5 text-sm leading-relaxed text-secondary">
          <p className="text-[15px] font-bold text-primary">
            {t('assistant.sketch.rooms', { count: s.rooms })} · {formatNumber(s.floor, 1)} м²
          </p>
          {(s.walls > 0 || s.ceilings > 0) && (
            <p>{t('assistant.sketch.surfaces', { walls: formatNumber(s.walls, 1), ceilings: formatNumber(s.ceilings, 1) })}</p>
          )}
          {(s.windows > 0 || s.doors > 0 || s.height != null) && (
            <p>
              {[
                s.windows > 0 ? t('assistant.sketch.windows', { count: s.windows }) : null,
                s.doors > 0 ? t('assistant.sketch.doors', { count: s.doors }) : null,
                s.height != null ? `${formatNumber(s.height, 2)} м` : null,
              ].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
        <p className="mt-4 text-sm text-muted">{t('assistant.sketch.hint')}</p>

        {mine.length > 0 && (
          <>
            <h2 className="mb-2 mt-4 text-[13px] font-bold uppercase tracking-wide text-primary">{t('assistant.sketch.mine')}</h2>
            <div className="space-y-2">
              {mine.map((tr) => (
                <label
                  key={tr.key}
                  className={cn(
                    'flex min-h-[52px] cursor-pointer items-center gap-3 rounded-card border p-3',
                    ticked.has(tr.key) ? 'border-brand bg-brand-soft' : 'border-border bg-surface',
                  )}
                >
                  <input
                    type="checkbox"
                    className="h-5 w-5 rounded border-gray-300"
                    style={{ accentColor: 'rgb(242, 107, 31)' }}
                    checked={ticked.has(tr.key)}
                    onChange={() => toggle(tr.key)}
                  />
                  <span className="flex-1 text-sm font-semibold text-primary">
                    <span aria-hidden="true">{TRADE_ICON[tr.key]} </span>{label(tr.key, tr.label)}
                  </span>
                  <span className="text-xs text-muted">
                    {tr.questions === 0 ? t('assistant.sketch.noQuestions') : t('assistant.sketch.questions', { count: tr.questions })}
                  </span>
                </label>
              ))}
            </div>
          </>
        )}

        {more.length > 0 && (
          <>
            <h2 className="mb-2 mt-4 text-[13px] font-bold uppercase tracking-wide text-primary">
              {mine.length > 0 ? t('assistant.sketch.more') : t('assistant.sketch.what')}
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {more.map((tr) => (
                <button
                  key={tr.key}
                  type="button"
                  aria-pressed={ticked.has(tr.key)}
                  onClick={() => toggle(tr.key)}
                  className={cn(
                    'min-h-[40px] whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors',
                    ticked.has(tr.key) ? 'bg-ink text-white' : 'bg-surface-sunken text-muted hover:bg-border',
                  )}
                >
                  <span aria-hidden="true">{TRADE_ICON[tr.key]} </span>{label(tr.key, tr.label)} · {tr.questions}
                </button>
              ))}
            </div>
          </>
        )}
        {priceNote}

        <Bottom>
          <div className="space-y-1">
            <Button
              fullWidth
              className="py-3.5 text-base shadow-cta"
              disabled={ticked.size === 0}
              loading={busy}
              onClick={next}
            >
              {t('assistant.sketch.build')}
            </Button>
            <button type="button" onClick={toObject} className="w-full py-2 text-center text-sm font-semibold text-muted">
              {t('assistant.sketch.justSave')}
            </button>
          </div>
        </Bottom>
      </div>
      <UpgradeIntentModal open={upgradeOpen} onClose={() => setUpgradeOpen(false)} trigger="SKETCH_ESTIMATE" />
    </div>
  );
}

/** One question: Так/Ні, chips, a small number field, or rooms with «−/+» / on-off chips. */
function QuestionCard({ q, answer, onChange }: {
  q: AssistantSketchQuestion;
  answer?: Answer;
  onChange: (a: Answer) => void;
}) {
  const { t } = useTranslation();
  const title = t(`assistant.sketch.q.${q.key.replace('.', '_')}`, { defaultValue: q.title });
  const chip = (active: boolean) => cn(
    'min-h-[40px] whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors',
    active ? 'bg-ink text-white' : 'bg-surface-sunken text-muted hover:bg-border',
  );
  const optionLabel = (key: string, fallback: string) => t(`assistant.sketch.option.${key}`, { defaultValue: fallback });

  if (q.kind === 'YES_NO') {
    return (
      <div className="flex items-center justify-between gap-3 rounded-card border border-border bg-surface p-3.5">
        <span className="text-sm font-semibold text-primary">{title}</span>
        <div className="flex flex-shrink-0 gap-1.5">
          {q.options.map((o) => (
            <button key={o.key} type="button" aria-pressed={answer?.choice === o.key} className={chip(answer?.choice === o.key)}
              onClick={() => onChange({ choice: o.key })}>
              {optionLabel(o.key, o.label)}
            </button>
          ))}
        </div>
      </div>
    );
  }
  if (q.kind === 'CHOICE') {
    return (
      <div className="rounded-card border border-border bg-surface p-3.5">
        <p className="mb-2 text-sm font-semibold text-primary">{title}</p>
        <div className="flex flex-wrap gap-1.5">
          {q.options.map((o) => (
            <button key={o.key} type="button" aria-pressed={answer?.choice === o.key} className={chip(answer?.choice === o.key)}
              onClick={() => onChange({ choice: o.key })}>
              {optionLabel(o.key, o.label.replace(/^Укладання плитки /, ''))}
            </button>
          ))}
        </div>
      </div>
    );
  }
  if (q.kind === 'NUMBER') {
    return (
      <label className="flex items-center justify-between gap-3 rounded-card border border-border bg-surface p-3.5">
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-primary">{title}</span>
          <span className="block text-xs text-muted">{t('assistant.sketch.typical')}</span>
        </span>
        <input
          inputMode="decimal"
          aria-label={title}
          value={answer?.number ?? ''}
          onChange={(e) => onChange({ number: e.target.value })}
          className="h-11 w-20 flex-shrink-0 rounded-lg border border-gray-300 bg-white px-2 text-center text-base font-bold text-primary"
        />
      </label>
    );
  }
  // COUNTS / ROOMS: room by room.
  const rooms: { room: string; roomName: string; rows: typeof q.rows }[] = [];
  for (const r of q.rows) {
    const at = rooms.find((x) => x.room === r.room);
    if (at) at.rows.push(r);
    else rooms.push({ room: r.room, roomName: r.roomName, rows: [r] });
  }
  const value = (room: string, what: string, n: number) => answer?.rows?.[rowKey(room, what)] ?? n;
  const setRow = (room: string, what: string, n: number) =>
    onChange({ rows: { ...(answer?.rows ?? {}), [rowKey(room, what)]: Math.max(0, Math.min(99, n)) } });
  const what = (w: string) => t(`assistant.sketch.what_${w}`);

  return (
    <section className="overflow-hidden rounded-card border border-border bg-surface">
      <div className="flex items-center gap-1.5 border-b border-border px-3.5 py-2.5">
        <h3 className="text-[13px] font-bold uppercase tracking-wide text-muted">{title}</h3>
        {q.kind === 'COUNTS' && <span className="ml-auto text-xs text-muted">{t('assistant.sketch.typical')}</span>}
      </div>
      <div className="px-3 py-1">
        {rooms.map((room, i) => (
          <div key={room.room} className={cn('py-1.5', i > 0 && 'border-t border-divider')}>
            <p className="pt-1 text-sm font-bold text-primary">{room.roomName}</p>
            {q.kind === 'COUNTS' ? room.rows.map((r) => (
              <div key={r.what} className="flex items-center justify-between py-1">
                <span className="text-sm text-secondary">{what(r.what)}</span>
                <div className="flex items-center gap-1">
                  <button type="button" aria-label={`${what(r.what)} −`}
                    className="h-11 w-11 rounded-lg border border-gray-300 bg-white text-lg text-primary"
                    onClick={() => setRow(r.room, r.what, value(r.room, r.what, r.n) - 1)}>−</button>
                  <span className="w-8 text-center text-base font-bold text-primary">{value(r.room, r.what, r.n)}</span>
                  <button type="button" aria-label={`${what(r.what)} +`}
                    className="h-11 w-11 rounded-lg border border-gray-300 bg-white text-lg text-primary"
                    onClick={() => setRow(r.room, r.what, value(r.room, r.what, r.n) + 1)}>+</button>
                </div>
              </div>
            )) : (
              <div className="flex flex-wrap gap-1.5 py-1">
                {room.rows.map((r) => {
                  const on = value(r.room, r.what, r.n) > 0;
                  return (
                    <button key={r.what} type="button" aria-pressed={on} className={chip(on)}
                      onClick={() => setRow(r.room, r.what, on ? 0 : 1)}>
                      {what(r.what)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
