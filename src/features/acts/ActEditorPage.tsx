import { useEffect, useMemo, useRef, useState } from 'react';
import { useProject } from '@/features/projects/useProjects.ts';
import { ReadOnlyObjectBanner } from '@/features/plan/ReadOnlyObjectBanner.tsx';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/Button.tsx';
import { EmptyState } from '@/components/EmptyState.tsx';
import { ErrorState } from '@/components/ErrorState.tsx';
import { useOnline } from '@/lib/useOnline.ts';
import { Input } from '@/components/Input.tsx';
import { Select } from '@/components/Select.tsx';
import { Checkbox } from '@/components/Checkbox.tsx';
import { Spinner } from '@/components/Spinner.tsx';
import { ConfirmDialog } from '@/components/ConfirmDialog.tsx';
import { Modal } from '@/components/Modal.tsx';
import { InfoPopover } from '@/components/InfoPopover.tsx';
import { ActionMenu, ActionMenuItem } from '@/components/ActionMenu.tsx';
import { Section } from '@/components/Section.tsx';
import { Badge } from '@/components/Badge.tsx';
import { toast } from '@/hooks/useToast.ts';
import { useLeaveGuard } from '@/hooks/useLeaveGuard.ts';
import { toAppError } from '@/api/errors.ts';
import { track } from '@/lib/posthog.ts';
import { actsApi } from '@/api/acts.ts';
import { reservePdfTab } from '@/lib/openPdfTab.ts';
import { formatMoney, formatMoneyExact, formatAmount } from '@/lib/format.ts';
import { parseMoney, parseQuantity, roundMoney, roundQuantity, sumMoney } from '@/lib/decimal.ts';
import { estimateName } from '@/features/estimate/estimateName.ts';
import { CatalogAutocomplete } from '@/features/estimate/CatalogAutocomplete.tsx';
import { CatalogPicker } from '@/features/catalog/CatalogPicker.tsx';
import { routes } from '@/lib/config.ts';
import { newUuid } from '@/lib/uuid.ts';
import {
  useAct, useActProgress, useCreateAct, useUpdateActHeader, useReplaceActItems, useSignActOffline,
  useDeleteAct, useActsInvalidator, useMakeActInterim,
} from './useActs.ts';
import { isoDay } from './useNewAct.ts';
import { useEconomy } from '@/features/economy/useEconomy.ts';
import { ActReceiptsSection, billedOf } from './ActReceiptsSection.tsx';
import { ActPhotosSection } from './ActPhotosSection.tsx';
import { useMe } from '@/features/auth/useMe.ts';
import { flushOutbox } from '@/lib/outbox/outbox.ts';
import {
  actReceiptsStillQueued, actReceiptsStuck, dropQueuedReceiptsOfAct, mergeQueuedReceipts,
  usePendingActReceipts,
} from './offlineReceipts.ts';
import { ActShareSheet } from './ActShareSheet.tsx';
import { ActNextStep } from './ActNextStep.tsx';
import { isSenderNameRequired, senderSheetStore, useSenderGate } from '@/features/sender/senderGate.ts';
import { ACT_UNITS } from '@/api/types.ts';
import { ACT_STATUS_VARIANT } from '@/lib/labels.ts';
import type {
  ActProgressLine, ItemType, Unit, WorkActItemLine, WorkActItemResponse, WorkActKind,
} from '@/api/types.ts';

const ADDITIONAL_WARNED_KEY = 'majstr-acts-additional-warned';

/** Group key for act lines whose estimate can no longer be named (the FK is ON DELETE SET NULL). */
const ACT_OWN_LINES = 'act';

/**
 * Review P-35. An unreadable field is NOT zero. «1 200», «12а» and «-5» all used to come out as
 * 0 ₴ in silence — an additional-work price signed as a free line, a credited advance that
 * vanished, a quantity that took its whole position out of the act. These answer `null`, the row
 * says so, and Save/«Підписати» stay shut until it reads. Blank stays 0: «nothing here» is an
 * answer a master gives on purpose, not a typo.
 */
const qtyOf = (s: string): number | null =>
  s.trim() === '' ? 0 : parseQuantity(s, { allowZero: true });
const moneyOf = (s: string): number | null =>
  s.trim() === '' ? 0 : parseMoney(s, { allowZero: true });
/** What to SHOW while a field is still wrong — the control it sits on is flagged red meanwhile. */
const num = (s: string): number => qtyOf(s) ?? 0;
const money = (s: string): number => moneyOf(s) ?? 0;

interface Additional { name: string; type: ItemType; unit: Unit; unitPrice: string; quantity: string; }

/** Lines of one estimate, sub-grouped by category in encounter order — the same estimate→category
 *  shape the act PDF prints, so the editor and the document read alike. */
function categorize(lines: ActProgressLine[]): [string, ActProgressLine[]][] {
  const map = new Map<string, ActProgressLine[]>();
  for (const line of lines) {
    const c = (line.category ?? '').trim();
    const list = map.get(c) ?? [];
    list.push(line);
    map.set(c, list);
  }
  return [...map.entries()];
}

/** Everything the editor can change, serialized — the dirty check is «snapshot now ≠ snapshot at
 *  seed/last save». One function for both sides so the serialization can never drift apart. */
/**
 * The numbers as NUMBERS, so a snapshot says what was entered rather than how it was typed.
 *
 * <p>«12,5» and «12.5» are one quantity, and the server answers with the dot — so re-seeding from a
 * save the master had typed with a comma marked the form dirty on arrival, and the leave guard
 * asked about changes nobody had made (review P-50). `null` for an unreadable field is kept
 * distinct from a blank one: those are two different states and Save refuses one of them.</p>
 */
const normalizedQty = (qty: Record<string, string>) =>
  Object.fromEntries(Object.entries(qty).map(([k, v]) => [k, v.trim() === '' ? '' : parseQuantity(v, { allowZero: true })]));
const normalizedAdditional = (rows: Additional[]) => rows.map((a) => ({
  name: a.name.trim(), type: a.type, unit: a.unit,
  unitPrice: a.unitPrice.trim() === '' ? '' : parseMoney(a.unitPrice, { allowZero: true }),
  quantity: a.quantity.trim() === '' ? '' : parseQuantity(a.quantity, { allowZero: true }),
}));
const normalizedMoney = (advance: string) =>
  (advance.trim() === '' ? '' : parseMoney(advance, { allowZero: true }));

function formSnapshot(s: {
  kind: WorkActKind; title: string; issuedAt: string; periodFrom: string; periodTo: string;
  contractRef: string; advance: string; showMaterials: boolean; showCumulative: boolean;
  receiptsToExpenses: boolean; showReceiptPhotos: boolean;
  qty: Record<string, string>; additional: Additional[];
}): string {
  return JSON.stringify({
    ...s,
    title: s.title.trim(),
    contractRef: s.contractRef.trim(),
    advance: normalizedMoney(s.advance),
    qty: normalizedQty(s.qty),
    additional: normalizedAdditional(s.additional),
  });
}

/** The MONEY half of that form — the only part the totals are computed from. Kept apart because a
 *  retitled act is not a re-priced one: the auto-title alone makes every untitled draft read as
 *  drifted, and the server's own figures would then never be the ones shown. */
function moneySnapshot(s: {
  advance: string; showMaterials: boolean;
  qty: Record<string, string>; additional: Additional[];
}): string {
  return JSON.stringify({
    advance: normalizedMoney(s.advance),
    showMaterials: s.showMaterials,
    qty: normalizedQty(s.qty),
    additional: normalizedAdditional(s.additional),
  });
}

/** Create/edit screen for one work act (acts iteration). Loads the act + the object's progress
 *  (each SIGNED-estimate line with done-so-far/remaining), lets the master tick lines (a tick fills
 *  the whole remainder) and add off-estimate works, then saves quantities + header. */
export function ActEditorPage() {
  const { id = '' } = useParams();
  const [searchParams] = useSearchParams();
  // Generated from one estimate's «Згенерувати акт» → scope the editor to that estimate only; from the
  // Acts tab → no scope, every SIGNED estimate is offered.
  const scopeEstimate = searchParams.get('scope');
  const navigate = useNavigate();
  const { t } = useTranslation();
  const online = useOnline();
  const ensureSender = useSenderGate();

  // «/acts/new»: the act has no server row yet — «Зберегти» is what creates it (master feedback:
  // «кожен раз коли ми натиснули Новий акт і повернулись назад, то акт вже створюється»). Its
  // defaults come from the query string, since there is nothing to load them from.
  const isNew = id === '';
  const act = useAct(id);
  const create = useCreateAct(searchParams.get('project') ?? '');
  const projectId = isNew ? (searchParams.get('project') ?? '') : (act.data?.projectId ?? '');
  const progress = useActProgress(projectId, Boolean(projectId));
  const updateHeader = useUpdateActHeader(id, projectId);
  const replaceItems = useReplaceActItems(id, projectId);
  const signOffline = useSignActOffline(id, projectId);
  const deleteAct = useDeleteAct(projectId);
  const makeInterim = useMakeActInterim(projectId);
  // The new act's id exists only after create() answers, so its refresh can't ride an id-bound hook.
  const invalidateAct = useActsInvalidator(projectId);
  // Stable across re-renders: a double tap on «Зберегти» must replay the SAME create, not mint a
  // second numbered act on the object.
  const newActUuid = useRef<string | null>(null);

  const signed = act.data?.status === 'SIGNED';
  const sent = act.data?.status === 'SENT';
  // A view-only object (FREE past its first objects, iteration-read-only-objects) shows its acts the
  // way a signed act is shown: read, share, PDF — no edit. The server refuses a change as well.
  const project = useProject(projectId);
  const objectReadOnly = project.data?.readOnly === true;
  const locked = signed || objectReadOnly;
  const me = useMe();

  // ---- header form + entered quantities (seeded once when data arrives) ----
  const [kind, setKind] = useState<WorkActKind>('INTERIM');
  // Stage name. While the master hasn't touched it, the field mirrors the auto-title (the single
  // category all selected lines share); the first keystroke or chip tap makes it his.
  const [title, setTitle] = useState('');
  const [titleEdited, setTitleEdited] = useState(false);
  const [issuedAt, setIssuedAt] = useState('');
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState('');
  const [contractRef, setContractRef] = useState('');
  const [advance, setAdvance] = useState('');
  const [showMaterials, setShowMaterials] = useState(true);
  // false, matching the server-side default — seeding overwrites it, but the pre-seed flash
  // shouldn't advertise a block the act won't render.
  const [showCumulative, setShowCumulative] = useState(false);
  // Receipts are pass-through money: booking them as MATERIALS expenses on sign keeps profit
  // honest. Off for the master who already logs his receipts in the expense journal.
  const [receiptsToExpenses, setReceiptsToExpenses] = useState(true);
  // PDF-appendix-only (master feedback): the portal always shows the photos.
  const [showReceiptPhotos, setShowReceiptPhotos] = useState(true);
  const [qty, setQty] = useState<Record<string, string>>({}); // estimateItemId → quantity
  const [additional, setAdditional] = useState<Additional[]>([]);
  const [catalogPicker, setCatalogPicker] = useState(false);
  const [seeded, setSeeded] = useState(false);
  const [signOpen, setSignOpen] = useState(false);
  // The WHOLE signature — the receipt flush, the save and the sign itself — not only its last request:
  // the button span only the sign, so for seconds the dialog looked idle and could be closed.
  const [signing, setSigning] = useState(false);
  const [signerName, setSignerName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmInterim, setConfirmInterim] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  // The act the share sheet addresses — a new act's id exists only once «Зберегти і надіслати» made it.
  const [shareId, setShareId] = useState<string | null>(null);
  // «Спершу збережемо»: what waits for the master's yes — the act he hands over is the one on screen.
  const [saveFirst, setSaveFirst] = useState<'share' | 'pdf' | null>(null);
  // The form as it was seeded or last saved — the reference the dirty check compares against.
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [savedMoney, setSavedMoney] = useState<string | null>(null);

  useEffect(() => {
    if (seeded || !isNew) return;
    // A brand-new act: today's date, the period start the caller computed off the object's acts,
    // everything else at its server-side default. No snapshot reference is set — an unsaved act is
    // «dirty» by definition, so leaving always asks.
    const today = isoDay(new Date());
    setIssuedAt(today);
    setPeriodFrom(searchParams.get('from') ?? today);
    setPeriodTo(today);
    setSeeded(true);
  }, [isNew, seeded, searchParams]);

  /**
   * The client signed while this editor was open (review P-38).
   *
   * <p>Seeding runs once, so the form went on holding whatever the master had typed — under a
   * SIGNED badge, on a document that is now immutable. Re-seed from the server and say what
   * happened: anything he had not saved did not make it into what the client accepted, and
   * discovering that from a 409 on the next Save is finding out too late.</p>
   */
  // «Зберегти і надіслати» on a new act lands here on the act's real URL — open what was asked for.
  const location = useLocation();
  const shareOnArrival = !isNew && (location.state as { share?: boolean } | null)?.share === true;
  useEffect(() => {
    if (!shareOnArrival) return;
    setShareId(id);
    setShareOpen(true);
    void navigate(location.pathname + location.search, { replace: true, state: null });
  }, [shareOnArrival, id, navigate, location.pathname, location.search]);

  const wasSigned = useRef(false);
  const selfSigning = useRef(false);
  const handingOver = useRef(false); // see `once` below
  useEffect(() => {
    if (!seeded || isNew) return;
    if (signed && !wasSigned.current) {
      wasSigned.current = true;
      // Our own signature is not news; edits the master had not saved when the CLIENT signed are.
      if (unsavedRef.current && !selfSigning.current) toast.info(t('acts.signedWhileEditing'));
      setSeeded(false); // the effect below re-reads the server's own figures
    }
    if (!signed) wasSigned.current = false;
  }, [signed, seeded, isNew, t]);

  useEffect(() => {
    if (seeded || !act.data) return;
    const a = act.data;
    setKind(a.kind);
    setTitle(a.title ?? '');
    setTitleEdited(Boolean(a.title)); // an explicit saved name stays put; empty stays on auto
    setIssuedAt(a.issuedAt);
    setPeriodFrom(a.periodFrom);
    setPeriodTo(a.periodTo);
    setContractRef(a.contractRef ?? '');
    setAdvance(a.advanceOffset == null ? '' : String(a.advanceOffset));
    setShowMaterials(a.showMaterials);
    setShowCumulative(a.showCumulative);
    setReceiptsToExpenses(a.receiptsToExpenses);
    setShowReceiptPhotos(a.showReceiptPhotos);
    const seededQty: Record<string, string> = {};
    const seededAdditional: Additional[] = [];
    for (const it of a.items) {
      // An ADJUSTMENT has no estimateItemId either (B-55), so it would fall into «Додаткові роботи»
      // and be saved straight back as an off-estimate work — billing the estimate's own discount a
      // second time, in the ADDENDUM. The server authors it; the editor only shows the figure.
      if (it.lineKind === 'ADJUSTMENT') continue;
      if (it.estimateItemId) seededQty[it.estimateItemId] = String(it.quantity);
      else seededAdditional.push({ name: it.name, type: it.type, unit: it.unit, unitPrice: String(it.unitPrice), quantity: String(it.quantity) });
    }
    setQty(seededQty);
    setAdditional(seededAdditional);
    setSavedSnapshot(formSnapshot({
      kind: a.kind, title: a.title ?? '', issuedAt: a.issuedAt, periodFrom: a.periodFrom,
      periodTo: a.periodTo, contractRef: a.contractRef ?? '',
      advance: a.advanceOffset == null ? '' : String(a.advanceOffset),
      showMaterials: a.showMaterials, showCumulative: a.showCumulative,
      receiptsToExpenses: a.receiptsToExpenses, showReceiptPhotos: a.showReceiptPhotos,
      qty: seededQty, additional: seededAdditional,
    }));
    setSavedMoney(moneySnapshot({
      advance: a.advanceOffset == null ? '' : String(a.advanceOffset),
      showMaterials: a.showMaterials, qty: seededQty, additional: seededAdditional,
    }));
    setSeeded(true);
  }, [act.data, seeded]);

  /**
   * The lines the editor works from (review P-34). WHERE they come from is not the same question
   * before and after the signature.
   *
   * A SIGNED act is a document, not a view of the estimate: it renders its OWN items, at the price
   * and the quantity the client signed. The progress feed cannot serve it — the feed deliberately
   * skips every estimate that is no longer counted in the economy, and a signed parent stops being
   * counted the moment its duplicate is signed, so a signed act on one opened EMPTY, with
   * «Разом 0,00» printed under a document the client had already accepted.
   *
   * A DRAFT or SENT act reads the live feed instead, because the feed is what the SERVER will
   * write: an estimate-linked line takes its price, unit and quantity cap from the estimate at save
   * time (B-56), so showing the frozen copy would disagree with the figure about to be saved. What
   * the act already holds is still never thrown away — a saved line the feed no longer offers is
   * added BACK at its own frozen price, so it is shown and re-saved instead of silently un-billing
   * work the master had entered and the client may have already been shown.
   */
  const actLines = useMemo<ActProgressLine[]>(() => {
    const meta = new Map<string, { name: string | null; createdAt: string }>();
    for (const l of progress.data?.lines ?? []) {
      meta.set(l.estimateId, { name: l.estimateName, createdAt: l.estimateCreatedAt });
    }
    const fromItem = (it: WorkActItemResponse, estimateItemId: string): ActProgressLine => {
      const m = it.estimateId ? meta.get(it.estimateId) : undefined;
      return {
        estimateId: it.estimateId ?? ACT_OWN_LINES,
        // Nothing left to name it with (the estimate FK is ON DELETE SET NULL, and an un-counted
        // estimate is absent from the feed): say where the lines DO come from rather than invent a
        // «Кошторис від …» that opens nothing.
        estimateName: m ? m.name : t('acts.linesFromAct'),
        estimateCreatedAt: m?.createdAt ?? '',
        estimateItemId, type: it.type, name: it.name, category: it.category, unit: it.unit,
        unitPrice: it.unitPrice,
        // The act's own arithmetic, so the line still reads as progress: what earlier acts closed,
        // what THIS one closes, and the sum of the two as the position it was cut from.
        estimateQuantity: it.cumulativeBefore + it.quantity,
        done: it.cumulativeBefore,
        remaining: it.quantity,
      };
    };
    const saved = (act.data?.items ?? []).filter((it) => it.lineKind !== 'ADJUSTMENT');
    const own = (it: WorkActItemResponse): ActProgressLine[] =>
      it.estimateItemId ? [fromItem(it, it.estimateItemId)] : [];
    if (signed) return saved.flatMap(own);
    const live = (progress.data?.lines ?? [])
      .filter((l) => !scopeEstimate || l.estimateId === scopeEstimate);
    const offered = new Set(live.map((l) => l.estimateItemId));
    const orphans = saved.flatMap((it) =>
      it.estimateItemId && !offered.has(it.estimateItemId) ? own(it) : []);
    return [...live, ...orphans];
  }, [signed, act.data, progress.data, scopeEstimate, t]);

  // Grouped by estimate, the same shape as the act PDF. When scoped to one estimate (generated from
  // its «Згенерувати акт») only that estimate's positions are offered; unscoped (from the Acts tab),
  // every SIGNED estimate is — the filter lives in `actLines`, so nothing can be scoped away after
  // it was saved.
  const groups = useMemo(() => {
    const byEstimate = new Map<string, { name: string; lines: ActProgressLine[] }>();
    for (const line of actLines) {
      const g = byEstimate.get(line.estimateId)
        ?? { name: estimateName(line.estimateName, line.estimateCreatedAt), lines: [] };
      g.lines.push(line);
      byEstimate.set(line.estimateId, g);
    }
    return [...byEstimate.entries()];
  }, [actLines]);

  // Every SIGNED-estimate line by name → the estimates that carry it. An off-estimate «додаткова»
  // line whose name matches one warns the master it already lives in a real estimate (where it can be
  // ticked as done instead of added loose) — he decides. Spans ALL estimates, even hidden ones.
  const estimatesByLineName = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const line of progress.data?.lines ?? []) {
      const key = line.name.trim().toLowerCase();
      if (!key) continue;
      const set = map.get(key) ?? new Set<string>();
      set.add(estimateName(line.estimateName, line.estimateCreatedAt));
      map.set(key, set);
    }
    return map;
  }, [progress.data]);

  // Every field that has to READ before the act can be written. A wholly blank additional row is
  // not an error — it is the empty row the «+» just added; a row with anything in it must read.
  const qtyErrors = useMemo(() => {
    const bad = new Set<string>();
    for (const [key, raw] of Object.entries(qty)) if (qtyOf(raw) === null) bad.add(key);
    return bad;
  }, [qty]);
  const additionalErrors = useMemo(() => {
    const bad = new Set<number>();
    additional.forEach((a, i) => {
      if (a.name.trim() === '' && a.quantity.trim() === '' && a.unitPrice.trim() === '') return;
      if (qtyOf(a.quantity) === null || moneyOf(a.unitPrice) === null) bad.add(i);
    });
    return bad;
  }, [additional]);
  const advanceInvalid = moneyOf(advance) === null;
  // «з 20.10 по 19.10» reached signed acts and the client's portal: nothing checked the order. ISO
  // dates compare as text. The server refuses it too (WORK_ACT_PERIOD_ORDER).
  const periodInvalid = periodFrom !== '' && periodTo !== '' && periodFrom > periodTo;
  const invalid = qtyErrors.size > 0 || additionalErrors.size > 0 || advanceInvalid || periodInvalid;

  // WYSIWYG (review fix): the act contains exactly what the editor shows. With «Показувати
  // матеріали» off, MATERIAL estimate lines are hidden — so they must not count into the total nor
  // be saved, or an invisible position would still be billed (entered quantities are kept in state,
  // so ticking the box back restores them). Additional works always count: the master added them
  // explicitly and their section never hides.
  //
  // Each line is rounded to the kopeck and the sum is added IN kopecks (review P-34/P-39): the
  // server stores every line at scale 2 and adds those, so a float chain here drifts away from the
  // figure the client is about to sign — on the one screen that exists to show that figure.
  const total = useMemo(() => {
    const parts: number[] = [];
    for (const line of actLines) {
      if (!showMaterials && line.type === 'MATERIAL') continue;
      parts.push(num(qty[line.estimateItemId] ?? '') * line.unitPrice);
    }
    for (const a of additional) parts.push(num(a.quantity) * money(a.unitPrice));
    return sumMoney(parts);
  }, [qty, additional, actLines, showMaterials]);
  // What would still be open on the WHOLE object after this act (iteration-final-act, owner
  // 2026-12-09): every counted signed estimate's position, less acts and manual marks (the progress
  // feed's `remaining`), less what this act closes. A FINAL act closes the object, so it is offered
  // only when this comes to zero — the server refuses it at publish and at the paper signature too.
  // From the unscoped feed on purpose: an act opened from one estimate still closes the object.
  const openAfterAct = useMemo(() => {
    const parts: number[] = [];
    for (const line of progress.data?.lines ?? []) {
      const own = showMaterials || line.type !== 'MATERIAL' ? num(qty[line.estimateItemId] ?? '') : 0;
      const left = line.remaining - own;
      if (left > 0) parts.push(left * line.unitPrice);
    }
    return sumMoney(parts);
  }, [progress.data, qty, showMaterials]);
  const finalBlocked = !locked && openAfterAct > 0;

  // «Знижка/надбавка за кошторисом» (B-55): the estimate's own «% від кошторису», prorated by what
  // this act closes. The SERVER authors it on every save — the editor cannot recompute it (the
  // progress endpoint deliberately drops «%» lines, they have no quantity to close), so it shows
  // the figure from the last save and says so while the quantities are dirty. Leaving it out
  // altogether is the one thing that is not an option: it would show a −10 % estimate's act at its
  // gross price, which is 2 000 ₴ the client never agreed to.
  const adjustments = (act.data?.items ?? []).filter((i) => i.lineKind === 'ADJUSTMENT');
  const adjustmentsTotal = sumMoney(adjustments.map((i) => i.lineTotal));
  const billedTotal = sumMoney([total, adjustmentsTotal]);
  // Shown in the «Додаткові роботи» panel header — the one figure that says whether the block is
  // worth opening on a phone.
  const additionalTotal = useMemo(
    () => sumMoney(additional.map((a) => num(a.quantity) * money(a.unitPrice))), [additional]);
  // Receipts are saved the moment they are added, so they come straight off the loaded act — they
  // are money the client owes on this act, hence inside «До сплати», not a decorative appendix.
  //
  // Merged with whatever the phone is still carrying (offline-act-receipts) HERE, at the one place
  // both the panel and this page's «До сплати» read from: a receipt photographed in a basement is
  // money the master has already spent, and a total that quietly ignores it until the queue drains
  // is the same lie in the opposite direction as losing the photo.
  const { queued, rejected, refresh: refreshQueued } = usePendingActReceipts(id);
  const receipts = mergeQueuedReceipts(act.data?.receipts ?? [], queued);
  // Itemized receipts are reference-only — their positions already bill the money as act lines.
  // `billedOf` (not `amount`) — a partial return must reach «До сплати» here exactly as it reaches
  // the receipts panel's own subtotal and the server's `payable`.
  const receiptsTotal = sumMoney(receipts.filter((r) => !r.itemized).map((r) => billedOf(r)));
  const payable = Math.max(0, sumMoney([billedTotal, receiptsTotal, -money(advance)]));

  // What «Зараховано авансу» is FOR, said in the object's own numbers instead of left to the
  // master's memory: money the client has already paid that no SIGNED act has accepted yet
  // (`received − acceptedByActs` — the same figure the economy tab shows as «Невідпрацьований
  // аванс»). It nets itself across acts: an advance credited on an earlier act is accepted work
  // there, so the remainder shrinks on its own — which is the one guard against crediting the
  // same advance twice. `null` while the economy is unknown (loading/offline) — then the field
  // simply says nothing rather than guessing.
  const economy = useEconomy(projectId);
  const unearnedAdvance = useMemo(() => {
    const a = economy.data?.acts;
    if (!a) return null;
    // WORK-only money, never gross «Отримано» (review P-40) — and `acts.received` already IS that:
    // since the object-money iteration the server sends `MaterialRefundSplit.workPaid` there. It
    // used to subtract `materials.refundApplied` here as well, which took the client's material
    // money off TWICE: 10 000 ₴ завдаток + 5 000 ₴ «на матеріал» offered «Зарахувати 5 000» while
    // the economy tab said «Невідпрацьований аванс 10 000» (lesson-3 rehearsal, 2026-12-07).
    // Work closed by hand («Закрити позиції», V236) already used up that much of the advance.
    return Math.max(0, a.received - a.acceptedByActs - (a.acceptedManually ?? 0));
  }, [economy.data]);
  // Never more than this act is worth — `payable` floors at 0 anyway, and offering to credit more
  // than the act bills would read as «the rest carries over», which nothing implements.
  const advanceSuggestion = roundMoney(Math.min(unearnedAdvance ?? 0, billedTotal + receiptsTotal));

  // Auto-title (master feedback): when every selected estimate line shares ONE category, that
  // category IS the act's stage name — offer it live until the master types his own.
  const autoTitle = useMemo(() => {
    const cats = new Set<string>();
    for (const line of actLines) {
      if (!showMaterials && line.type === 'MATERIAL') continue;
      if (num(qty[line.estimateItemId] ?? '') <= 0) continue;
      cats.add((line.category ?? '').trim());
    }
    return cats.size === 1 ? [...cats][0] : '';
  }, [qty, actLines, showMaterials]);
  const effectiveTitle = titleEdited ? title : autoTitle;

  // Name suggestions = the object's own estimate categories (Демонтаж, Штукатурні роботи, …) —
  // the master's real vocabulary, no hardcoded template list to maintain.
  const titleSuggestions = useMemo(() => {
    const seen: string[] = [];
    for (const line of actLines) {
      if (line.remaining <= 0) continue; // a fully closed stage is not a name for the NEXT act
      const c = (line.category ?? '').trim();
      if (c && !seen.includes(c)) seen.push(c);
    }
    return seen.slice(0, 8);
  }, [actLines]);

  // Dirty = the form drifted from its seeded/last-saved snapshot. A signed act is read-only, so it
  // can never be dirty; before seeding there is nothing to lose. Uses the EFFECTIVE title, so the
  // auto-title counts as a pending change exactly when it would be saved.
  const currentSnapshot = formSnapshot({
    kind, title: effectiveTitle, issuedAt, periodFrom, periodTo, contractRef, advance,
    showMaterials, showCumulative, receiptsToExpenses, showReceiptPhotos, qty, additional,
  });
  const currentMoney = moneySnapshot({ advance, showMaterials, qty, additional });
  // An unsaved new act is dirty by definition: there is no server row behind it, so leaving always
  // asks (master feedback — a mistaken tap used to leave a real numbered act on the object).
  const dirty = seeded && !signed
    && (isNew || (savedSnapshot !== null && currentSnapshot !== savedSnapshot));

  // Review P-34. Once the form is exactly what the server holds and nothing is still queued on the
  // phone, the SERVER's own figures are the ones shown — they are what the PDF prints, what the
  // portal shows the client and what the economy counts, and the editor recomputing its own answer
  // beside them is how the two quietly disagree. `total` there is the sum of EVERY stored line, the
  // B-55 adjustment included, so the «Разом» row takes it back out and the adjustment keeps its
  // own row underneath. While the form IS dirty the local arithmetic is the only honest answer:
  // it is showing money that has not been saved yet.
  const moneyClean = seeded && !isNew && savedMoney !== null && currentMoney === savedMoney;
  const serverTotals = moneyClean && !act.isFetching && queued.size === 0 ? act.data ?? null : null;
  const shownTotal = serverTotals ? roundMoney(serverTotals.total - adjustmentsTotal) : total;
  const shownReceiptsTotal = serverTotals ? serverTotals.receiptsTotal : receiptsTotal;
  const shownPayable = serverTotals ? serverTotals.payable : payable;
  // In-app back/swipe with unsaved edits → a ConfirmDialog instead of silent loss (review fix).
  // The ref lets the post-delete navigation pass through: the entity is gone, there is nothing
  // left to save, and the guard would otherwise fire before React re-renders with dirty=false.
  const skipLeaveGuard = useRef(false);
  const leaveBlocker = useLeaveGuard(dirty, skipLeaveGuard);
  // Read by the «client signed while you were editing» effect above, which must not re-run every
  // time a digit is typed (review P-63). NOT `dirty`: that one is false the moment the act reads
  // SIGNED, so the toast could never fire. This asks only whether the form drifted from what was
  // last saved, and is written in an effect declared AFTER that one — so on the render where the
  // status flips, the signature effect still reads the value from before it.
  const unsaved = seeded && !isNew && savedSnapshot !== null && currentSnapshot !== savedSnapshot;
  const unsavedRef = useRef(false);
  useEffect(() => { unsavedRef.current = unsaved; }, [unsaved]);

  // At least one line with a quantity — the gate for signing (mirrors the backend's empty-act
  // guard: a SIGNED act is immutable and undeletable, so an empty one must never get that far).
  const hasLines = useMemo(() => {
    for (const line of actLines) {
      if (!showMaterials && line.type === 'MATERIAL') continue;
      if (num(qty[line.estimateItemId] ?? '') > 0) return true;
    }
    return additional.some((a) => num(a.quantity) > 0 && a.name.trim() !== '');
  }, [qty, additional, actLines, showMaterials]);

  // Every state below keeps a way OUT (review P0-6): this is a full-screen route, and in the
  // installed PWA on an iPhone a spinner or an error with no «←» could only be left by killing the
  // app. Without the act there is no object to go back to, so history (or the objects list) it is.
  const goBack = () => {
    if (projectId) void navigate(routes.project(projectId) + '?tab=acts');
    // The ROUTER's index, not `history.length`: that counts other sites and the entries an open
    // sheet pushes (review P1-1), so «back» could leave the app or land on nothing.
    else if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) void navigate(-1);
    else void navigate(routes.projects);
  };
  const waitingForAct = !isNew && !act.data;
  const waitingForProgress = Boolean(projectId) && !progress.data;
  if (waitingForAct || waitingForProgress) {
    const failed = (waitingForAct && act.isError) || (waitingForProgress && progress.isError);
    return (
      <div>
        <div className="mb-3 flex items-center gap-2">
          <button type="button" onClick={goBack} aria-label={t('common.back')}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-sunken text-lg text-primary">←</button>
        </div>
        {!online ? (
          // Offline a query never made on this device is PAUSED, not failed — it would spin forever.
          <EmptyState icon="📶" title={t('acts.offlineNotCachedTitle')} text={t('acts.offlineNotCached')}
            action={<Button onClick={() => { void act.refetch(); void progress.refetch(); }}>{t('common.retry')}</Button>} />
        ) : failed ? (
          <ErrorState error={act.error ?? progress.error} title={t('acts.loadError')}
            onRetry={() => { void act.refetch(); void progress.refetch(); }} />
        ) : (
          <div className="py-16 text-center text-brand"><Spinner /></div>
        )}
      </div>
    );
  }

  const toggleLine = (line: ActProgressLine) => {
    setQty((q) => {
      const next = { ...q };
      if (num(next[line.estimateItemId] ?? '') > 0) delete next[line.estimateItemId];
      else next[line.estimateItemId] = String(line.remaining);
      return next;
    });
  };

  // Group tick (master feedback): one tap selects a whole work stage — every line of the category
  // fills its remainder (manually typed quantities are left as typed); tapping a fully selected
  // group clears it.
  const toggleCategory = (lines: ActProgressLine[]) => {
    setQty((q) => {
      const next = { ...q };
      const fillable = lines.filter((l) => l.remaining > 0);
      const allTicked = fillable.length > 0
        && fillable.every((l) => num(next[l.estimateItemId] ?? '') > 0);
      if (allTicked) {
        for (const l of lines) delete next[l.estimateItemId];
      } else {
        for (const l of fillable) {
          if (num(next[l.estimateItemId] ?? '') <= 0) next[l.estimateItemId] = String(l.remaining);
        }
      }
      return next;
    });
  };

  const buildItems = (): WorkActItemLine[] => {
    const lines: WorkActItemLine[] = [];
    for (const line of actLines) {
      if (!showMaterials && line.type === 'MATERIAL') continue; // hidden ⇒ not in the act (WYSIWYG)
      const q = num(qty[line.estimateItemId] ?? '');
      if (q > 0) {
        lines.push({
          estimateItemId: line.estimateItemId, estimateId: line.estimateId, type: line.type,
          name: line.name, category: line.category, unit: line.unit, unitPrice: line.unitPrice, quantity: q,
        });
      }
    }
    for (const a of additional) {
      if (num(a.quantity) > 0 && a.name.trim()) {
        lines.push({
          estimateItemId: null, estimateId: null, type: a.type, name: a.name.trim(),
          category: null, unit: a.unit, unitPrice: money(a.unitPrice), quantity: num(a.quantity),
        });
      }
    }
    return lines;
  };

  const headerRequest = () => ({
    kind, issuedAt, periodFrom, periodTo,
    title: effectiveTitle.trim() || null,
    contractRef: contractRef.trim() || null,
    advanceOffset: advance.trim() === '' ? null : money(advance),
    showMaterials, showCumulative,
  });

  /**
   * Write header + lines and answer with the id the act now lives under. On «/acts/new» this is
   * where the act is BORN — «Новий акт» only opens the editor, so a mistaken tap and a Back leave
   * nothing behind. The two receipt toggles are update-only fields; they can't have been touched on
   * a new act (the receipts section needs a saved row), so create sends the header alone.
   */
  const persist = async (): Promise<string> => {
    if (!isNew) {
      await updateHeader.mutateAsync({ ...headerRequest(), receiptsToExpenses, showReceiptPhotos });
      await replaceItems.mutateAsync({ items: buildItems() });
      return id;
    }
    newActUuid.current ??= newUuid(); // X-Entity-Uuid — a retried create must not double-number
    const created = await create.mutateAsync({ req: headerRequest(), id: newActUuid.current });
    await actsApi.replaceItems(created.id, { items: buildItems() });
    // «Новий акт» creates nothing — THIS is where an act is born, and it is the only place, so
    // «Зберегти» and «Підписати» both count once each through the door they already share. Counted
    // only once the LINES have landed as well: fired before them, a failed `replaceItems` left
    // PostHog holding an act the master never got, against a backend that records the real one.
    track('act_created');
    invalidateAct(created.id);
    return created.id;
  };

  const onSave = async () => {
    // Review P-35. Nothing is written while a field cannot be read: mapping it to 0 saved an
    // additional work as a free line and credited an advance that vanished, both silently, both
    // into a document the client is about to sign.
    if (invalid) {
      toast.error(t('acts.fixFields'));
      return;
    }
    try {
      const savedId = await persist();
      setSavedSnapshot(currentSnapshot); // the form as sent is now the saved reference
      setSavedMoney(currentMoney);
      toast.success(t('acts.saved'));
      if (isNew) {
        // The act has a row now: move onto its real URL so receipts, share and PDF address it.
        // Nothing is left unsaved, so the leave guard must let this navigation through.
        skipLeaveGuard.current = true;
        void navigate(routes.act(savedId), { replace: true });
      }
    } catch (err) {
      toast.error(toAppError(err).message);
    }
  };

  /**
   * A receipt the phone is still carrying may not be left out of a signature (review P-36).
   *
   * <p>Queued receipts are shown and counted into «До сплати» — correctly: the money left the
   * master's pocket. But the act is signed SERVER-side, so a receipt still in the queue is simply
   * absent from the document, from its `doc_hash` and from the ADDENDUM — the screen said 4 800 ₴
   * and the client accepted 4 000 ₴. So: flush, and refuse while anything is left.</p>
   *
   * <p>A REFUSED (blocked) receipt is a different answer and gets a different one: flushing will
   * never move it, so it is the master's to resolve in the sync sheet. It is excluded from the
   * totals for the same reason — it is money the server has said no to.</p>
   */
  const queuedReceiptsClear = async (): Promise<boolean> => {
    // Asked of the QUEUE, not of `queued` — that map is React state loaded a tick after the page
    // renders, so trusting it would let a signature through in exactly the window this guards.
    if (await actReceiptsStillQueued(id) === 0) return true;
    await flushOutbox();
    refreshQueued();
    const left = await actReceiptsStillQueued(id);
    if (left > 0) {
      // A stuck one will not move on a flush — say so, rather than «wait for the connection».
      const stuck = await actReceiptsStuck(id);
      toast.error(stuck > 0
        ? t('acts.receiptsStuck', { count: stuck })
        : t('acts.receiptsNotSent', { count: left }));
      return false;
    }
    invalidateAct(id);
    return true;
  };

  /**
   * One handover at a time (review P-63): a second tap during the pre-sign flush and save ran a
   * second save and a second sign, and the master read a 409 right after «підписано».
   */
  const once = (fn: () => Promise<void>) => async () => {
    if (handingOver.current) return;
    handingOver.current = true;
    try {
      await fn();
    } finally {
      handingOver.current = false;
    }
  };

  const onSign = once(async () => {
    if (!signerName.trim()) return;
    if (invalid) {
      toast.error(t('acts.fixFields'));
      return;
    }
    setSigning(true);
    try {
      await signNow();
    } finally {
      setSigning(false);
    }
  });

  const signNow = async () => {
    if (!(await queuedReceiptsClear())) return;
    selfSigning.current = true;
    try {
      // Persist current edits first so the signed act reflects the screen (creating it, if this is
      // still «/acts/new» — the master may fill an act and sign it in one sitting). Nothing changed
      // = nothing to write: two round trips the signature waited on for no reason.
      const actId = isNew || dirty ? await persist() : id;
      let signed;
      if (isNew) {
        signed = await actsApi.signOffline(actId, { signerName: signerName.trim() });
        invalidateAct(actId);
      } else {
        signed = await signOffline.mutateAsync(signerName.trim());
      }
      // The OFFLINE signature only — the master signing on the client's behalf, in their own
      // browser. A portal signature happens in the client's browser and is never measured.
      track('act_signed', { mode: 'offline' });
      setSavedSnapshot(currentSnapshot); // everything on screen is persisted (and now immutable)
      setSavedMoney(currentMoney);
      setSignOpen(false);
      toast.success(t('acts.signed'));
      if (signed.clientCopyWithheld) toast.info(t('acts.clientCopyNeedsVerifiedEmail'), 8000);
      if (isNew) {
        skipLeaveGuard.current = true;
        void navigate(routes.act(actId), { replace: true });
      }
    } catch (err) {
      selfSigning.current = false;
      if (isSenderNameRequired(err)) {
        // The cache said there was a name; the server disagrees — ask, and he signs again.
        setSignOpen(false);
        void senderSheetStore.request();
        return;
      }
      toast.error(toAppError(err).message);
    }
  };

  /**
   * Both doors that hand the act to someone ELSE go through the same gate (review P-37).
   *
   * <p>They used to read the STORED version: the share sheet publishes on open without saving, and
   * the PDF fetch is a GET. So a master who corrected a quantity and tapped «Поділитися» sent the
   * client a link to the old figures — signable — and the PDF he checked it against was the old one
   * too. Saving first is the only honest answer; a receipt still in the queue blocks it for the
   * same reason it blocks a signature.</p>
   */
  const beforeHandingOver = async (then: 'share' | 'pdf'): Promise<string | null> => {
    if (invalid) {
      toast.error(t('acts.fixFields'));
      return null;
    }
    // A new act has no receipts — they wait for its first save.
    if (!isNew && !(await queuedReceiptsClear())) return null;
    if (!isNew && !dirty) return id;
    try {
      const savedId = await persist();
      setSavedSnapshot(currentSnapshot);
      setSavedMoney(currentMoney);
      if (isNew) {
        // Born just now: onto its real URL, and the share sheet follows it there (`state.share`).
        skipLeaveGuard.current = true;
        void navigate(routes.act(savedId), { replace: true, state: then === 'share' ? { share: true } : null });
      }
      return savedId;
    } catch (err) {
      toast.error(toAppError(err).message);
      return null;
    }
  };

  /**
   * Share and PDF hand the act to someone else, so an unsaved one is ASKED about first (owner,
   * 2026-12-08) — «Зберегти і надіслати» in one tap, instead of a silent save or a hunt for the
   * button. The yes is a tap, so the PDF tab is still reserved inside it (iOS).
   */
  const handOver = (what: 'share' | 'pdf') => {
    if (invalid) {
      toast.error(t('acts.fixFields'));
      return;
    }
    if (isNew || dirty) setSaveFirst(what);
    else void (what === 'share' ? onShare() : onPdf());
  };

  // An unreadable field is caught BEFORE the signature sheet opens: the master types the client's
  // name, taps «Підписати» and only then learns nothing was saved. A receipt still in the queue is
  // refused in the same place and for the same reason (review P-36) — it is money on this screen
  // that the signature would leave out.
  const startSign = async () => {
    if (invalid) {
      toast.error(t('acts.fixFields'));
      return;
    }
    if (!hasLines) {
      toast.info(t('acts.emptyHint'));
      return;
    }
    if (!(await queuedReceiptsClear())) return;
    // A paper signature freezes the act and mails its copy: «Виконавець» needs a name (V190 review).
    // No reminder interrupts a signature.
    if ((await ensureSender(undefined, { remind: false })) === 'cancelled') return;
    setSignOpen(true);
  };

  const onShare = once(async () => {
    // The act's link carries his name (V190: registration no longer asks for it).
    if ((await ensureSender()) === 'cancelled') return;
    const actId = await beforeHandingOver('share');
    if (actId) {
      setShareId(actId);
      setShareOpen(true);
    }
  });

  const onPdf = once(async () => {
    // Reserved BEFORE the save: on iOS the first await spends the tap, and a tab opened after it is
    // dropped without a word (review P1-18). Closed again if the save does not let us through.
    let tab = reservePdfTab();
    // «Виконавець» prints his name. A sheet spends the tap the tab was reserved in; its «Зберегти і
    // продовжити» reserves a new one, and the PDF goes on.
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
    const actId = await beforeHandingOver('pdf');
    if (!actId) {
      tab.cancel();
      return;
    }
    try {
      await tab.open(() => actsApi.fetchPdf(actId), act.data ? `akt-${act.data.number}.pdf` : 'akt.pdf');
    } catch (err) {
      if (isSenderNameRequired(err)) {
        if (await senderSheetStore.request()) toast.info(t('sender.tapAgainPdf'));
        return;
      }
      toast.error(toAppError(err).message);
    }
  });

  // Off-estimate work is work the client never signed for, so say it once — whichever way the row
  // is created (typed by hand or taken from the catalog).
  const warnAboutAdditional = () => {
    if (typeof localStorage !== 'undefined' && !localStorage.getItem(ADDITIONAL_WARNED_KEY)) {
      localStorage.setItem(ADDITIONAL_WARNED_KEY, '1');
      toast.info(t('acts.additionalWarn'));
    }
  };

  const addAdditional = () => {
    warnAboutAdditional();
    setAdditional((a) => [...a, { name: '', type: 'WORK', unit: 'M2', unitPrice: '', quantity: '' }]);
  };

  // «Оформити перевищення як додаткові роботи»: clamp the estimate line to its remainder and move
  // the overflow into a new additional-works row (off-estimate work the client must agree to).
  const convertExcess = (line: ActProgressLine) => {
    const entered = num(qty[line.estimateItemId] ?? '');
    const excess = roundQuantity(entered - line.remaining);
    if (excess <= 0) return;
    setQty((q) => ({ ...q, [line.estimateItemId]: String(line.remaining) }));
    setAdditional((a) => [...a, {
      name: `${line.name} ${t('acts.excessSuffix')}`,
      type: line.type, unit: line.unit, unitPrice: String(line.unitPrice), quantity: String(excess),
    }]);
  };

  return (
    // `ph-mask` on the whole editor (review P-67): positions, group totals, additional works,
    // receipts, «Разом / До сплати» and the advance are all the master's money and his client's
    // deal. Masking piecemeal left four of those recorded; the screen has nothing a replay needs.
    <div className="ph-mask mx-auto max-w-2xl px-4 pb-44 pt-2 sm:px-6">
      {/* Top bar: back, title, «Поділитися». STATIC, not sticky (round 2): no other screen pins its
          header. «Зберегти» lives in the bar pinned to the BOTTOM instead (review P1-15) — in reach of
          the thumb at any depth of a long act, with its own spinner. */}
      <div className="mb-3 flex items-center gap-2">
        <button type="button" onClick={() => navigate(routes.project(projectId) + '?tab=acts')}
          aria-label={t('common.back')}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-sunken text-lg text-primary">←</button>
        {/* A new act has no number or status yet — both are the server's, minted on «Зберегти». */}
        <span className="truncate text-sm font-semibold text-primary">
          {act.data ? t('acts.title', { number: act.data.number }) : t('acts.newTitle')}
        </span>
        {act.data && (
          <span className="shrink-0">
            <Badge variant={ACT_STATUS_VARIANT[act.data.status]}>{t('acts.status.' + act.data.status)}</Badge>
          </span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {act.data && (
            <button type="button" onClick={() => handOver('share')} aria-label={t('acts.share')}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface-sunken text-base text-primary">🔗</button>
          )}
          {/* Everything but «Зберегти» (the bottom bar) lives here — a FAB carries ONE action, and
              this screen's one action is the save. Delete / PDF address a server row, so an unsaved
              new act offers only the paper signature. */}
          {(!locked || act.data) && (
            <ActionMenu ariaLabel={t('acts.actionsMenu')}
              triggerClassName="flex h-9 w-9 items-center justify-center rounded-xl bg-surface-sunken text-lg leading-none text-primary">
              {(close) => (
                <>
                  {!locked && (
                    <ActionMenuItem icon="✍️" label={t('acts.sign')} onClick={() => { close(); void startSign(); }} />
                  )}
                  {act.data && (
                    <ActionMenuItem icon="📄" label={t('acts.pdf')} onClick={() => { close(); handOver('pdf'); }} />
                  )}
                  {signed && act.data?.kind === 'FINAL' && (
                    <ActionMenuItem icon="↩️" label={t('acts.makeInterim')}
                      onClick={() => { close(); setConfirmInterim(true); }} />
                  )}
                  {!objectReadOnly && (act.data?.status === 'DRAFT' || act.data?.status === 'REJECTED') && (
                    <ActionMenuItem icon="🗑" label={t('common.delete')} danger
                      onClick={() => { close(); setConfirmDelete(true); }} />
                  )}
                </>
              )}
            </ActionMenu>
          )}
        </div>
      </div>

      {objectReadOnly && <ReadOnlyObjectBanner projectId={projectId} />}

      {/* Header — the act’s own fields, titled like every other block so the editor reads as a
          stack of panels rather than one long form. */}
      <Section title={t('acts.detailsTitle')} flush>
        <div className="space-y-3">
        <div className="flex gap-1 rounded-xl bg-surface-sunken p-1">
          {(['INTERIM', 'FINAL'] as WorkActKind[]).map((k) => (
            <button key={k} type="button"
              disabled={locked || (k === 'FINAL' && finalBlocked && kind !== 'FINAL')}
              onClick={() => setKind(k)}
              className={'flex-1 rounded-lg py-2 text-sm font-semibold transition-colors disabled:opacity-50 '
                + (kind === k ? 'bg-white text-brand shadow-sm' : 'text-muted')}>
              {t('acts.kind.' + k)}
            </button>
          ))}
        </div>
        {finalBlocked && (
          <p className={'text-xs ' + (kind === 'FINAL' ? 'font-medium text-danger' : 'text-muted')}>
            {t(kind === 'FINAL' ? 'acts.finalOpenWarn' : 'acts.finalOpenHint', { amount: formatMoney(openAfterAct) })}
          </p>
        )}
        <Field label={t('acts.titleLabel')}>
          <Input value={effectiveTitle} disabled={locked}
            onChange={(e) => { setTitle(e.target.value); setTitleEdited(true); }} />
          {!locked && titleSuggestions.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {titleSuggestions.map((c) => (
                <button key={c} type="button"
                  onClick={() => { setTitle(c); setTitleEdited(true); }}
                  className={'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors '
                    + (effectiveTitle === c
                      ? 'border-brand bg-brand/10 text-brand'
                      : 'border-border bg-surface text-secondary')}>
                  {c}
                </button>
              ))}
            </div>
          )}
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('acts.periodFrom')}><Input type="date" value={periodFrom} disabled={locked} invalid={!locked && periodInvalid} onChange={(e) => setPeriodFrom(e.target.value)} /></Field>
          <Field label={t('acts.periodTo')}><Input type="date" value={periodTo} disabled={locked} invalid={!locked && periodInvalid} onChange={(e) => setPeriodTo(e.target.value)} /></Field>
        </div>
        {!locked && periodInvalid && <p className="-mt-1 text-xs text-danger">{t('acts.periodOrder')}</p>}
        <Field label={t('acts.issuedAt')}><Input type="date" value={issuedAt} disabled={locked} onChange={(e) => setIssuedAt(e.target.value)} /></Field>
        <Field label={t('acts.contractRef')}><Input value={contractRef} disabled={locked} onChange={(e) => setContractRef(e.target.value)} /></Field>
        {!locked && (
          <Checkbox label={t('acts.showMaterials')} checked={showMaterials} onChange={() => setShowMaterials((v) => !v)} />
        )}
        </div>
      </Section>

      {/* Progress lines — grouped estimate → category (same shape as the act PDF), with a group
          tick per category so a whole work stage selects in one tap (master feedback). */}
      {groups.map(([estimateId, group]) => {
        const visible = group.lines.filter((line) =>
          (showMaterials || line.type !== 'MATERIAL')
          // A line fully closed by earlier SIGNED acts is not offered again (master feedback) —
          // finished work is finished; extra work goes through «Додаткові роботи». It stays
          // visible only while THIS draft already carries a quantity for it, so nothing saved
          // ever disappears silently.
          && (line.remaining > 0 || num(qty[line.estimateItemId] ?? '') > 0));
        if (visible.length === 0) return null; // the whole estimate is closed — nothing to offer
        const categories = categorize(visible);
        const sectioned = categories.length > 1 || (categories.length === 1 && categories[0][0] !== '');
        const groupTotal = sumMoney(
          visible.map((l) => num(qty[l.estimateItemId] ?? '') * l.unitPrice));
        return (
        <Section key={estimateId} title={group.name}
          aside={groupTotal > 0 ? formatMoney(groupTotal) : undefined}>
          {/* Same reason as the estimate board: a replay must not read the positions, the
              quantities being accepted, or the money on them. */}
          <div className="ph-mask space-y-2">
            {categories.map(([cat, lines]) => {
              const fillable = lines.filter((l) => l.remaining > 0);
              const allTicked = fillable.length > 0
                && fillable.every((l) => num(qty[l.estimateItemId] ?? '') > 0);
              return (
              <div key={cat || '·'} className="space-y-2">
                {sectioned && (
                  <label className="flex items-center gap-2 px-1 pt-1">
                    <input type="checkbox" checked={allTicked}
                      disabled={locked || fillable.length === 0}
                      onChange={() => toggleCategory(lines)}
                      className="h-4 w-4 accent-brand" />
                    <span className="text-xs font-semibold text-secondary">{cat || t('acts.noCategory')}</span>
                  </label>
                )}
                {lines.map((line) => {
                const entered = num(qty[line.estimateItemId] ?? '');
                const badQty = qtyErrors.has(line.estimateItemId);
                // Compared in THOUSANDTHS, the scale a quantity is stored at: 1.1 + 2.2 > 3.3 is
                // true in binary floating point, so a line filled exactly to its remainder warned
                // «перевищує кошторис» and offered to move nothing into additional works (P-50).
                const exceeds = Math.round((line.done + entered) * 1000)
                  > Math.round(line.estimateQuantity * 1000);
                return (
                  <div key={line.estimateItemId} className="rounded-card border border-border bg-surface p-3">
                    <div className="flex items-start gap-2">
                      {/* Closed lines are filtered out above, so a rendered line is always
                          tickable; unticking a closed-but-entered line removes it from the act
                          (and, being closed, from the picker). */}
                      <input type="checkbox" disabled={locked} checked={entered > 0}
                        onChange={() => toggleLine(line)} className="mt-1 h-5 w-5 accent-brand" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-sm font-medium text-primary">{line.name}</span>
                          <span className="whitespace-nowrap text-xs text-muted">{formatMoney(line.unitPrice)}/{t('units.' + line.unit)}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-muted">
                          {t('acts.lineProgress', {
                            estimate: formatAmount(line.estimateQuantity),
                            done: formatAmount(line.done),
                            remaining: formatAmount(line.remaining),
                            unit: t('units.' + line.unit),
                          })}
                        </p>
                        <div className="mt-2 flex items-center gap-2">
                          <Input type="text" inputMode="decimal" value={qty[line.estimateItemId] ?? ''} disabled={locked}
                            invalid={badQty}
                            onChange={(e) => setQty((q) => ({ ...q, [line.estimateItemId]: e.target.value }))}
                            className="w-28" />
                          <span className="shrink-0 text-xs text-muted">{t('units.' + line.unit)}</span>
                          {/* nowrap: a narrow phone row broke «0 ₴» into «0» over «₴». */}
                          <span className="ml-auto shrink-0 whitespace-nowrap text-sm font-semibold text-primary">
                            {formatMoney(badQty ? 0 : roundMoney(entered * line.unitPrice))}
                          </span>
                        </div>
                        {badQty && <p className="mt-1 text-xs text-danger">{t('validation.badQuantity')}</p>}
                        {exceeds && !locked && (
                          <div className="mt-1 rounded-lg bg-amber-50 p-2">
                            <p className="text-xs text-amber-700">{t('acts.exceeds')}</p>
                            <button type="button" onClick={() => convertExcess(line)}
                              className="mt-1 text-xs font-semibold text-brand">{t('acts.convertExcess')}</button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
                })}
              </div>
              );
            })}
          </div>
        </Section>
        );
      })}

      {/* Additional works */}
      <Section title={t('acts.additionalTitle')} info={t('acts.additionalInfo')}
        aside={additionalTotal > 0 ? formatMoney(additionalTotal) : undefined}>
        <div className="space-y-2">
          {additional.map((a, i) => {
            const dupEstimates = [...(estimatesByLineName.get(a.name.trim().toLowerCase()) ?? [])];
            const badRow = additionalErrors.has(i);
            return (
            <div key={i} className="rounded-card border border-border bg-surface p-3">
              {signed ? (
                <Input value={a.name} disabled />
              ) : (
                <CatalogAutocomplete
                  value={a.name}
                  placeholder={t('acts.additionalName')}
                  onChange={(text) => setAdditional((list) => list.map((x, j) => j === i ? { ...x, name: text } : x))}
                  onPick={(item) => setAdditional((list) => list.map((x, j) => j === i
                    ? { ...x, name: item.name, type: item.type, unit: item.unit, unitPrice: String(item.defaultPrice) }
                    : x))}
                />
              )}
              {!locked && dupEstimates.length > 0 && (
                <p className="mt-1.5 rounded-lg bg-amber-50 p-2 text-xs text-amber-700">
                  {t('acts.additionalDuplicate', { names: dupEstimates.join(', ') })}
                </p>
              )}
              <div className="mt-2 grid grid-cols-3 gap-2">
                <Select value={a.unit} disabled={locked}
                  onChange={(e) => setAdditional((list) => list.map((x, j) => j === i ? { ...x, unit: e.target.value as Unit } : x))}>
                  {ACT_UNITS.map((code) => <option key={code} value={code}>{t('units.' + code)}</option>)}
                </Select>
                <Input inputMode="decimal" placeholder={t('acts.qty')} value={a.quantity} disabled={locked}
                  invalid={badRow && qtyOf(a.quantity) === null}
                  onChange={(e) => setAdditional((list) => list.map((x, j) => j === i ? { ...x, quantity: e.target.value } : x))} />
                <Input inputMode="decimal" placeholder={t('acts.price')} value={a.unitPrice} disabled={locked}
                  invalid={badRow && moneyOf(a.unitPrice) === null}
                  onChange={(e) => setAdditional((list) => list.map((x, j) => j === i ? { ...x, unitPrice: e.target.value } : x))} />
              </div>
              {badRow && <p className="mt-1 text-xs text-danger">{t('validation.badNumber')}</p>}
              {/* The amount of THIS row. Every estimate line shows its own, and these are the
                  lines the client never agreed a price for — so the one place the figure matters
                  most was the one place it was missing (review P-50). A 0 ₴ row is legal (a
                  goodwill extra) but it is said out loud rather than signed by accident. */}
              {!badRow && (a.name.trim() !== '' || a.quantity.trim() !== '') && (
                <div className="mt-1.5 flex items-baseline justify-between gap-2">
                  <span className="text-xs text-muted">{t('acts.rowTotal')}</span>
                  <span className="whitespace-nowrap text-sm font-semibold text-primary">
                    {formatMoney(roundMoney(num(a.quantity) * money(a.unitPrice)))}
                  </span>
                </div>
              )}
              {!badRow && num(a.quantity) > 0 && money(a.unitPrice) === 0 && (
                <p className="mt-1 text-xs text-amber-700">{t('acts.rowFree')}</p>
              )}
              {!locked && (
                <button type="button" className="mt-1.5 text-xs font-semibold text-danger"
                  onClick={() => setAdditional((list) => list.filter((_, j) => j !== i))}>{t('common.delete')}</button>
              )}
            </div>
            );
          })}
        </div>
        {/* Two doors, the same two everywhere else a position is added: browse the catalog, or type
            it. Acts only ever had the type-ahead, which answers «як це називалось?» but not «що я
            взагалі роблю на цьому об'єкті» — the browse picker is the one that shows the trade. */}
        {!locked && (
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2">
            <button type="button" onClick={() => setCatalogPicker(true)}
              className="text-sm font-semibold text-brand">{t('acts.addAdditionalFromCatalog')}</button>
            <button type="button" onClick={addAdditional}
              className="text-sm font-semibold text-brand">{t('acts.addAdditional')}</button>
          </div>
        )}
      </Section>

      <Modal open={catalogPicker} onClose={() => setCatalogPicker(false)} size="lg"
        title={t('acts.additionalFromCatalogTitle')}>
        <CatalogPicker
          hint={t('acts.additionalQtyHint')}
          onPick={(picks) => {
            warnAboutAdditional();
            setAdditional((list) => [...list, ...picks.map((item) => ({
              name: item.name, type: item.type, unit: item.unit,
              unitPrice: String(item.defaultPrice), quantity: '',
            }))]);
            setCatalogPicker(false);
            return Promise.resolve();
          }}
        />
      </Modal>

      {/* A receipt is an upload against a real act row (and its photo is mandatory), so the section
          waits for the first save instead of holding a pile of files in memory. */}
      {isNew ? (
        <Section title={t('acts.receiptsTitle')} info={t('acts.receiptsInfo')}>
          <p className="text-sm text-muted">{t('acts.receiptsAfterSave')}</p>
        </Section>
      ) : (
        <>
          {/* A receipt the server REFUSED is named out loud and counted nowhere (review P-36). It
              will not move on its own, so «Синхронізація» is where it is resolved — leaving it
              inside «До сплати» billed the client for a receipt that was never going to exist. */}
          {rejected.size > 0 && (
            <p className="mb-2 rounded-xl border border-danger/40 bg-danger/5 px-3 py-2 text-xs text-danger">
              {t('acts.receiptsRejected', { count: rejected.size })}
            </p>
          )}
          <ActReceiptsSection actId={id} projectId={projectId} receipts={receipts} signed={locked}
            sent={sent}
            queued={queued} onQueuedChanged={refreshQueued}
            toExpenses={receiptsToExpenses} onToExpensesChange={setReceiptsToExpenses}
            showPhotosInPdf={showReceiptPhotos} onShowPhotosInPdfChange={setShowReceiptPhotos}
            worksFrom={periodFrom || undefined} />
          {/* «Фото до акта» (V234) — offered with the photo-markup beta; an act that has photos
              shows them to everyone. */}
          <ActPhotosSection actId={id} projectId={projectId} locked={locked}
            offer={Boolean(me.data?.betaPhotoMarkup)} />
        </>
      )}

      {/* The bill. Its own panel because it is the block the master and the client both read last,
          and «Зараховано авансу» is an input that changes the figure right under it. */}
      <Section title={t('acts.settlementTitle')} flush>
        {!locked && (
          <div>
            <div className="mb-1 flex items-center gap-1.5">
              <span className="text-sm font-medium text-secondary">{t('acts.advance')}</span>
              <InfoPopover text={t('acts.advanceInfo')} />
            </div>
            <Input inputMode="decimal" value={advance} invalid={advanceInvalid}
              onChange={(e) => setAdvance(e.target.value)} className="max-w-[200px]" />
            {advanceInvalid
              ? <p className="mt-1 text-xs text-danger">{t('validation.badNumber')}</p>
              : <p className="mt-1 text-xs text-muted">{t('acts.advanceHint')}</p>}
            {unearnedAdvance != null && unearnedAdvance > 0 && (
              <div className="mt-2 rounded-card border border-border bg-surface p-2.5">
                <p className="text-xs text-secondary">
                  {t('acts.advanceUnearned', { amount: formatMoney(unearnedAdvance) })}
                </p>
                {advanceSuggestion > 0 && money(advance) !== advanceSuggestion && (
                  <button type="button" className="mt-1.5 text-xs font-semibold text-brand"
                    onClick={() => setAdvance(String(advanceSuggestion))}>
                    {t('acts.advanceApply', { amount: formatMoney(advanceSuggestion) })}
                  </button>
                )}
              </div>
            )}
            {unearnedAdvance === 0 && (
              <p className="mt-2 text-xs text-muted">{t('acts.advanceNone')}</p>
            )}
            {/* The one thing nothing else can catch: the same advance credited on two acts. It is a
                warning, not a block — the master may be crediting money he never logged as a payment. */}
            {unearnedAdvance != null && money(advance) > unearnedAdvance && (
              <p className="mt-2 rounded-card bg-amber-50 p-2 text-xs text-amber-700">
                {t('acts.advanceOverUnearned', { amount: formatMoney(unearnedAdvance) })}
              </p>
            )}
          </div>
        )}
        <div className={(signed ? '' : 'mt-3 border-t border-border pt-3 ') + 'space-y-1 text-sm'}>
          <Row label={t('acts.total')} value={formatMoneyExact(shownTotal)} />
          {adjustments.map((a) => (
            <Row key={a.id} label={a.name} value={formatMoneyExact(a.lineTotal)} />
          ))}
          {adjustments.length > 0 && dirty && (
            <p className="text-xs text-muted">{t('acts.adjustmentRecalc')}</p>
          )}
          {shownReceiptsTotal > 0 && <Row label={t('acts.receiptsTotal')} value={formatMoneyExact(shownReceiptsTotal)} />}
          {money(advance) > 0 && <Row label={t('acts.advanceShort')} value={'− ' + formatMoneyExact(money(advance))} />}
          <Row label={t('acts.payable')} value={formatMoneyExact(shownPayable)} bold />
          {invalid && <p className="text-xs text-danger">{t('acts.fixFields')}</p>}
        </div>
        {!locked && (
          <div className="mt-3 border-t border-border pt-3">
            <Checkbox label={t('acts.showCumulative')} checked={showCumulative} onChange={() => setShowCumulative((v) => !v)} />
          </div>
        )}
      </Section>


      <ActNextStep
        status={act.data?.status}
        canSign={!locked}
        onShare={() => handOver('share')}
        onSign={() => void startSign()}
        onPdf={() => handOver('pdf')}
      />

      {/* «Зберегти» and «Надіслати» side by side, in reach of the thumb at any depth (owner,
          2026-12-08: the 🔗 up top went unnoticed). */}
      {!locked && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3">
          <div className="mx-auto flex max-w-2xl gap-2">
            <Button fullWidth variant="secondary"
              loading={create.isPending || updateHeader.isPending || replaceItems.isPending}
              onClick={() => void onSave()}>
              {dirty ? t('common.save') + ' •' : t('common.save')}
            </Button>
            <Button fullWidth onClick={() => handOver('share')}>
              {t(act.data?.status === 'SENT' ? 'acts.bar.link' : 'acts.bar.send')}
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={saveFirst !== null}
        title={t(isNew ? 'acts.saveFirst.titleNew' : 'acts.saveFirst.title')}
        message={t('acts.saveFirst.text')}
        confirmLabel={t(saveFirst === 'pdf' ? 'acts.saveFirst.pdf' : 'acts.saveFirst.share')}
        onConfirm={() => {
          const what = saveFirst;
          setSaveFirst(null);
          if (what === 'share') void onShare();
          else if (what === 'pdf') void onPdf();
        }}
        onClose={() => setSaveFirst(null)} />

      <Modal open={signOpen} onClose={() => setSignOpen(false)} dismissable={!signing} title={t('acts.signTitle')}>
        <div className="space-y-3">
          <p className="text-sm text-muted">{t('acts.signHint')}</p>
          <Input placeholder={t('acts.signerName')} value={signerName} disabled={signing}
            onChange={(e) => setSignerName(e.target.value)} />
          <Button fullWidth loading={signing} disabled={!signerName.trim() || !hasLines} onClick={() => void onSign()}>
            {t('acts.signConfirm')}
          </Button>
        </div>
      </Modal>

      <ConfirmDialog open={confirmDelete} title={t('acts.deleteTitle')} message={t('acts.deleteConfirm')}
        confirmLabel={t('common.delete')} loading={deleteAct.isPending}
        onConfirm={() => deleteAct.mutate(id, {
          onSuccess: () => {
            // The act is gone, so its unsent photos have nowhere to land: each would replay as a
            // POST against a deleted act and sit in the sync sheet as a 404 (review P-50).
            void dropQueuedReceiptsOfAct(id).then(() => refreshQueued());
            // There is nothing left to save, so let the exit pass the leave guard.
            skipLeaveGuard.current = true;
            void navigate(routes.project(projectId) + '?tab=acts');
          },
          onError: (err) => toast.error(toAppError(err).message),
        })}
        onClose={() => setConfirmDelete(false)} />

      <ConfirmDialog open={confirmInterim} title={t('acts.makeInterimTitle')} message={t('acts.makeInterimText')}
        confirmLabel={t('acts.makeInterimConfirm')} loading={makeInterim.isPending}
        onConfirm={() => makeInterim.mutate(id, {
          onSuccess: () => { setConfirmInterim(false); toast.success(t('acts.madeInterim')); },
          onError: (err) => toast.error(toAppError(err).message),
        })}
        onClose={() => setConfirmInterim(false)} />

      {(shareId ?? (isNew ? null : id)) && (
        <ActShareSheet actId={shareId ?? id} open={shareOpen} onClose={() => setShareOpen(false)} />
      )}

      {/* Unsaved edits + an in-app back/swipe → an explicit choice instead of silent loss. */}
      <ConfirmDialog
        open={leaveBlocker.state === 'blocked'}
        history={false}
        title={t('acts.leaveTitle')}
        message={isNew ? t('acts.leaveNewText') : t('acts.leaveText')}
        confirmLabel={t('acts.leaveConfirm')}
        onConfirm={() => { if (leaveBlocker.state === 'blocked') leaveBlocker.proceed(); }}
        onClose={() => { if (leaveBlocker.state === 'blocked') leaveBlocker.reset(); }} />
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1 block text-xs font-medium text-muted">{label}</span>{children}</label>;
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={'flex justify-between ' + (bold ? 'font-bold text-primary' : 'text-secondary')}>
      <span>{label}</span><span>{value}</span>
    </div>
  );
}
