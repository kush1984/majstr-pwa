import type { CatalogItemResponse, EstimateItemResponse, Unit } from '@/api/types.ts';
import {
  type MarkupLayer,
  type PointType,
  type RouteType,
  POINT_TYPES,
  pointCounts,
  routeTotals,
} from './markupModel.ts';

/**
 * «В кошторис з фото» (photo-markup step 2, owner 2026-12-07) — what a marked-up photo COUNTS, turned
 * into estimate lines. PURE: the sheet only shows and sends what these functions give.
 *
 * <p>The app proposes, the master decides: a quantity is a figure he can change, the position is one
 * of HIS catalog's (so the price is his), and nothing is added until he taps. A position is pre-filled
 * only when he picked it for that kind before, or when exactly one fits by name and unit — and then it
 * says so («підібрано за назвою»).</p>
 */

/** One thing the photo counts: «Розетка ×6», «Кабель розеток ≈ 18,6 м». */
export type PhotoQuantity = {
  /** Stable across photos — the key his choice of position is remembered under. */
  key: `point:${PointType}` | `route:${RouteType}`;
  kind: 'point' | 'route';
  type: PointType | RouteType;
  /** Pieces, or metres to 0,1. */
  qty: number;
  /** Metres read off the photo's scale rather than typed — the sheet says «≈». */
  estimated: boolean;
  /** Routes of this type with no length at all — not in `qty`. */
  unknown: number;
  /** Already put into an estimate from this photo — `qty` is then what is left (set by the sheet). */
  taken?: number;
};

export function photoQuantities(layer: MarkupLayer): PhotoQuantity[] {
  const out: PhotoQuantity[] = [];
  const points = pointCounts(layer.items);
  for (const type of POINT_TYPES) {
    const n = points.get(type);
    if (n) out.push({ key: `point:${type}`, kind: 'point', type, qty: n, estimated: false, unknown: 0 });
  }
  for (const [type, t] of routeTotals(layer)) {
    // A route with no length yet still shows — as something to measure, not as 0 m.
    out.push({ key: `route:${type}`, kind: 'route', type, qty: Math.round(t.mm / 100) / 10,
      estimated: t.estimated, unknown: t.unknown });
  }
  return out;
}

const PIECE_UNITS: readonly Unit[] = ['PIECE', 'POINT', 'SET'];
const METRE_UNITS: readonly Unit[] = ['M', 'LINEAR_METER'];

/** A position can carry this quantity: pieces for a point, metres for a route. */
export function unitFits(q: Pick<PhotoQuantity, 'kind'>, unit: Unit): boolean {
  return (q.kind === 'point' ? PIECE_UNITS : METRE_UNITS).includes(unit);
}

/**
 * What a fitting position's name says. `need`: one of these or it is not this work at all; `also`:
 * and one of these too (a drain POINT is «вивід каналізації», not a valve on the sewer); `prefer`:
 * each one found is a point more («2,5» for socket cable); `avoid`: a name with one of these is a
 * different job that shares the word — a special-purpose one («розетка на дин-рейку», «RJ45»,
 * «ландшафтні світильники») or a neighbour («автоматичні вимикачі» are not a light switch). Without
 * `avoid` such a name ties with the plain position and, being shorter, is listed before it (owner,
 * 2026-12-18: a socket proposed «на дин-рейку», «RJ45», «для електроплити» and never the plain one).
 * Stems, lower case, matched at the START of a word: «провід» is not in «трубопровід», «розет» is
 * not in «водорозетки» — and short enough for «розеток», the plain position's plural (with «розетк»
 * the plain «…розеток та вимикачів» was never a socket at all). Checked against every name of the
 * library (all trades) — `toEstimate.test.ts`.
 */
/** Weak-current cables share «кабель» with a power line but are another job and another price. */
const LOW_CURRENT = ['тв', 'інтернет', 'rj45', 'вит', 'відеонагляд', 'телефон', 'антен'];
/** Things around a cable that are not laying it, and cables for one appliance. */
const NOT_A_CABLE_RUN = ['канал', 'лотк', 'кришк', 'перегородк', 'шинопровод', 'ретро', 'транше', 'генератор',
  'зарядн', 'прорізан', 'штробл'];
const CABLE = ['кабел', 'провод', 'провід'];
/** A pipe run on a wall photo: not the sewer's, the heating's, a cable's sleeve or outdoor work. */
const NOT_A_WATER_PIPE = ['каналіз', 'опален', 'кабел', 'теплоізоляц', 'дренаж', 'водосток', 'профільн', 'транше',
  'зовнішн', 'штробл'];

const NAME_HINTS: Record<PhotoQuantity['key'], { need: string[]; also?: string[]; prefer?: string[]; avoid?: string[] }> = {
  'point:socket': { need: ['розет'], prefer: ['підключен'],
    avoid: [...LOW_CURRENT, 'дин-рейк', 'силов', 'електроплит', 'промислов', 'фасад', 'вологозахищ', 'ip44', 'плитк'] },
  'point:switch': { need: ['вимикач'], prefer: ['підключен'], avoid: ['автомат', 'прохідн', 'перехресн', 'плитк'] },
  'point:light': { need: ['світильник', 'люстр', 'бра', 'софіт'], prefer: ['підключен'],
    avoid: ['гак', 'ландшафт', 'аварійн', 'евакуац', 'армстронг', 'треков', 'свердлін', 'платформ', 'складан'] },
  'point:water': { need: ['вивод', 'вивід'], prefer: ['вод', 'кінцев'], avoid: ['кабел', 'каналіз', 'світильник'] },
  'point:drain': { need: ['каналіз'], also: ['вивод', 'вивід'] },
  'point:other': { need: [] },
  'route:sockets': { need: CABLE, prefer: ['2,5', '2.5', 'розет'], avoid: [...LOW_CURRENT, ...NOT_A_CABLE_RUN, 'силов'] },
  'route:lighting': { need: CABLE, prefer: ['1,5', '1.5', 'освітл'], avoid: [...LOW_CURRENT, ...NOT_A_CABLE_RUN, 'силов'] },
  'route:power': { need: CABLE, prefer: ['силов', '×4', 'х4', 'x4', '×6', 'х6', 'x6'], avoid: [...LOW_CURRENT, ...NOT_A_CABLE_RUN] },
  'route:cold': { need: ['труб', 'водопров', 'водопостач'], prefer: ['водопров', 'водопостач', 'холодн'], avoid: NOT_A_WATER_PIPE },
  'route:hot': { need: ['труб', 'водопров', 'водопостач'], prefer: ['водопров', 'водопостач', 'гаряч'], avoid: NOT_A_WATER_PIPE },
  'route:drain': { need: ['каналіз'], prefer: ['труб'], avoid: ['шумоізоляц', 'зовнішн', 'штробл', 'заробк'] },
  'route:heating': { need: ['опален'], prefer: ['труб', 'прокладан'], avoid: ['кабел', 'штробл', 'заробк'] },
  'route:other': { need: [] },
};

const fold = (s: string) => s.toLocaleLowerCase('uk');

/** `stem` begins a word of `name` (folded): anything but a letter before it. «2,5» after «3×» counts. */
function hasStem(name: string, stem: string): boolean {
  for (let i = name.indexOf(stem); i >= 0; i = name.indexOf(stem, i + 1)) {
    if (i === 0 || !/\p{L}/u.test(name[i - 1])) return true;
  }
  return false;
}
const hasAny = (name: string, stems: readonly string[]) => stems.some((w) => hasStem(name, w));

/** A drawn mark is something to BUILD: taking out, finding, measuring, checking or patching the old is never it. */
const NOT_A_BUILD = ['демонтаж', 'пошук', 'вимірюван', 'ремонт', 'перевірк', 'прочищ', 'фарбуван', 'заробк', 'закладен'];
/** Words of putting a thing in — what a drawn mark asks for. */
const BUILD = ['встановлен', 'установк', 'монтаж', 'прокладан', 'прокладк', 'укладан'];

function score(q: PhotoQuantity, item: CatalogItemResponse): number {
  const hint = NAME_HINTS[q.key];
  const name = fold(item.name);
  if (!hint.need.length || !hasAny(name, hint.need) || (hint.also && !hasAny(name, hint.also))) return 0;
  if (hasAny(name, NOT_A_BUILD) || hasAny(name, hint.avoid ?? [])) return 0;
  let s = 1;
  for (const w of hint.prefer ?? []) if (hasStem(name, w)) s += 1;
  // A photo counts WORK — the material is a later question (the calculator answers it).
  if (item.type === 'WORK') s += 0.5;
  if (hasAny(name, BUILD)) s += 0.25;
  return s;
}

/**
 * When no ONE position wins, the closest few for one tap («Можливо: …») — the best first, a shorter
 * (plainer) name before a longer one. Never pre-ticked: he chooses, and the choice is remembered.
 */
export function candidates(q: PhotoQuantity, catalog: CatalogItemResponse[], n = 3): CatalogItemResponse[] {
  return catalog
    .filter((i) => !i.hidden && unitFits(q, i.unit))
    .map((item) => ({ item, s: score(q, item) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.item.name.length - b.item.name.length)
    .slice(0, n)
    .map((x) => x.item);
}

export type Suggestion = { item: CatalogItemResponse; why: 'remembered' | 'byName' };

/**
 * The position to pre-fill: the one he chose for this kind last time (still in his catalog, still
 * fitting), else the ONE best match by name — a tie is no suggestion, he picks.
 */
export function suggest(q: PhotoQuantity, catalog: CatalogItemResponse[], remembered: string | undefined): Suggestion | null {
  const fitting = catalog.filter((i) => !i.hidden && unitFits(q, i.unit));
  if (remembered) {
    const item = fitting.find((i) => i.id === remembered);
    if (item) return { item, why: 'remembered' };
  }
  let best: CatalogItemResponse | null = null;
  let bestScore = 0;
  let tie = false;
  for (const item of fitting) {
    const s = score(q, item);
    if (s > bestScore) { best = item; bestScore = s; tie = false; } else if (s > 0 && s === bestScore) tie = true;
  }
  return best && !tie ? { item: best, why: 'byName' } : null;
}

/** The catalog for picking by hand: fitting units first, then by name, filtered by what he typed. */
export function pickList(q: Pick<PhotoQuantity, 'kind'>, catalog: CatalogItemResponse[], search: string): CatalogItemResponse[] {
  const term = fold(search.trim());
  return catalog
    .filter((i) => !i.hidden && i.unit !== 'PERCENT' && (!term || fold(i.name).includes(term)))
    .sort((a, b) => Number(unitFits(q, b.unit)) - Number(unitFits(q, a.unit)) || a.name.localeCompare(b.name, 'uk'));
}

// ---- one line per position (owner, 2026-12-11) -------------------------------------------------
// «Якщо це кошторис один на декілька кімнат, то треба все зливати»: the second wall's sockets join
// the first wall's line — 6 + 4 = 10 шт, not two «Встановлення розетки» rows the client reads as a
// double charge.

export type PlannedAdd = { item: CatalogItemResponse; quantity: number };
/** An existing line takes the photo's quantity on top: `quantity` is the line's NEW total. */
export type PlannedMerge = { line: EstimateItemResponse; item: CatalogItemResponse; added: number; quantity: number };

const sameText = (a: string, b: string) => fold(a.trim()) === fold(b.trim());

/**
 * The line a position's quantity joins: same name, unit and type. Not a «%» line, and not one whose
 * quantity the object's measurements compute — a typed sum on top would cut it loose from them.
 * A line outside every room first (the photo carries none), else the first one in the estimate.
 */
export function mergeTarget(item: CatalogItemResponse, lines: EstimateItemResponse[]): EstimateItemResponse | null {
  const fits = lines.filter((l) => l.unit !== 'PERCENT' && l.unit === item.unit && l.type === item.type
    && sameText(l.name, item.name) && !(l.measurementRefs.length > 0 && !l.quantityManual));
  return fits.find((l) => !l.room) ?? fits[0] ?? null;
}

/**
 * What «Додати» does: the same position picked for two kinds is ONE quantity (sockets and lighting
 * both onto one cable), and a position already in the estimate grows instead of repeating.
 */
export function planAdd(picks: PlannedAdd[], lines: EstimateItemResponse[]): { adds: PlannedAdd[]; merges: PlannedMerge[] } {
  const summed = new Map<string, PlannedAdd>();
  for (const p of picks) {
    const was = summed.get(p.item.id);
    summed.set(p.item.id, { item: p.item, quantity: round3((was?.quantity ?? 0) + p.quantity) });
  }
  const adds: PlannedAdd[] = [];
  const merges: PlannedMerge[] = [];
  for (const p of summed.values()) {
    const line = mergeTarget(p.item, lines);
    if (line) merges.push({ line, item: p.item, added: p.quantity, quantity: round3(line.quantity + p.quantity) });
    else adds.push(p);
  }
  return { adds, merges };
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

// ---- his choices, remembered on this phone ------------------------------------------------------
// A convenience, not data: lost (another phone, cleared storage), he picks once more.

const STORE_KEY = 'majstr.markupToEstimate.v1';

export function rememberedChoices(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function rememberChoices(choices: Record<string, string>): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ ...rememberedChoices(), ...choices }));
  } catch {
    // Private mode / blocked storage: next time he picks again.
  }
}
