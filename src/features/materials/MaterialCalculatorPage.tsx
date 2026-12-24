import { useGoBack } from '@/hooks/useGoBack.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/Button.tsx';
import { ConfirmDialog } from '@/components/ConfirmDialog.tsx';
import { Input } from '@/components/Input.tsx';
import { Spinner } from '@/components/Spinner.tsx';
import { EmptyState } from '@/components/EmptyState.tsx';
import { ErrorState } from '@/components/ErrorState.tsx';
import { toast } from '@/hooks/useToast.ts';
import { formatNumber } from '@/lib/format.ts';
import { parseDecimal } from '@/lib/decimal.ts';
import { packageCount } from '@/lib/packages.ts';
import { routes } from '@/lib/config.ts';
import { isTilingLine, tileLayoutRoute } from './tileLayoutModel.ts';
import { PositionMatchCard } from './PositionMatchCard.tsx';
import { FenceSidesAsk } from './FenceSidesAsk.tsx';
import { useEstimate } from '@/features/estimate/useEstimate.ts';
import { materialsApi } from '@/api/materials.ts';
import { SHOPPING_KEY, SHOPPING_SUMMARY_KEY } from '@/features/shopping/useShoppingList.ts';
import type {
  CalculatedMaterialLine,
  MaterialCalculationResponse,
  MaterialLineRequest,
  MaterialParamsRequest,
  MaterialSourceLine,
  MissingParameter,
  TileLayoutView,
} from '@/api/types.ts';

/** One position waiting for a figure only the master knows, and the number we would suggest. */
interface AskedPosition {
  estimateItemId: string;
  name: string;
  suggested?: number | null;
  /** The figure is already in the answer — the card shows it so it can be changed, not asked for. */
  answered?: boolean;
}

/** What this screen last put into the fields itself — a field still holding it is untouched. */
interface Filled {
  perimeter: string;
  perPosition: PerPositionFields;
}

/** The two variants of every word on a parameter card: still asking, or showing what he answered. */
interface AskLabels {
  title: string;
  titleSet: string;
  hint: string;
  /** Goes into the field's own label, beside the position name — the unit is the question. */
  unit: string;
  apply: string;
  applySet: string;
  suggested: string;
  remembered: string;
  /** The refusal names THIS question's bound (review P-72) — «≤ 1000» was wrong for two of three. */
  bad: string;
}

/**
 * «Скільки матеріалу купити» — the estimate's works read as a buying list (V127).
 *
 * Three things make this screen honest rather than clever, and all three are load-bearing:
 *
 * - every number is EDITABLE — the norms are a starting point for a conversation, not a verdict,
 *   and the master's own figure is what leaves this screen;
 * - every row shows its arithmetic — «20 м² × 1 лист/м² = 20», so a wrong answer is visibly wrong
 *   instead of mysteriously wrong;
 * - one calm line says what the answer covers — «Порахували матеріали для: Гіпсокартон, Малярні
 *   роботи» (master's wording). It replaced «Порахували 8 з 39 позицій» over a list of the 31
 *   others: on his own estimate those were demolition and cleanup lines that consume no material,
 *   so the screen read as broken while the arithmetic was right.
 *
 * The waste allowance re-asks the server rather than scaling on the client: rounding runs UP to a
 * whole package, so 5 % and 10 % of the same base are not a multiplication apart. Correcting a norm
 * re-asks for exactly the same reason.
 *
 * There is exactly ONE destination — the shopping list. Materials do not become estimate lines
 * (the master's «прибираємо», V129): they would land at 0 ₴ by the V81 rule, and a priceless line
 * inside a document the client signs is worse than no line at all. The endpoint is gone server-side.
 */
const WASTE_STEPS = [5, 10, 15];

/**
 * A figure the master typed, or null when what he typed is not one — metres for a perimeter or a
 * розгортка, millimetres for a layer thickness.
 *
 * <p>«abc» parses to NaN, and NaN used to be applied and sent — the server answers 400, so the
 * screen blamed the connection for a typo and offered nothing to fix.</p>
 *
 * <p><b>The bound belongs to the QUESTION</b>, and these are the server's own (review B-49, V145).
 * One shared 1000 bounded none of the three: a screed typed «400» for 40 mm passed and put 800
 * kg/m² of dry mix on the shopping list, with the arithmetic line reading as if we meant it. They
 * are sanity checks rather than rules of building — no layer is 15 cm, no короб's розгортка is 5 m
 * and no room on this screen is a kilometre around — so what they catch is the stray extra digit,
 * and the server refuses the same figure anyway.</p>
 */
const MAX_FIGURE: Record<ParameterKind, number> = {
  PERIMETER: 1000, // metres
  SECTION: 5, // metres of розгортка per metre of profile
  THICKNESS: 150, // millimetres
  STEP: 500, // millimetres between the pipes of a loop (V152)
  LENGTH: 100, // metres of a riser (V168)
  REINFORCEMENT: 300, // kg of rebar per m³ of concrete (V168)
  CHASE_SECTION: 200, // cm² — a chase's width × depth (V168)
};
type ParameterKind =
  | 'PERIMETER'
  | 'SECTION'
  | 'THICKNESS'
  | 'STEP'
  | 'LENGTH'
  | 'REINFORCEMENT'
  | 'CHASE_SECTION';
type PositionKind = Exclude<ParameterKind, 'PERIMETER'>;

/**
 * Every question asked per POSITION, in the order its card stands on the screen. Each rides as its
 * OWN query param and its own key of the PATCH (`key`) — one line can be asked two of them, and a
 * shared map would answer one with the other's number. `prefill`: whether the norm's suggestion is
 * put into the field VISIBLY (V137); a короб's розгортка keeps showing it as a hint only, and a
 * rebar ratio carries none at all (V168).
 */
type PerPositionKey =
  | 'sections'
  | 'thicknesses'
  | 'steps'
  | 'lengths'
  | 'reinforcements'
  | 'chaseSections';
type PerPositionFields = Record<PerPositionKey, Record<string, string>>;
const PER_POSITION: { key: PerPositionKey; basis: PositionKind; prefill: boolean }[] = [
  { key: 'sections', basis: 'SECTION', prefill: false },
  { key: 'thicknesses', basis: 'THICKNESS', prefill: true },
  { key: 'steps', basis: 'STEP', prefill: true },
  { key: 'lengths', basis: 'LENGTH', prefill: true },
  { key: 'reinforcements', basis: 'REINFORCEMENT', prefill: true },
  { key: 'chaseSections', basis: 'CHASE_SECTION', prefill: true },
];
/** The DOM id prefix each card's fields carry — the first three kept, so nothing that finds them moves. */
const ID_PREFIX: Record<PositionKind, string> = {
  SECTION: 'section',
  THICKNESS: 'thickness',
  STEP: 'step',
  LENGTH: 'length',
  REINFORCEMENT: 'reinforcement',
  CHASE_SECTION: 'chaseSection',
};
function emptyFields<T>(): Record<PerPositionKey, Record<string, T>> {
  return { sections: {}, thicknesses: {}, steps: {}, lengths: {}, reinforcements: {}, chaseSections: {} };
}

function figure(raw: string, kind: ParameterKind): number | null {
  const value = parseDecimal(raw);
  return Number.isFinite(value) && value > 0 && value <= MAX_FIGURE[kind] ? value : null;
}

/**
 * The positions still waiting on one kind of figure, one entry per POSITION rather than per
 * material: a короб's board and its ribs share one розгортка, and every layer of one plastered wall
 * is the same thickness — but a короб and a ніша in the same estimate are different boxes, and
 * «штукатурка стін» and «стяжка підлоги» are different thicknesses, so each is asked separately.
 */
function askedPositions(parameters: MissingParameter[], kind: string): AskedPosition[] {
  const byPosition = new Map<string, AskedPosition>();
  for (const p of parameters) {
    if (p.parameter !== kind || !p.estimateItemId) continue;
    if (byPosition.has(p.estimateItemId)) continue;
    byPosition.set(p.estimateItemId, {
      estimateItemId: p.estimateItemId,
      name: p.positionName ?? '',
      suggested: p.suggested,
    });
  }
  return [...byPosition.values()];
}

/**
 * The same card keeps standing once the question is answered, now showing the figure the answer was
 * built on — the server only reports what is MISSING, so an answered position is read back off the
 * arithmetic (`sources`, which carries the position, its basis and the param that was used).
 *
 * <p>Without this the card vanished the moment it was answered, and with the answer now remembered
 * across visits (V142 — on the estimate, server-side) a thickness typed once would have had nowhere
 * left to be corrected. Unanswered positions come first: they are the ones holding the calculation up.</p>
 */
function parameterPositions(data: MaterialCalculationResponse, kind: string): AskedPosition[] {
  const byPosition = new Map<string, AskedPosition>();
  for (const p of askedPositions(data.parameters, kind)) byPosition.set(p.estimateItemId, p);
  for (const line of data.materials) {
    for (const source of line.sources) {
      if (source.basis !== kind || !source.estimateItemId) continue;
      if (byPosition.has(source.estimateItemId)) continue;
      byPosition.set(source.estimateItemId, {
        estimateItemId: source.estimateItemId,
        name: source.name ?? '',
        suggested: source.param,
        answered: true,
      });
    }
  }
  return [...byPosition.values()];
}

/**
 * A quantity the master typed over ours.
 *
 * <p>Blank is not an error — it is how he says «не це», and the row drops out of the list. Anything
 * that is not a positive number IS one, and used to be dropped just as silently: `parseDecimal('abc')`
 * is NaN, the payload filter removed it, and the rest went off to the shopping list. He found out at
 * the merchant, by the material not being on it.</p>
 */
/**
 * The per-position answers as the wire wants them — «uuid:0.4,uuid:15» — and the fields that are
 * not a figure at all.
 *
 * <p>Each position answers for itself: one left blank keeps asking rather than borrowing a
 * neighbour's. An UNREADABLE field is not a blank one, though the old filter treated them alike and
 * dropped it — the card just kept asking, with nothing on screen saying why. Nothing is sent until
 * every figure actually typed is a figure.</p>
 */
function encoded(inputs: Record<string, string>, kind: ParameterKind): {
  value?: string;
  errors: Record<string, boolean>;
} {
  const errors: Record<string, boolean> = {};
  const entries: string[] = [];
  for (const [itemId, raw] of Object.entries(inputs)) {
    if (raw.trim() === '') continue;
    const value = figure(raw, kind);
    if (value == null) errors[itemId] = true;
    else entries.push(`${itemId}:${value}`);
  }
  return { value: entries.length > 0 ? entries.join(',') : undefined, errors };
}

/**
 * The same per-position fields as the wire wants them for the PATCH that REMEMBERS them (V142) —
 * every key the screen holds, blank included.
 *
 * <p>Blank is sent as **0**, which is how the server is told to forget an answer. Omitting it (what
 * `encoded` does, correctly, for the calculation) would leave last week's figure stored while the
 * field on screen is empty — the master would have cleared a розгортка and gone on buying against
 * it. Called only once `encoded` has confirmed every non-blank field is a figure.</p>
 */
function numbers(inputs: Record<string, string>, kind: ParameterKind): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [itemId, raw] of Object.entries(inputs)) {
    out[itemId] = raw.trim() === '' ? 0 : (figure(raw, kind) ?? 0);
  }
  return out;
}

/** The server's figures as the fields want them — the same `String(...)` the suggestion is filled
 *  with, so «12.5» reads the same whichever of the two put it there. */
function strings(values: Record<string, number>): Record<string, string> {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)]));
}

/**
 * Re-seed the fields from a NEW set of stored answers, but only the ones nobody has touched since
 * this screen last filled them (review P-57): an answer another device saved, or the one this
 * device just saved, must reach a field still showing our previous fill — and must never overwrite
 * what the master is typing.
 */
function reseed(
  current: Record<string, string>,
  filled: Record<string, string>,
  next: Record<string, string>,
): Record<string, string> {
  const out = { ...current };
  for (const key of new Set([...Object.keys(filled), ...Object.keys(next)])) {
    const untouched = current[key] === undefined || current[key] === filled[key];
    if (!untouched) continue;
    if (next[key] !== undefined) out[key] = next[key];
    else if (filled[key] !== undefined) delete out[key];
  }
  return out;
}

/** Only the keys whose figure differs from what the server already holds (0 = «no answer»). */
function changedOnly(
  all: Record<string, number>,
  stored: Record<string, number> | undefined,
): Record<string, number> {
  return Object.fromEntries(Object.entries(all).filter(([k, v]) => v !== (stored?.[k] ?? 0)));
}

/** The server's own `@Digits(12, 3)` on a material quantity — anything past it is a 400. */
const MAX_QUANTITY = 999_999_999.999;

function badQuantity(raw: string): boolean {
  if (raw.trim() === '') return false;
  const value = parseDecimal(raw);
  // 0 is not a typo — it is the second way he says «не це», and the row drops out of the payload.
  // The upper bound is the server's (review P-29): without it a slipped keypad sent a figure the
  // server refused, and the screen had nothing to say about which row it was.
  return !Number.isFinite(value) || value < 0 || value > MAX_QUANTITY;
}

export function MaterialCalculatorPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const goBack = useGoBack(routes.estimate(id));
  const { t } = useTranslation();
  const qc = useQueryClient();
  const objectId = useEstimate(id).data?.projectId;

  // What he answered last time on THIS estimate comes from the SERVER (V142) and arrives with the
  // first calculation, which is already computed against it — the query string carries only what
  // this screen has changed since. So the three query-param states start empty and the FIELDS are
  // seeded from `answers` below.
  const [waste, setWaste] = useState(10);
  const [perimeterInput, setPerimeterInput] = useState('');
  const [perimeter, setPerimeter] = useState<number | undefined>(undefined);
  const [perimeterError, setPerimeterError] = useState(false);
  // One field set, error set and applied query value per question asked per POSITION.
  const [inputs, setInputs] = useState<PerPositionFields>(() => emptyFields<string>());
  const [inputErrors, setInputErrors] = useState(() => emptyFields<boolean>());
  const [applied, setApplied] = useState<Partial<Record<PerPositionKey, string>>>({});
  const [seeded, setSeeded] = useState(false);
  const [edited, setEdited] = useState<Record<string, string>>({});
  const [openRow, setOpenRow] = useState<string | null>(null);
  /*
   * The cards whose field he has TYPED into since their last «Порахувати» — the figures below were
   * computed without what is now on screen. Our own pre-filled suggestions do not count: they were
   * never applied, and the card already says so.
   */
  const [dirty, setDirty] = useState<ReadonlySet<string>>(() => new Set());
  const [confirmStale, setConfirmStale] = useState(false);
  const markDirty = (card: string) =>
    setDirty((prev) => (prev.has(card) ? prev : new Set(prev).add(card)));
  const clearDirty = (card: string) =>
    setDirty((prev) => {
      if (!prev.has(card)) return prev;
      const next = new Set(prev);
      next.delete(card);
      return next;
    });
  const stale = dirty.size > 0;

  const calc = useQuery({
    queryKey: [
      'materials',
      id,
      waste,
      perimeter ?? null,
      ...PER_POSITION.map((k) => applied[k.key] ?? null),
    ],
    queryFn: () => materialsApi.calculate(id, { wastePercent: waste, perimeter, ...applied }),
    enabled: Boolean(id),
    // A view of the estimate, recomputed by the server: an answer cached from an earlier visit is about
    // an estimate that may have gained lines since — the master came here to see THOSE (review 2026-11-13).
    staleTime: 0,
    refetchOnMount: 'always',
    // Every parameter change is a NEW key, so the whole screen used to collapse into a full-page
    // spinner — controls, figures and all — on each tap of the waste steps. Keeping the last answer
    // on screen turns that into a quiet recalculation of numbers he can watch move.
    placeholderData: keepPreviousData,
  });

  // The server re-rounds on every parameter change, so a figure typed against the old numbers
  // would silently claim to be «what the master left on the screen». Drop the overrides instead.
  useEffect(() => setEdited({}), [waste, perimeter, applied]);

  const data = calc.data;
  const materials = useMemo(() => data?.materials ?? [], [data]);

  /*
   * His own figures into the fields, off an answer FETCHED SINCE THIS SCREEN OPENED. The calculation
   * that brought them already used them, so nothing is re-requested — this is so the card SHOWS
   * what it was answered with and can be corrected, which is the half that made remembering them
   * safe.
   *
   * Never off the persisted cache (review P-57): calculations are kept for a week, and the base key
   * opened on every visit still carried the answers from BEFORE the last save. Seeded once from
   * that, the suggestion filled «15» over his saved 25, the fresh answer arrived and changed
   * nothing, and the next «Перерахувати» stored 15 — across two devices, over the other's answer.
   * So: fresh data only, and every later set of answers re-seeds the fields still showing what this
   * screen put there. A field he has touched always wins.
   *
   * Declared before the suggestion effect below, which waits for `seeded`: an answered position
   * must count as filled before a suggestion may fill it.
   */
  const fresh = calc.isFetchedAfterMount && !calc.isPlaceholderData;
  const filled = useRef<Filled>({ perimeter: '', perPosition: emptyFields<string>() });
  useEffect(() => {
    if (!fresh || !data) return;
    const answers = data.answers;
    const perimeterNext = answers?.perimeter != null ? String(answers.perimeter) : '';
    const next = emptyFields<string>();
    for (const { key } of PER_POSITION) next[key] = strings(answers?.[key] ?? {});
    const before = filled.current;
    setPerimeterInput((prev) => (prev === '' || prev === before.perimeter ? perimeterNext : prev));
    setInputs((prev) => {
      const out = { ...prev };
      for (const { key } of PER_POSITION) {
        out[key] = reseed(prev[key], before.perPosition[key], next[key]);
      }
      return out;
    });
    filled.current = { perimeter: perimeterNext, perPosition: next };
    setSeeded(true);
  }, [data, fresh]);

  // What the last SUCCESSFUL answer asked for, and what it was already answered with. The
  // parameters ride the query KEY, so a refused request is a different query holding no data at
  // all — and the perimeter/section cards would disappear at exactly the moment the master needs
  // them to correct the figure that was refused.
  const [asked, setAsked] = useState<{
    perimeter: boolean;
    positions: Record<PerPositionKey, AskedPosition[]>;
  }>({
    perimeter: false,
    positions: { sections: [], thicknesses: [], steps: [], lengths: [], reinforcements: [], chaseSections: [] },
  });
  useEffect(() => {
    if (!data) return;
    const positions = {} as Record<PerPositionKey, AskedPosition[]>;
    for (const { key, basis } of PER_POSITION) positions[key] = parameterPositions(data, basis);
    setAsked({
      perimeter: data.parameters.some((p) => p.parameter === 'PERIMETER') || data.perimeter != null,
      positions,
    });
  }, [data]);

  const needsPerimeter = asked.perimeter;
  /*
   * Answered, by whoever answered it: this screen a moment ago (`perimeter`), or another device last
   * week (`answers.perimeter`, which this calculation was already computed against — V142). Read off
   * the local state alone, the card greeted a remembered perimeter with «Потрібен периметр» and
   * «Порахувати» over a field already holding his own figure. The section and thickness cards have
   * always taken this from the ANSWER, via `sources`.
   */
  const perimeterAnswered = perimeter != null || data?.answers?.perimeter != null;
  const askedPositions = asked.positions;

  /*
   * The suggestion is PRE-FILLED and not applied (V137). «Штукатурка стін (до 2 см)» names a bound
   * and not a thickness, and 15 мм against 20 мм is a third of the plaster — so the field opens
   * with our number visible, sitting under his thumb, and he taps «Порахувати» to make it his. A
   * default applied behind his back would be a guess wearing his name on a shopping list.
   *
   * A field he has touched is never refilled, an emptied one included: «» is an answer.
   */
  useEffect(() => {
    if (!seeded) return; // his stored answer first — a suggestion only fills what is still empty
    setInputs((prev) => {
      let changed = false;
      const out = { ...prev };
      for (const { key, prefill } of PER_POSITION) {
        if (!prefill) continue;
        for (const p of askedPositions[key]) {
          if (p.suggested == null || prev[key][p.estimateItemId] !== undefined) continue;
          out[key] = { ...out[key], [p.estimateItemId]: String(p.suggested) };
          // Ours, not his: a later stored answer may replace it (see `reseed`).
          filled.current.perPosition[key][p.estimateItemId] = String(p.suggested);
          changed = true;
        }
      }
      return changed ? out : prev;
    });
  }, [askedPositions, seeded]);

  /*
   * Tapping «Порахувати» is what makes an answer his, so that is where it is remembered — not on
   * every keystroke, which would store a half-typed «1» of «15». Since V142 it is remembered on the
   * ESTIMATE and not in this browser: `localStorage` was per-device, so the laptop asked again
   * everything the phone had already answered, and one estimate had two shopping lists.
   *
   * A PATCH, one card at a time. Sending all three would store the thickness suggestions still
   * sitting pre-filled and unconfirmed in their fields (V137) the moment he answered the perimeter.
   *
   * Only the keys that DIFFER from what the server holds are sent (review P-57): the card holds
   * every figure on screen, and device B saving Y used to send A's X back as B last saw it —
   * unconfirmed suggestions included. A failed save says so; «Запамʼятали» used to show regardless,
   * because the figure on screen came back from the query string, not from the store. The answer
   * is invalidated because a 0 DELETES the row while the query key stops carrying that question.
   */
  const remember = useMutation({
    mutationFn: (req: MaterialParamsRequest) => materialsApi.saveParams(id, req),
    onSuccess: () => {
      // A cleared answer moves no query-string field, so the effect that drops the hand-typed
      // quantities never saw it (review P-72): they stayed, typed against figures now gone.
      setEdited({});
      return qc.invalidateQueries({ queryKey: ['materials', id] });
    },
    onError: () => toast.error(t('materials.paramsNotSaved')),
  });
  const rememberedHonestly = !remember.isPending && !remember.isError;

  const applyPerimeter = () => {
    const raw = perimeterInput.trim();
    const stored = data?.answers?.perimeter ?? 0;
    if (raw === '') {
      setPerimeterError(false);
      clearDirty('perimeter');
      setPerimeter(undefined);
      if (stored !== 0) remember.mutate({ perimeter: 0 });
      return;
    }
    const value = figure(raw, 'PERIMETER');
    if (value == null) {
      setPerimeterError(true);
      return;
    }
    setPerimeterError(false);
    clearDirty('perimeter');
    setPerimeter(value);
    if (value !== stored) remember.mutate({ perimeter: value });
  };

  const applyPerPosition = (key: PerPositionKey, question: PositionKind) => {
    const { value, errors } = encoded(inputs[key], question);
    setInputErrors((prev) => ({ ...prev, [key]: errors }));
    if (Object.keys(errors).length > 0) return;
    clearDirty(key);
    setApplied((prev) => ({ ...prev, [key]: value }));
    const changed = changedOnly(numbers(inputs[key], question), data?.answers?.[key]);
    if (Object.keys(changed).length === 0) return;
    remember.mutate({ [key]: changed });
  };

  /** Every word of one question's card — static keys, so the translation scan still sees them. */
  const askLabels = (basis: PositionKind): AskLabels => {
    const common = {
      applySet: t('materials.recalculate'),
      remembered: t('materials.paramsRemembered'),
      bad: t('materials.badNumber', { max: MAX_FIGURE[basis] }),
    };
    switch (basis) {
      case 'SECTION':
        return {
          ...common,
          title: t('materials.sectionTitle'),
          titleSet: t('materials.sectionTitleSet'),
          hint: t('materials.sectionHint'),
          unit: t('materials.sectionUnit'),
          apply: t('materials.sectionApply'),
          suggested: t('materials.sectionSuggested'),
        };
      case 'THICKNESS':
        return {
          ...common,
          title: t('materials.thicknessTitle'),
          titleSet: t('materials.thicknessTitleSet'),
          hint: t('materials.thicknessHint'),
          unit: t('materials.thicknessUnit'),
          apply: t('materials.thicknessApply'),
          suggested: t('materials.thicknessSuggested'),
        };
      case 'STEP':
        return {
          ...common,
          title: t('materials.stepTitle'),
          titleSet: t('materials.stepTitleSet'),
          hint: t('materials.stepHint'),
          unit: t('materials.stepUnit'),
          apply: t('materials.stepApply'),
          suggested: t('materials.stepSuggested'),
        };
      case 'LENGTH':
        return {
          ...common,
          title: t('materials.lengthTitle'),
          titleSet: t('materials.lengthTitleSet'),
          hint: t('materials.lengthHint'),
          unit: t('materials.lengthUnit'),
          apply: t('materials.lengthApply'),
          suggested: t('materials.lengthSuggested'),
        };
      case 'REINFORCEMENT':
        return {
          ...common,
          title: t('materials.reinforcementTitle'),
          titleSet: t('materials.reinforcementTitleSet'),
          hint: t('materials.reinforcementHint'),
          unit: t('materials.reinforcementUnit'),
          apply: t('materials.reinforcementApply'),
          suggested: t('materials.reinforcementSuggested'),
        };
      case 'CHASE_SECTION':
        return {
          ...common,
          title: t('materials.chaseSectionTitle'),
          titleSet: t('materials.chaseSectionTitleSet'),
          hint: t('materials.chaseSectionHint'),
          unit: t('materials.chaseSectionUnit'),
          apply: t('materials.chaseSectionApply'),
          suggested: t('materials.chaseSectionSuggested'),
        };
    }
  };

  // A corrected norm changes the base, and rounding up to a package does not commute with scaling —
  // so the server recomputes, and the overrides typed against the old figures go with it.
  const afterNormChange = () => {
    setEdited({});
    void qc.invalidateQueries({ queryKey: ['materials', id] });
  };

  const quantityOf = (line: CalculatedMaterialLine): number => {
    const override = edited[line.materialId];
    if (override === undefined) return line.quantity;
    return override.trim() ? parseDecimal(override) : 0;
  };

  const payload = (): MaterialLineRequest[] =>
    materials
      .map((m) => ({ materialId: m.materialId, quantity: quantityOf(m) }))
      .filter((m) => m.quantity > 0);

  const toShoppingList = useMutation({
    mutationFn: () => materialsApi.toShoppingList(id, { materials: payload() }),
    onSuccess: (list) => {
      void qc.invalidateQueries({ queryKey: SHOPPING_KEY(list.projectId) });
      void qc.invalidateQueries({ queryKey: SHOPPING_SUMMARY_KEY });
      toast.success(t('materials.sentToList'));
      void navigate(routes.shopping(list.projectId), { state: { from: routes.materials(id) } });
    },
    onError: () => toast.error(t('materials.saveFailed')),
  });

  const nothingPicked = payload().length === 0;
  // Held rather than dropped: the button says nothing can be sent until the typo is fixed, and the
  // row itself says which one.
  const badRows = useMemo(
    () =>
      new Set(
        Object.entries(edited)
          .filter(([, raw]) => badQuantity(raw))
          .map(([materialId]) => materialId),
      ),
    [edited],
  );

  if (calc.isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-canvas">
      <div className="mx-auto max-w-xl px-4 pb-40 pt-4 sm:px-6">
        <div className="mb-4 flex items-center gap-3">
          <button
            type="button"
            onClick={goBack}
            aria-label={t('common.back')}
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-surface-sunken text-lg text-primary"
          >
            ←
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-extrabold tracking-tight text-primary">
              {t('materials.title')}
            </h1>
            <p className="truncate text-xs text-muted">{t('materials.disclaimer')}</p>
          </div>
        </div>

        {/* The figures below are the PREVIOUS answer until the new one lands — say so, or a master
            reading a number that is about to move has no way to know it is about to move. */}
        {calc.isFetching && !calc.isLoading && (
          <p className="mb-3 text-xs text-muted">{t('materials.recalculating')}</p>
        )}

        {calc.isError && (
          <EmptyState icon="🧮" title={t('materials.errorTitle')} text={t('materials.loadError')} />
        )}

        {/* Coverage answers «what did the calculation cover», so with no quantities there was no
            calculation for it to answer about — and its empty form («норм ще немає») would stand
            directly above the empty state saying we DO know the norms. Two sentences contradicting
            each other on one screen is worse than either alone. */}
        {!calc.isError && data && !data.quantitiesMissing && (
          <Coverage trades={data.coverage.trades} otherWorks={data.coverage.otherWorks} />
        )}

        {!calc.isError && data && !data.estimateSigned && (
          <p className="mb-4 rounded-card border border-border bg-surface px-3 py-2 text-xs text-muted">
            {t('materials.unsignedEstimate')}
          </p>
        )}

        {/*
          The parameter and waste cards stand OUTSIDE the error branch. The parameters ride the
          query KEY, so a figure the server refuses is an ERROR query holding no data at all — and
          replacing the whole body with «Не вдалося порахувати» took away the very field the master
          had to correct. An error replaces the ANSWER, never the controls that produce it.
        */}
        {needsPerimeter && (
          <div className="mb-4 rounded-card border border-border bg-surface p-3">
            <p className="text-sm font-semibold text-primary">
              {perimeterAnswered
                ? t('materials.perimeterTitleSet')
                : t('materials.perimeterTitle')}
            </p>
            {!perimeterAnswered && (
              <p className="mt-1 text-xs text-muted">{t('materials.perimeterHint')}</p>
            )}
            <div className="mt-2 flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <label htmlFor="perimeter" className="mb-1 block text-xs font-medium text-muted">
                  {t('materials.perimeterLabel')}
                </label>
                <Input
                  id="perimeter"
                  inputMode="decimal"
                  value={perimeterInput}
                  onChange={(e) => {
                    setPerimeterInput(e.target.value);
                    markDirty('perimeter');
                  }}
                  placeholder="0"
                  aria-invalid={perimeterError || undefined}
                  aria-describedby={perimeterError ? 'perimeter-error' : undefined}
                />
              </div>
              <Button
                variant={dirty.has('perimeter') ? 'primary' : 'secondary'}
                onClick={applyPerimeter}
                disabled={remember.isPending}
              >
                {perimeterAnswered ? t('materials.recalculate') : t('materials.perimeterApply')}
              </Button>
            </div>
            {perimeterAnswered && rememberedHonestly && (
              <p className="mt-2 text-[11px] text-muted">{t('materials.paramsRemembered')}</p>
            )}
            {perimeterError && (
              <p id="perimeter-error" className="mt-1 text-xs text-danger">
                {t('materials.badNumber', { max: MAX_FIGURE.PERIMETER })}
              </p>
            )}
          </div>
        )}

        {PER_POSITION.map(({ key, basis }) => (
          <PerPositionAsk
            key={key}
            idPrefix={ID_PREFIX[basis]}
            positions={askedPositions[key]}
            inputs={inputs[key]}
            errors={inputErrors[key]}
            onInput={(itemId, value) => {
              setInputs((prev) => ({ ...prev, [key]: { ...prev[key], [itemId]: value } }));
              markDirty(key);
            }}
            changed={dirty.has(key)}
            onApply={() => applyPerPosition(key, basis)}
            busy={remember.isPending}
            rememberedHonestly={rememberedHonestly}
            labels={askLabels(basis)}
          />
        ))}

        <FenceSidesAsk
          estimateId={id}
          data={data}
          onSaved={() => {
            setEdited({});
            return qc.invalidateQueries({ queryKey: ['materials', id] });
          }}
        />

        {!calc.isError && data && <Habits trades={data.coverage.trades} onSaved={afterNormChange} />}

        <div className="mb-4 rounded-card border border-border bg-surface p-3">
          <p className="text-sm font-semibold text-primary">{t('materials.wasteTitle')}</p>
          <div className="mt-2 flex gap-2">
            {WASTE_STEPS.map((step) => (
              <button
                key={step}
                type="button"
                onClick={() => setWaste(step)}
                aria-pressed={waste === step}
                className={
                  waste === step
                    ? 'min-h-11 flex-1 rounded-xl bg-brand-600 text-sm font-semibold text-white'
                    : 'min-h-11 flex-1 rounded-xl bg-surface-sunken text-sm font-medium text-primary'
                }
              >
                {t('materials.wasteStep', { percent: step })}
              </button>
            ))}
          </div>
        </div>

        {/* Two very different sentences behind one empty screen. An estimate straight out of a
            bundle has every quantity at zero, and telling him we know no norms for his work would
            be plainly false — he would go looking for a bug that is not there. */}
        {!calc.isError && materials.length === 0 && (
          calc.data?.quantitiesMissing ? (
            <EmptyState
              icon="✏️"
              title={t('materials.needQuantitiesTitle')}
              text={t('materials.needQuantitiesText')}
            />
          ) : (
            <EmptyState icon="🧮" title={t('materials.emptyTitle')} text={t('materials.emptyText')} />
          )
        )}

        {stale && materials.length > 0 && (
          <p className="mb-2 text-xs text-muted">{t('materials.staleParams')}</p>
        )}

        {!calc.isError && data && (
          <PositionMatchCard matches={data.matches ?? []} onChanged={afterNormChange}
            onAddByHand={objectId
              ? () => void navigate(routes.shopping(objectId), { state: { from: routes.materials(id), add: true } })
              : undefined} />
        )}

        {!calc.isError && data && (
          <TileLayoutCard estimateId={id} materials={materials} layouts={data.tileLayouts ?? []} />
        )}

        {materials.length > 0 && (
          <div className="overflow-hidden rounded-card border border-border bg-surface">
            {materials.map((line) => (
              <MaterialRow
                key={line.materialId}
                line={line}
                value={edited[line.materialId] ?? String(line.quantity)}
                onChange={(v) => setEdited((prev) => ({ ...prev, [line.materialId]: v }))}
                invalid={badRows.has(line.materialId)}
                open={openRow === line.materialId}
                onToggle={() =>
                  setOpenRow((cur) => (cur === line.materialId ? null : line.materialId))
                }
                onNormChange={afterNormChange}
                waste={waste}
              />
            ))}
          </div>
        )}
      </div>

      {materials.length > 0 && (
        <div
          className="fixed inset-x-0 bottom-0 border-t border-border bg-surface px-4 pt-3 sm:px-6"
          style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}
        >
          <div className="mx-auto flex max-w-xl flex-col gap-2">
            <Button
              fullWidth
              loading={toShoppingList.isPending}
              // `placeholderData: keepPreviousData` leaves the PREVIOUS answer's rows on screen
              // while a new one loads, and the overrides were cleared with the parameters — so
              // switching waste 10 % → 15 % and tapping «до списку» at once sent the 10 % figures
              // under a screen that already said 15 % (review P-22).
              disabled={
                toShoppingList.isPending || nothingPicked || badRows.size > 0
                || calc.isPlaceholderData || calc.isFetching
              }
              onClick={() => (stale ? setConfirmStale(true) : toShoppingList.mutate())}
            >
              🛒 {t('materials.toShoppingList')}
            </Button>
          </div>
        </div>
      )}

      {/* Not a block: the figures may well be what he wants. Asked once per tap, then sent as is. */}
      <ConfirmDialog
        open={confirmStale}
        title={t('materials.staleConfirmTitle')}
        message={t('materials.staleConfirmText')}
        confirmLabel={t('materials.staleConfirmAction')}
        onConfirm={() => {
          setConfirmStale(false);
          toShoppingList.mutate();
        }}
        onClose={() => setConfirmStale(false)}
      />
    </div>
  );
}

/**
 * One card asking the same question of several positions — a розгортка in metres (V131), a layer
 * thickness in millimetres (V137). One card and not two components, because the two asks differ
 * only in their wording and their unit, and a screen that asks both must ask them the same way.
 *
 * The card renders nothing when nothing is waiting on it, so the common estimate sees neither.
 */
function PerPositionAsk({
  idPrefix,
  positions,
  inputs,
  errors,
  onInput,
  onApply,
  changed,
  busy,
  rememberedHonestly,
  labels,
}: {
  idPrefix: string;
  positions: AskedPosition[];
  inputs: Record<string, string>;
  errors: Record<string, boolean>;
  onInput: (estimateItemId: string, value: string) => void;
  onApply: () => void;
  /** He typed into this card since its last apply — the button becomes the screen's main action. */
  changed: boolean;
  /** A save is in the air — a second tap would race it with the figures it is replacing. */
  busy: boolean;
  /** False while a save is pending or after it failed: «Запамʼятали» must not claim what failed. */
  rememberedHonestly: boolean;
  labels: AskLabels;
}) {
  const { t } = useTranslation();
  if (positions.length === 0) return null;
  // Still waiting on at least one figure, so the card is a question. Once every position is
  // answered it is no longer asking anything — it is showing what the numbers were built on, and
  // a card headed «Потрібна товщина шару» over figures already used would read as a demand he had
  // somehow failed to meet.
  const pending = positions.some((p) => !p.answered);
  const suggested = positions.some((p) => !p.answered && p.suggested != null);

  return (
    <div className="mb-4 rounded-card border border-border bg-surface p-3">
      <p className="text-sm font-semibold text-primary">{pending ? labels.title : labels.titleSet}</p>
      {pending && <p className="mt-1 text-xs text-muted">{labels.hint}</p>}
      <div className="mt-2 space-y-2">
        {positions.map((p) => {
          const fieldId = `${idPrefix}-${p.estimateItemId}`;
          return (
            <div key={p.estimateItemId}>
              {/* The unit belongs in the LABEL and not only in the placeholder: every one of these
                  fields opens pre-filled (V137), so the placeholder — the only place that said
                  «мм» — is never on screen when the question is actually being answered, and a
                  master reading «5» has no way to tell millimetres from centimetres. */}
              <label htmlFor={fieldId} className="mb-1 block text-xs font-medium text-muted">
                {t('materials.positionWithUnit', { name: p.name, unit: labels.unit })}
              </label>
              <Input
                id={fieldId}
                inputMode="decimal"
                value={inputs[p.estimateItemId] ?? ''}
                onChange={(e) => onInput(p.estimateItemId, e.target.value)}
                placeholder={labels.unit}
                aria-invalid={errors[p.estimateItemId] || undefined}
                aria-describedby={errors[p.estimateItemId] ? `${fieldId}-error` : undefined}
              />
              {errors[p.estimateItemId] && (
                <p id={`${fieldId}-error`} className="mt-1 text-xs text-danger">
                  {labels.bad}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {/* Our number is in the field, so the screen says out loud whose number it is: ours until he
          answers, his own — kept from last time — afterwards. */}
      {pending
        ? suggested && <p className="mt-2 text-[11px] text-muted">{labels.suggested}</p>
        : rememberedHonestly && <p className="mt-2 text-[11px] text-muted">{labels.remembered}</p>}
      <Button
        variant={changed ? 'primary' : 'secondary'}
        fullWidth
        className="mt-2"
        onClick={onApply}
        disabled={busy}
      >
        {pending ? labels.apply : labels.applySet}
      </Button>
    </div>
  );
}

/**
 * «Мої звички» — the two answers that are true of the MASTER and not of the object (V137).
 *
 * Paint coverage × coats rescales every paint figure; the joint width rescales the grout. They are
 * habits, so they are asked once and remembered — and they were the real defect V137 found: the
 * keys existed in the schema since V126 and NOTHING read them, so a master painting three coats got
 * two coats' worth of paint on every estimate, silently, with a settings row that looked answered.
 *
 * Folded shut by default and shown only for the trades ON THIS ESTIMATE: a drywaller must not be
 * handed a paint question, and a screen he has to scroll past four irrelevant fields to reach is a
 * screen he stops opening.
 */
function Habits({ trades, onSaved }: { trades: string[]; onSaved: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [errors, setErrors] = useState<Record<string, boolean>>({});

  const prefs = useQuery({
    queryKey: ['material-prefs'],
    queryFn: () => materialsApi.prefs(),
    enabled: open,
  });

  const stored = prefs.data?.prefs;
  useEffect(() => {
    if (stored) setDraft({ ...stored });
  }, [stored]);
  // What the fields show: the edits, or — on the render before the effect above copies them in —
  // the stored answers themselves. Reading `draft` alone flashed «не вдалося завантажити» for one
  // frame every time the card opened (review P-72).
  const shown = draft ?? stored ?? null;

  const save = useMutation({
    /**
     * Only the fields he actually MOVED are sent.
     *
     * <p>A blank still FORGETS the habit — that is the point of sending a cleared field — but a
     * field that has not been touched is left out entirely. Sending the whole card every time was
     * fine until the GET failed: `isLoading` was then false, `draft` was null, every input rendered
     * empty, and one tap on «Зберегти» told the server to forget every habit the master had
     * (review P-23). It is also why the card now refuses to render a form it has no answers for.</p>
     */
    mutationFn: (values: Record<string, string>) => materialsApi.savePrefs({ prefs: values }),
    onSuccess: (answer) => {
      setDraft({ ...answer.prefs });
      void qc.setQueryData(['material-prefs'], answer);
      toast.success(t('materials.habitsSaved'));
      onSaved();
    },
    onError: () => toast.error(t('materials.habitsFailed')),
  });

  const fields = [
    ...(trades.includes('PAINTER')
      ? [
          { key: 'PAINT_COVERAGE', label: t('materials.habitCoverage') },
          { key: 'PAINT_COATS', label: t('materials.habitCoats') },
        ]
      : []),
    ...(trades.includes('TILING') ? [{ key: 'TILE_JOINT_MM', label: t('materials.habitJoint') }] : []),
    ...(trades.includes('DRYWALL') ? [{ key: 'GKL_SHEET', label: t('materials.habitSheet') }] : []),
  ];
  if (fields.length === 0) return null;

  const value = (key: string) => shown?.[key] ?? '';

  /**
   * The same bands the server states (`MaterialPrefs`, review B-19), asked here so a refusal lands
   * under the field rather than as a toast over a card that still shows the number.
   *
   * <p>`PAINT_COVERAGE` DIVIDES: 0,5 m²/l multiplies every paint figure by eighteen and sends him
   * for 54 litres for one room. A habit is a small correction to a shipped norm, not a free
   * variable. A blank is always legal — it is how a habit is forgotten.</p>
   */
  const invalid = (key: string, raw: string): boolean => {
    const text = raw.trim();
    if (text === '') return false;
    // The server's own readers, character for character (review P-72): it lower-cases the sheet
    // («1200X2500» is fine) and bounds each side; a number is `new BigDecimal`, so «1 2», «0x10»
    // and a coat count of «2.0004» — which rounding here turned into 2 — are refused there.
    if (key === 'GKL_SHEET') {
      const m = /^(\d{1,5})\s*[x×*]\s*(\d{1,5})$/i.exec(text);
      return !m || [m[1], m[2]].some((side) => Number(side) < 500 || Number(side) > 4000);
    }
    if (!/^\d+([.,]\d+)?$/.test(text)) return true;
    const n = Number(text.replace(',', '.'));
    if (key === 'PAINT_COVERAGE') return n < 3 || n > 20;
    if (key === 'PAINT_COATS') return n < 1 || n > 4 || !Number.isInteger(n);
    if (key === 'TILE_JOINT_MM') return n < 1 || n > 20;
    return false;
  };

  const submit = () => {
    const bad: Record<string, boolean> = {};
    for (const f of fields) if (invalid(f.key, value(f.key))) bad[f.key] = true;
    setErrors(bad);
    if (Object.keys(bad).length > 0) return;
    // Only what he moved. An untouched field is not an answer being re-given.
    const changed = Object.fromEntries(
      fields
        .map((f) => [f.key, value(f.key).trim()] as const)
        .filter(([key, text]) => text !== (stored?.[key] ?? '').trim()),
    );
    if (Object.keys(changed).length === 0) {
      setOpen(false);
      return;
    }
    save.mutate(changed);
  };

  return (
    <div className="mb-4 rounded-card border border-border bg-surface p-3">
      <button
        type="button"
        onClick={() => setOpen((cur) => !cur)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center justify-between gap-2 text-left"
      >
        <span className="text-sm font-semibold text-primary">{t('materials.habitsTitle')}</span>
        <span className="text-xs text-muted">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="mt-2">
          <p className="text-xs text-muted">{t('materials.habitsHint')}</p>
          {prefs.isLoading ? (
            <div className="py-3">
              <Spinner />
            </div>
          ) : prefs.isError || !shown ? (
            // Never a form: empty fields over a failed GET read as «no habits stored», and one tap
            // on «Зберегти» would have made that true (review P-23).
            <ErrorState
              error={prefs.error}
              what={t('materials.habitsTitle')}
              onRetry={() => void prefs.refetch()}
            />
          ) : (
            <>
              <div className="mt-2 space-y-2">
                {fields.map((f) => (
                  <div key={f.key}>
                    <label
                      htmlFor={`habit-${f.key}`}
                      className="mb-1 block text-xs font-medium text-muted"
                    >
                      {f.label}
                    </label>
                    <Input
                      id={`habit-${f.key}`}
                      inputMode={f.key === 'GKL_SHEET' ? 'text' : 'decimal'}
                      value={value(f.key)}
                      aria-invalid={errors[f.key] ? true : undefined}
                      onChange={(e) => {
                        setDraft((prev) => ({ ...(prev ?? stored ?? {}), [f.key]: e.target.value }));
                        setErrors((prev) => ({ ...prev, [f.key]: false }));
                      }}
                    />
                    {errors[f.key] && (
                      <p className="mt-1 text-xs text-danger">{t('materials.habitInvalid')}</p>
                    )}
                  </div>
                ))}
              </div>
              <Button
                variant="secondary"
                fullWidth
                className="mt-2"
                loading={save.isPending}
                disabled={save.isPending}
                onClick={submit}
              >
                {t('materials.habitsSave')}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * What the answer covers, in one line: «Порахували матеріали для: Гіпсокартон, Малярні роботи».
 *
 * Not amber, no toggle, no list. The master's ruling (2026-09-11) — «то думаю треба забрати і
 * просто писати для якої категорії пораховано» — because the thing being confessed was not a
 * defect: a demolition line has no material to buy, and 31 amber lines saying so made a working
 * screen look broken.
 */
function Coverage({ trades, otherWorks }: { trades: string[]; otherWorks: boolean }) {
  const { t } = useTranslation();
  const labels = [
    ...trades.map((code) => t('trades.' + code)),
    ...(otherWorks ? [t('materials.coverageOther')] : []),
  ];

  return (
    <div className="mb-4 rounded-card border border-border bg-surface p-3">
      <p className="text-sm font-semibold text-primary">
        {labels.length > 0
          ? t('materials.coverage', { trades: labels.join(', ') })
          : t('materials.coverageNone')}
      </p>
    </div>
  );
}

/**
 * One material: the name, what it comes packaged in, and an editable quantity. «Показати
 * розрахунок» unfolds the arithmetic — which positions asked for it, and at what rate.
 */
function MaterialRow({
  line,
  value,
  onChange,
  invalid,
  open,
  onToggle,
  onNormChange,
  waste,
}: {
  line: CalculatedMaterialLine;
  value: string;
  onChange: (v: string) => void;
  invalid: boolean;
  open: boolean;
  onToggle: () => void;
  onNormChange: () => void;
  /** The master's allowance on this screen — what the by-area part of a laid-out tile grew by. */
  waste: number;
}) {
  const { t } = useTranslation();

  // The packages follow the number ON THE ROW, not the one the server last sent. «5 × мішок» under a
  // quantity the master had corrected to 200 кг was our arithmetic contradicting his, on the same
  // line — and the packages are the thing he actually carries to the till.
  const packages = packageCount(parseDecimal(value), line.packageSize);
  const errorId = `qty-${line.materialId}-error`;

  return (
    <div className="border-b border-border px-3 py-3 last:border-b-0">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-primary">{line.name}</p>
          {packages != null && line.packageName != null && (
            <p className="mt-0.5 text-xs text-muted">
              {t('materials.packages', {
                qty: packages,
                packageName: line.packageName,
                size: formatNumber(line.packageSize, 3),
                unit: t('units.' + line.unit),
              })}
            </p>
          )}
          {invalid && (
            <p id={errorId} className="mt-1 text-xs text-danger">
              {t('materials.quantityInvalid')}
            </p>
          )}
        </div>
        <div className="flex w-28 flex-shrink-0 items-center gap-1">
          <Input
            inputMode="decimal"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            aria-label={t('materials.quantityOf', { name: line.name })}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? errorId : undefined}
            className="text-right"
          />
          <span className="text-xs text-muted">{t('units.' + line.unit)}</span>
        </div>
      </div>

      <button
        type="button"
        onClick={onToggle}
        className="mt-1 min-h-11 text-xs font-medium text-brand-700"
      >
        {open ? t('materials.hideMath') : t('materials.showMath')}
      </button>

      {open && laidTiles(line) && <TileMath line={line} waste={waste} />}
      {open && !laidTiles(line) && (
        <div className="mt-1 space-y-1 rounded-xl bg-surface-sunken p-2">
          {line.sources.map((source, i) => (
            <SourceRow
              key={source.estimateItemId ?? String(i)}
              source={source}
              onSaved={onNormChange}
            />
          ))}
          <p className="border-t border-border pt-1 text-xs text-primary">
            {t('materials.mathTotal', {
              base: formatNumber(line.baseQuantity, 3),
              percent: line.wastePercent,
              total: formatNumber(line.quantity, 3),
              unit: t('units.' + line.unit),
            })}
          </p>
        </div>
      )}
    </div>
  );
}

/** The layout's row on a tile (V203): counted in whole tiles, not derived from a norm. */
const isLaidSource = (s: MaterialSourceLine) => s.unit === 'PIECE' && s.normId == null;
const laidTiles = (line: CalculatedMaterialLine) => line.packageSize != null && line.sources.some(isLaidSource);

/**
 * A laid-out tile, said in TILES (owner, 2026-11-13: «оці цифри взагалі не зрозумілі»): what the layout
 * counted, what the rest of the line takes by area, and the total — never «772 шт × 0,01 + 17,5 м² × 1,
 * запас 6,94 %». The by-area part is the total less the laid tiles, so the three figures always add up.
 */
function TileMath({ line, waste }: { line: CalculatedMaterialLine; waste: number }) {
  const { t } = useTranslation();
  const laid = line.sources.filter(isLaidSource);
  const byArea = line.sources.filter((s) => !isLaidSource(s));
  const laidPieces = laid.reduce((n, s) => n + s.quantity, 0);
  const total = line.packages ?? laidPieces;
  const areaM2 = byArea.reduce((n, s) => n + s.amount, 0);
  return (
    <div className="mt-1 space-y-1 rounded-xl bg-surface-sunken p-2 text-xs">
      {laid.map((s, i) => (
        <p key={`l${i}`} className="text-muted">{t('materials.tileLaid', { name: s.name ?? '', n: s.quantity })}</p>
      ))}
      {byArea.map((s, i) => (
        <p key={`a${i}`} className="text-muted">{t('materials.tileByArea', { name: s.name ?? '', m2: formatNumber(s.amount, 2) })}</p>
      ))}
      {byArea.length > 0 && (
        <p className="text-muted">
          {t('materials.tileAreaPieces', { m2: formatNumber(areaM2, 2), waste, n: Math.max(0, total - laidPieces) })}
        </p>
      )}
      <p className="border-t border-border pt-1 text-primary">
        {t('materials.tileTotal', { n: total, m2: formatNumber(line.quantity, 2) })}
      </p>
    </div>
  );
}

/**
 * «Монтаж ГКЛ на стіни: 20 м² × 1 = 20». A PERIMETER norm says so, since 20 is not the area.
 *
 * The coefficient is editable here because a master who disagrees with our figure is usually right:
 * saving it forks the shipped norm into HIS OWN, which then wins in every later calculation. The
 * shared row is never written — that is why the write answers with a possibly DIFFERENT id, and why
 * this screen re-asks the server instead of scaling the figures it already has.
 */
function SourceRow({ source, onSaved }: { source: MaterialSourceLine; onSaved: () => void }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [rate, setRate] = useState(String(source.qtyPerUnit));

  const normId = source.normId;
  const save = useMutation({
    mutationFn: (qtyPerUnit: number) => (normId ? materialsApi.saveNorm(normId, { qtyPerUnit }) : Promise.reject(new Error('no norm'))),
    onSuccess: () => {
      setEditing(false);
      toast.success(t('materials.normSaved'));
      onSaved();
    },
    onError: () => toast.error(t('materials.normFailed')),
  });

  const restore = useMutation({
    mutationFn: () => (normId ? materialsApi.restoreNorm(normId) : Promise.resolve()),
    onSuccess: () => {
      setEditing(false);
      toast.success(t('materials.normRestored'));
      onSaved();
    },
    onError: () => toast.error(t('materials.normFailed')),
  });

  const quantity = `${formatNumber(source.quantity, 3)} ${t('units.' + source.unit)}`;
  const basis = source.basis === 'PERIMETER' ? ` (${t('materials.perimeterSource')})` : '';
  // The master's own figure is shown as its own factor, so a mistyped розгортка or a thickness left
  // at our suggestion is visibly wrong here rather than hidden inside a total — it is the one
  // number on this row the estimate could not supply. `basis` decides the unit: a millimetre
  // rendered as a metre is the mistake the server-side rename of this field was guarding against.
  const figureText = source.param == null ? '' : formatNumber(source.param, 3);
  const multiplier = (): string => {
    switch (source.basis) {
      case 'SECTION':
        return t('materials.sectionSource', { value: figureText });
      case 'THICKNESS':
        return t('materials.thicknessSource', { value: figureText });
      case 'LENGTH':
        return t('materials.lengthSource', { value: figureText });
      case 'REINFORCEMENT':
        return t('materials.reinforcementSource', { value: figureText });
      case 'CHASE_SECTION':
        return t('materials.chaseSectionSource', { value: figureText });
      default:
        return '';
    }
  };
  const factor = source.param == null ? '' : multiplier();
  const param = factor ? ` × ${factor}` : '';
  // A spacing DIVIDES (V152), so it stands after the coefficient: «20 м² × 975 ÷ крок 150 мм».
  const divisor =
    source.param != null && source.basis === 'STEP'
      ? ` ÷ ${t('materials.stepSource', { value: formatNumber(source.param, 3) })}`
      : '';
  // A fence (V227) is whole panels per SIDE and a post more per run — no product of the line's
  // metres, so its row says what it was counted from instead; the sides themselves are on the card.
  const sides =
    source.basis === 'SIDES'
      ? t('materials.sidesSource', { total: formatNumber(source.quantity, 3), module: figureText })
      : null;
  const busy = save.isPending || restore.isPending;

  const submit = () => {
    const parsed = rate.trim() ? parseDecimal(rate) : 0;
    if (!(parsed > 0)) {
      toast.error(t('materials.normInvalid'));
      return;
    }
    save.mutate(parsed);
  };

  return (
    <div>
      <p className="text-xs text-muted">
        {source.name ?? ''}
        {basis}:{' '}
        {sides ?? (
          <>
            {quantity}
            {param} × {formatNumber(source.qtyPerUnit, 3)}
            {divisor}
          </>
        )}{' '}
        ={' '}
        {formatNumber(source.amount, 3)}
        {source.ownNorm && (
          <span className="ml-1 rounded bg-brand-50 px-1 py-0.5 text-[10px] font-medium text-brand-700">
            {t('materials.normOwn')}
          </span>
        )}
      </p>

      {/* A tile layout's row (V203) was counted, not derived from a norm: nothing to correct. */}
      {!normId ? null : editing ? (
        <div className="mt-1 rounded-xl bg-surface p-2">
          <label className="mb-1 block text-xs font-medium text-muted">
            {t('materials.normLabel', { unit: t('units.' + source.unit) })}
            <Input
              inputMode="decimal"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              className="mt-1 text-right"
            />
          </label>
          <p className="text-[11px] text-muted">{t('materials.normHint')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button className="flex-1" loading={save.isPending} disabled={busy} onClick={submit}>
              {t('materials.normSave')}
            </Button>
            {source.ownNorm && (
              <Button
                variant="secondary"
                loading={restore.isPending}
                disabled={busy}
                onClick={() => restore.mutate()}
              >
                {t('materials.normRestore')}
              </Button>
            )}
            <Button variant="ghost" disabled={busy} onClick={() => setEditing(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setRate(String(source.qtyPerUnit));
            setEditing(true);
          }}
          className="min-h-11 text-xs font-medium text-brand-700"
        >
          {t('materials.normEdit')}
        </button>
      )}
    </div>
  );
}

/**
 * «Розкладка плитки» (iteration-tile-layout): every tiling line the tile on this list comes from, and
 * how it is counted. A line bought by area says so and offers the layout — the door for a master who
 * does not know it exists or forgot; a laid-out line shows its tiles; a paused one asks to re-lay.
 */
function TileLayoutCard({ estimateId, materials, layouts }: {
  estimateId: string;
  materials: CalculatedMaterialLine[];
  layouts: TileLayoutView[];
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const estimate = useEstimate(estimateId);
  // Every tiling line of the estimate — not only those a norm already buys tile for. A line named in the
  // master's own words («Укладання плитки на підлогу 60×60», imported) matches no norm, so nothing on
  // this screen would mention it; the layout is exactly how such a line still gets its tile counted.
  const counted = new Set<string>();
  for (const m of materials) {
    if (!m.name.startsWith('Плитка')) continue;
    for (const src of m.sources) if (src.estimateItemId) counted.add(src.estimateItemId);
  }
  const lines = new Map<string, { name: string; counted: boolean }>();
  for (const item of estimate.data?.items ?? []) {
    if (isTilingLine(item) && item.quantity > 0) lines.set(item.id, { name: item.name, counted: counted.has(item.id) });
  }
  if (lines.size === 0) return null;
  const open = (itemId: string) =>
    void navigate(tileLayoutRoute(estimateId, itemId), { state: { from: routes.materials(estimateId) } });

  return (
    <div className="mb-4 rounded-card border border-border bg-surface p-3">
      <p className="text-sm font-semibold text-primary">{t('tileLayout.cardTitle')}</p>
      <div className="mt-2 space-y-2">
        {[...lines].map(([itemId, { name, counted: byNorm }]) => {
          const view = layouts.find((v) => v.estimateItemId === itemId);
          return (
            <div key={itemId} className="rounded-xl bg-surface-sunken p-2">
              <p className="text-xs font-semibold text-primary">{name}</p>
              {!view && (
                <p className="mt-0.5 text-xs text-amber-strong">
                  {byNorm ? t('tileLayout.cardNone') : t('tileLayout.cardNoNorm')}
                </p>
              )}
              {view?.paused && (
                <p className="mt-0.5 text-xs text-amber-strong">
                  {t('tileLayout.cardPaused', { format: `${view.tileShortMm}×${view.tileLongMm}` })}
                </p>
              )}
              {view && !view.paused && (
                <p className="mt-0.5 text-xs text-muted">
                  {t('tileLayout.cardLaid', { tiles: view.tilesToBuy, laid: formatNumber(view.laidArea, 3) })}
                </p>
              )}
              <Button variant={view && !view.paused ? 'secondary' : 'primary'} fullWidth className="mt-2"
                onClick={() => open(itemId)}>
                {!view ? t('tileLayout.cardLayOut') : view.paused ? t('tileLayout.cardRelay') : t('tileLayout.cardChange')}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
