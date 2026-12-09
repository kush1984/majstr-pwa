import type { CatalogItemResponse, Unit } from '@/api/types.ts';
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
 * What a fitting position's name says. `need`: one of these or it is not this work at all; `prefer`:
 * each one found is a point more («2,5» for socket cable); `avoid`: a name with one of these is a
 * different job that shares the word («автоматичні вимикачі» are not a light switch). Stems, lower
 * case — matched inside words. Checked against the real library names (owner's phone check).
 */
/** Weak-current cables share «кабель» with a power line but are another job and another price. */
const LOW_CURRENT = ['тв-', 'інтернет', 'вит', 'відеонагляд', 'телефон', 'антен'];

const NAME_HINTS: Record<PhotoQuantity['key'], { need: string[]; prefer?: string[]; avoid?: string[] }> = {
  'point:socket': { need: ['розетк'] },
  'point:switch': { need: ['вимикач'], avoid: ['автомат'] },
  'point:light': { need: ['світильник', 'люстр', 'точков'] },
  'point:water': { need: ['вивід', 'виводу', 'виводів'], prefer: ['вод'] },
  'point:drain': { need: ['каналіз'], prefer: ['вивід', 'виводу'] },
  'point:other': { need: [] },
  'route:sockets': { need: ['кабел', 'провод', 'провід'], prefer: ['2,5', '2.5', 'розетк'], avoid: LOW_CURRENT },
  'route:lighting': { need: ['кабел', 'провод', 'провід'], prefer: ['1,5', '1.5', 'освітл'], avoid: LOW_CURRENT },
  'route:power': { need: ['кабел', 'провод', 'провід'], prefer: ['силов', '×4', 'х4', 'x4', '×6', 'х6', 'x6'], avoid: LOW_CURRENT },
  'route:cold': { need: ['труб', 'водопров', 'водопостач'], prefer: ['водопров', 'водопостач', 'холодн'] },
  'route:hot': { need: ['труб', 'водопров', 'водопостач'], prefer: ['водопров', 'водопостач', 'гаряч'] },
  'route:drain': { need: ['каналіз'] },
  'route:heating': { need: ['опален'] },
  'route:other': { need: [] },
};

const fold = (s: string) => s.toLocaleLowerCase('uk');

/** A drawn mark is something to BUILD: taking out, finding or measuring the old is never it. */
const NOT_A_BUILD = ['демонтаж', 'пошук', 'вимірюван', 'ремонт'];
/** Words of putting a thing in — what a drawn mark asks for. */
const BUILD = ['встановлен', 'установк', 'монтаж', 'прокладан', 'прокладк', 'укладан'];

function score(q: PhotoQuantity, item: CatalogItemResponse): number {
  const hint = NAME_HINTS[q.key];
  const name = fold(item.name);
  if (!hint.need.length || !hint.need.some((w) => name.includes(w))) return 0;
  if (NOT_A_BUILD.some((w) => name.includes(w)) || (hint.avoid ?? []).some((w) => name.includes(w))) return 0;
  let s = 1;
  for (const w of hint.prefer ?? []) if (name.includes(w)) s += 1;
  // A photo counts WORK — the material is a later question (the calculator answers it).
  if (item.type === 'WORK') s += 0.5;
  if (BUILD.some((w) => name.includes(w))) s += 0.25;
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
