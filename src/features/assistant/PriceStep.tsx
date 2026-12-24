import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { assistantApi } from '@/api/assistant.ts';
import type { AssistantLine, AssistantQuestion, AssistantView } from '@/api/types.ts';
import { toAppError } from '@/api/errors.ts';
import { Button } from '@/components/Button.tsx';
import { Modal } from '@/components/Modal.tsx';
import { CatalogPicker } from '@/features/catalog/CatalogPicker.tsx';
import { toast } from '@/hooks/useToast.ts';
import { routes } from '@/lib/config.ts';
import { formatMoney } from '@/lib/format.ts';
import { AssistantHeader } from './AssistantHeader.tsx';
import { AssistantSteps } from './AssistantSteps.tsx';
import { Bottom } from './TellStep.tsx';
import { ASSISTANT_MEMORY_KEY } from './assistantKeys.ts';

/**
 * «Ціна» (iteration-assistant-2a): the works total from his prices, the sections it is made of, and the few
 * things it did not hear — each one number, or left out. Every figure is the estimate's; «Відкрити повний
 * кошторис» opens the editor he already knows.
 */
export function PriceStep({
  view,
  onChange,
  onBack,
}: {
  view: AssistantView;
  onChange: (view: AssistantView) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [skipping, setSkipping] = useState(false);
  // One answer at a time: while one is saving, every other button on the screen waits.
  const [saving, setSaving] = useState(false);
  const locked = busy || saving;
  const qc = useQueryClient();
  // «Не та робота? Натисніть на назву» while a line of this run carries his words (only those can teach) and until he
  // has one pair in «Ваші слова» (review 6; 2026-12-24).
  const memory = useQuery({ queryKey: ASSISTANT_MEMORY_KEY, queryFn: () => assistantApi.memory() });
  const teachHint = view.teachable === true && memory.data !== undefined && memory.data.words.length === 0;
  // «Це не та робота» (iteration-assistant-6): which line or question his catalog is open for.
  const [picking, setPicking] = useState<{ itemId?: string; key?: string; name: string } | null>(null);
  const save = async (call: () => Promise<AssistantView>): Promise<boolean> => {
    if (locked) return false;
    setSaving(true);
    try {
      onChange(await call());
      return true;
    } catch (err) {
      toast.error(toAppError(err).message);
      return false;
    } finally {
      setSaving(false);
    }
  };
  const approximate = view.approximate.length > 0;

  /** The row he picked replaces the line (or answers the question); the toast says what was remembered, and undoes it. */
  const replace = async (catalogItemId: string) => {
    const target = picking;
    if (!target) return;
    setPicking(null);
    if (locked) return;
    setSaving(true);
    try {
      const next = target.itemId
        ? await assistantApi.replaceLine(view.id, target.itemId, catalogItemId)
        : await assistantApi.replaceQuestion(view.id, target.key ?? '', catalogItemId);
      onChange(next);
      const done = next.taught;
      if (done?.words) void qc.invalidateQueries({ queryKey: ASSISTANT_MEMORY_KEY });
      if (done) {
        toast.success(
          done.words ? t('assistant.price.taught', { words: done.words, name: done.name }) : t('assistant.price.replaced'),
          { ttlMs: 8000, action: { label: t('assistant.price.undo'), onClick: () => void save(() => assistantApi.undo(view.id))
            .then(() => qc.invalidateQueries({ queryKey: ASSISTANT_MEMORY_KEY })) } },
        );
      }
    } catch (err) {
      toast.error(toAppError(err).message);
    } finally {
      setSaving(false);
    }
  };

  const next = async () => {
    setSkipping(false);
    setBusy(true);
    try {
      onChange(await assistantApi.toCheck(view.id));
    } catch (err) {
      toast.error(toAppError(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <div className="flex flex-1 flex-col px-4 pt-4">
        <AssistantHeader kicker={view.projectName} title={t('assistant.price.title')} onBack={onBack} />
        <AssistantSteps current="price" />

        <div className="mb-3 rounded-card bg-ink p-4 text-white">
          <p className="text-sm text-white/70">{t('assistant.price.worksLabel')}</p>
          <p className="text-[34px] font-extrabold leading-tight tracking-tight">
            {approximate ? '≈ ' : ''}
            {formatMoney(view.worksTotal ?? 0)}
          </p>
          {(view.materialsTotal ?? 0) > 0 && <p className="text-sm text-white/70">{t('assistant.price.materialsApart')}</p>}
        </div>

        {approximate && (
          <p className="mb-3 text-xs leading-snug text-muted">
            {t('assistant.price.approximate', { names: view.approximate.join(', ') })}
          </p>
        )}

        {view.questions.length > 0 && (
          <div className="mb-3 rounded-card border border-amber bg-amber-soft p-3.5">
            <p className="mb-1 text-sm font-bold text-amber-strong">
              {t('assistant.price.questionsTitle', { count: view.questions.length })}
            </p>
            {view.questions.map((q) => (
              <QuestionRow key={`${q.key}-${q.kind}`} sessionId={view.id} question={q} locked={locked} save={save}
                onPick={() => setPicking({ key: q.key, name: q.name })} />
            ))}
          </div>
        )}

        {view.sections.length > 0 ? (
          <section className="mb-4 overflow-hidden rounded-card border border-border bg-surface">
            <div className="flex items-center gap-1.5 border-b border-border px-3.5 py-2.5">
              <h2 className="text-[13px] font-bold uppercase tracking-wide text-muted">{t('assistant.price.whatsIn')}</h2>
              <span className="ml-auto text-sm font-semibold text-primary">
                {t('assistant.price.sections', { count: view.sections.length })}
              </span>
            </div>
            {teachHint && <p className="px-3.5 pt-2 text-xs text-muted">{t('assistant.price.teachHint')}</p>}
            <div className="px-3.5 pb-1">
              {view.sections.map((s) => (
                <div key={s.name} className="border-b border-divider py-2 last:border-b-0">
                  <div className="flex items-baseline justify-between gap-3 text-[13px] font-bold text-secondary">
                    <span>{s.name}</span>
                    <span className="whitespace-nowrap">{formatMoney(s.total)}</span>
                  </div>
                  {(view.lines ?? [])
                    .filter((l) => l.section === s.name)
                    .map((l) => (
                      <LineRow
                        key={l.itemId}
                        sessionId={view.id}
                        line={l}
                        assumed={view.assumed?.includes(l.name) ?? false}
                        locked={locked}
                        save={save}
                        onPick={() => setPicking({ itemId: l.itemId, name: l.name })}
                      />
                    ))}
                </div>
              ))}
            </div>
          </section>
        ) : (
          <p className="mb-4 text-sm text-muted">{t('assistant.price.empty')}</p>
        )}

        {view.estimateId && (
          <Link to={routes.estimate(view.estimateId)} className="mb-4 block text-center text-sm font-semibold text-brand-dark">
            {t('assistant.price.openEstimate')}
          </Link>
        )}

        <Bottom>
          <Button fullWidth className="py-3.5 text-base shadow-cta" loading={busy} disabled={view.positions === 0 || saving}
            onClick={() => (view.questions.length > 0 ? setSkipping(true) : void next())}>
            {t('assistant.price.next')}
          </Button>
        </Bottom>
        <Modal open={picking !== null} onClose={() => setPicking(null)} title={t('assistant.price.pickTitle')} fill>
          {picking && (
            <>
              <p className="mb-2 text-sm text-muted">{t('assistant.price.pickFor', { name: picking.name })}</p>
              <CatalogPicker single listHeightClass="max-h-[calc(100dvh-16rem)]" onPick={async (items) => {
                if (items[0]) await replace(items[0].id);
              }} />
            </>
          )}
        </Modal>
        {/* Positions still without a number would silently fall out of the price: he is told, and chooses. */}
        <Modal open={skipping} onClose={() => setSkipping(false)} title={t('assistant.price.skipTitle')}>
          <p className="mb-1 text-sm text-secondary">{t('assistant.price.skipText')}</p>
          <ul className="mb-4 list-disc space-y-0.5 pl-5 text-sm font-semibold text-primary">
            {view.questions.map((q) => <li key={q.key}>{q.name}</li>)}
          </ul>
          <Button fullWidth className="py-3 text-base" onClick={() => setSkipping(false)}>{t('assistant.price.skipBack')}</Button>
          <button type="button" onClick={() => void next()} className="mt-1 w-full py-2.5 text-center text-sm font-semibold text-muted">
            {t('assistant.price.skipGo')}
          </button>
        </Modal>
      </div>
    </div>
  );
}

/**
 * One heard line: what it is, «14 м² × 250 ₴», its sum. The quantity is what the assistant HEARD, so the row
 * corrects it (tap the number) — a wrong «14» is fixed here, not after opening the estimate.
 */
function LineRow({
  sessionId,
  line,
  assumed,
  locked,
  save: run,
  onPick,
}: {
  sessionId: string;
  line: AssistantLine;
  assumed: boolean;
  locked: boolean;
  save: (call: () => Promise<AssistantView>) => Promise<boolean>;
  /** «Це не та робота»: the name opens his catalog. */
  onPick: () => void;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(line.quantity).replace('.', ','));
  const unit = line.unit ? t(`units.${line.unit}`, { defaultValue: line.unit }) : '';
  const number = Number(value.replace(',', '.'));
  const busy = locked;

  const save = async () => {
    if (busy || !(number > 0)) return;
    if (await run(() => assistantApi.setQuantity(sessionId, line.itemId, number))) setEditing(false);
  };

  return (
    <div className="py-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <button
          type="button"
          disabled={busy}
          onClick={onPick}
          aria-label={t('assistant.price.notThisWork', { name: line.name })}
          className="text-left text-primary underline decoration-border decoration-dotted underline-offset-4"
        >
          {line.name}
        </button>
        <span className="whitespace-nowrap font-semibold text-primary">{formatMoney(line.total)}</span>
      </div>
      {editing ? (
        <div className="mt-1 flex items-center gap-2">
          <input
            autoFocus
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void save();
            }}
            aria-label={t('assistant.price.quantityOf', { name: line.name })}
            className="w-20 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-center text-base text-gray-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
          />
          <span className="text-sm text-muted">{unit}</span>
          <button
            type="button"
            disabled={busy || !(number > 0)}
            onClick={() => void save()}
            className="rounded-full bg-ink px-3.5 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
          >
            {t('common.save')}
          </button>
        </div>
      ) : (
        <p className="text-xs text-muted">
          <button
            type="button"
            disabled={busy}
            onClick={() => setEditing(true)}
            aria-label={t('assistant.price.quantityOf', { name: line.name })}
            className="font-semibold text-brand-dark underline decoration-dotted underline-offset-2"
          >
            {String(line.quantity).replace('.', ',')} {unit}
          </button>
          {' × '}
          {formatMoney(line.unitPrice)}
          {assumed && <span> · {t('assistant.price.assumedLine')}</span>}
        </p>
      )}
    </div>
  );
}

/** «Скільки м²?» / «Ціна за м²?» — one number beside its line, or «Не треба». */
function QuestionRow({
  sessionId,
  question,
  locked,
  save,
  onPick,
}: {
  sessionId: string;
  question: AssistantQuestion;
  locked: boolean;
  save: (call: () => Promise<AssistantView>) => Promise<boolean>;
  /** «Вибрати з каталогу»: the asked position becomes a row of his catalog. */
  onPick: () => void;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState(question.suggested != null ? String(question.suggested).replace('.', ',') : '');
  // A work his catalog lacks: its price goes there too, unless he unticks it (iteration-assistant-6).
  const [remember, setRemember] = useState(true);
  const busy = locked;
  const unit = t(`units.${question.unit}`, { defaultValue: question.unit });
  const number = Number(value.replace(',', '.'));

  const send = async (skip: boolean) => {
    if (busy || (!skip && !(number > 0))) return;
    const value = skip ? null : number;
    await save(() => (question.offerRemember
      ? assistantApi.answer(sessionId, question.key, value, skip, remember)
      : assistantApi.answer(sessionId, question.key, value, skip)));
  };

  return (
    <div className="border-b border-amber/30 py-2.5 last:border-b-0">
      <p className="text-sm text-primary">
        {question.name}
        <span className="text-muted">
          {' — '}
          {question.kind === 'QUANTITY' ? t('assistant.price.askQuantity', { unit }) : t('assistant.price.askPrice', { unit })}
        </span>
      </p>
      {question.suggested != null && question.suggestedVia === 'MARKUP' && (
        <p className="mt-0.5 text-xs text-muted">{t('assistant.price.suggestedMarkup')}</p>
      )}
      {question.suggested != null && question.suggestedVia !== 'MARKUP' && question.suggestedFrom && (
        <p className="mt-0.5 text-xs text-muted">{t('assistant.price.suggestedFrom', { name: question.suggestedFrom })}</p>
      )}
      <div className="mt-1.5 flex items-center gap-2">
        <input
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void send(false);
          }}
          aria-label={question.name}
          className="w-20 min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-center text-base text-gray-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
        />
        <span className="whitespace-nowrap text-sm text-muted">{question.kind === 'QUANTITY' ? unit : `₴/${unit}`}</span>
        <button
          type="button"
          disabled={busy || !(number > 0)}
          onClick={() => void send(false)}
          className="whitespace-nowrap rounded-full bg-ink px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
        >
          {t('assistant.price.add')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void send(true)}
          className="whitespace-nowrap rounded-full bg-surface-sunken px-3 py-1.5 text-sm font-semibold text-muted"
        >
          {t('assistant.price.skip')}
        </button>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
        {question.offerRemember && (
          <label className="flex min-h-9 items-center gap-2 text-xs text-secondary">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)}
              className="h-4 w-4 accent-brand" />
            {t('assistant.price.rememberPrice')}
          </label>
        )}
        <button type="button" disabled={busy} onClick={onPick}
          className="min-h-9 text-xs font-semibold text-brand-dark underline decoration-dotted underline-offset-2">
          {t('assistant.price.fromCatalog')}
        </button>
      </div>
    </div>
  );
}
