/**
 * The markup layer over one object photo (photo-markup, step 1) — a VECTOR document kept apart from
 * the photo, which is never changed. The portal, the photos link and «Поділитися» get a composite
 * rendered from it (`markupScene.ts` → `renderComposite.ts`); the layer stays editable.
 *
 * Coordinates are in the PHOTO's own pixel space (`w` × `h`, the size it was stored at), so a
 * layer drawn on a phone and one drawn on a desktop agree, and the composite is drawn at that size.
 *
 * Shape notes for what comes later, NOT built now (owner's brief, 2026-12-03):
 * - a dimension carries `source` — `manual` today, `laser` once a Bluetooth meter types into it;
 * - every element keeps its own value in millimetres, so «стіна мінус прорізи» can be read off a
 *   photo into measurements without re-asking;
 * - colours are trades (cold/hot water, electrics): a «траса» (V2) counts metres per colour.
 *
 * The electronic tape (owner, 2026-12-07 — «закладаємо що буде електронна рулетка»): every length a
 * master can type — a dimension, a route — carries `source`. A Bluetooth meter will deliver its reading
 * through the SAME reducer action the keypad uses (`setDim` / `setRoute` with `source: 'laser'`), into
 * the element whose panel is open; nothing else changes. Openings get it when the meter can send two.
 *
 * The server stores this JSON as given (`photo_markup.layer`) and checks only its outer shape and
 * size; the meaning lives here. Bump `MARKUP_VERSION` on any change a stored layer must survive.
 */
/** 2 = routes («Траса»): an older app would drop them on save, so it must refuse to save over one. */
export const MARKUP_VERSION = 2;

/** Semantic colours — the legend names them. Green is for dimensions, the rest are trades. */
export const MARKUP_COLORS = ['green', 'blue', 'red', 'yellow', 'orange', 'gray', 'black'] as const;
export type MarkupColor = (typeof MARKUP_COLORS)[number];

/** What a numbered point stands for. The legend counts each type («Розеток: 6»). */
export const POINT_TYPES = ['socket', 'switch', 'light', 'water', 'drain', 'other'] as const;
export type PointType = (typeof POINT_TYPES)[number];

/** Each point type has a natural colour; the master may still recolour one point. */
export const POINT_TYPE_COLOR: Record<PointType, MarkupColor> = {
  socket: 'yellow',
  switch: 'yellow',
  light: 'yellow',
  water: 'blue',
  drain: 'gray',
  other: 'black',
};

/**
 * What a route carries — each its own estimate line later («Прокладання кабелю 3×2,5», «Монтаж
 * каналізації»): the colour says whose work it is, the type what exactly runs there.
 */
export const ROUTE_TYPES = ['sockets', 'lighting', 'power', 'cold', 'hot', 'drain', 'heating', 'other'] as const;
export type RouteType = (typeof ROUTE_TYPES)[number];

export const ROUTE_TYPE_COLOR: Record<RouteType, MarkupColor> = {
  sockets: 'yellow',
  lighting: 'yellow',
  power: 'yellow',
  cold: 'blue',
  hot: 'red',
  drain: 'gray',
  heating: 'orange',
  other: 'black',
};

/** A route saved without a type (or with one this app does not know) is read by its colour. */
const ROUTE_TYPE_BY_COLOR: Partial<Record<MarkupColor, RouteType>> = {
  yellow: 'sockets', blue: 'cold', red: 'hot', gray: 'drain', orange: 'heating',
};

export type Pt = { x: number; y: number };
export type ValueSource = 'manual' | 'laser';

export type DimensionItem = {
  id: string;
  kind: 'dim';
  a: Pt;
  b: Pt;
  /** Millimetres; null until typed (a dimension may be drawn first and filled in later). */
  mm: number | null;
  source: ValueSource;
  color: MarkupColor;
};

export type OpeningItem = {
  id: string;
  kind: 'opening';
  /** Two opposite corners of an axis-aligned rectangle, in photo pixels. */
  a: Pt;
  b: Pt;
  widthMm: number | null;
  heightMm: number | null;
  count: number;
  color: MarkupColor;
};

export type PointItem = {
  id: string;
  kind: 'point';
  p: Pt;
  type: PointType;
  color: MarkupColor;
};

export type LabelItem = {
  id: string;
  kind: 'label';
  p: Pt;
  text: string;
  color: MarkupColor;
};

/**
 * A cable or a pipe as it runs: a broken line through the points the master tapped. Its length is the
 * one he typed (or the meter sent), else ESTIMATED from the photo's own scale (`mmPerPx`) — shown with
 * «≈» and never silently turned into a typed one.
 */
export type RouteItem = {
  id: string;
  kind: 'route';
  type: RouteType;
  pts: Pt[];
  /** Millimetres he typed / the meter sent; null = estimate from the photo. */
  mm: number | null;
  source: ValueSource;
  color: MarkupColor;
};

export type MarkupItem = DimensionItem | OpeningItem | PointItem | LabelItem | RouteItem;

export type MarkupUnit = 'cm' | 'm';

/** How big the marks are drawn: a wall photo reads at «l», a scanned plan needs «s» (owner, 2026-12-07). */
export const MARK_SIZES = ['s', 'm', 'l'] as const;
export type MarkSize = (typeof MARK_SIZES)[number];

export type MarkupLayer = {
  v: number;
  /** The photo's pixel size the coordinates are in. */
  w: number;
  h: number;
  /** How values are SHOWN; they are always stored in millimetres. */
  unit: MarkupUnit;
  /** Absent on a layer saved before the choice existed — read as «m». */
  size?: MarkSize;
  items: MarkupItem[];
};

export const MAX_ITEMS = 300;
export const MAX_LABEL_LENGTH = 80;
export const MAX_ROUTE_POINTS = 60;
/** 100 m — no wall on a photo is longer; a typo of an extra zero is refused, not drawn. */
export const MAX_MM = 100_000;

export function emptyLayer(w: number, h: number): MarkupLayer {
  return { v: MARKUP_VERSION, w, h, unit: 'cm', size: 'm', items: [] };
}

/** «245», «245,5» in cm → 2455 mm; «2,45» in m → 2450 mm. Empty or nonsense → null. */
export function parseLength(input: string, unit: MarkupUnit): number | null {
  const s = input.replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const mm = Math.round(Number(s) * (unit === 'm' ? 1000 : 10));
  return mm > 0 && mm <= MAX_MM ? mm : null;
}

/** 2455 mm → «245,5» (cm) or «2,455» (m) — the decimal comma, no unit. */
export function formatLength(mm: number, unit: MarkupUnit): string {
  const n = unit === 'm' ? mm / 1000 : mm / 10;
  const s = unit === 'm' ? String(Math.round(n * 1000) / 1000) : String(Math.round(n * 10) / 10);
  return s.replace('.', ',');
}

/** The keypad's starting text for a stored value — what the master would have typed. */
export function lengthDraft(mm: number | null, unit: MarkupUnit): string {
  return mm === null ? '' : formatLength(mm, unit);
}

/** Point numbers count per type, in the order placed: «розетка 1, 2, 3», «вимикач 1». */
export function pointNumbers(items: MarkupItem[]): Map<string, number> {
  const seen = new Map<PointType, number>();
  const out = new Map<string, number>();
  for (const it of items) {
    if (it.kind !== 'point') continue;
    const n = (seen.get(it.type) ?? 0) + 1;
    seen.set(it.type, n);
    out.set(it.id, n);
  }
  return out;
}

export function pointCounts(items: MarkupItem[]): Map<PointType, number> {
  const out = new Map<PointType, number>();
  for (const it of items) if (it.kind === 'point') out.set(it.type, (out.get(it.type) ?? 0) + 1);
  return out;
}

/** The colours actually used, in legend order — the legend lists nothing that is not on the photo. */
export function usedColors(items: MarkupItem[]): MarkupColor[] {
  const used = new Set(items.map((i) => i.color));
  return MARKUP_COLORS.filter((c) => used.has(c));
}

/**
 * Snap the second end of a line to the horizontal or the vertical through the first when it is
 * within `degrees` of it — a wall is drawn level even by a thumb. Returns the point to use.
 */
export function snapAxis(a: Pt, b: Pt, degrees = 6): Pt {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return b;
  const angle = Math.abs((Math.atan2(dy, dx) * 180) / Math.PI);
  if (angle <= degrees || angle >= 180 - degrees) return { x: b.x, y: a.y };
  if (Math.abs(angle - 90) <= degrees) return { x: a.x, y: b.y };
  return b;
}

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const isPt = (p: unknown): p is Pt =>
  typeof p === 'object' && p !== null && isNum((p as Pt).x) && isNum((p as Pt).y);
const isMm = (n: unknown): boolean => n === null || (isNum(n) && n > 0 && n <= MAX_MM);
const isColor = (c: unknown): c is MarkupColor => MARKUP_COLORS.includes(c as MarkupColor);

/**
 * A stored layer read back. Anything unknown is dropped rather than drawn wrong: a layer from a newer
 * app (higher `v`) is returned as is and the editor refuses to save over it (`isNewer`).
 */
export function parseLayer(raw: unknown): MarkupLayer | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const l = raw as Partial<MarkupLayer>;
  if (!isNum(l.v) || !isNum(l.w) || !isNum(l.h) || l.w <= 0 || l.h <= 0 || !Array.isArray(l.items)) {
    return null;
  }
  const items: MarkupItem[] = [];
  for (const it of l.items as Partial<MarkupItem>[]) {
    if (typeof it?.id !== 'string' || !isColor(it.color)) continue;
    switch (it.kind) {
      case 'dim': {
        const d = it as DimensionItem;
        if (isPt(d.a) && isPt(d.b) && isMm(d.mm)) {
          items.push({ id: d.id, kind: 'dim', a: d.a, b: d.b, mm: d.mm ?? null,
            source: d.source === 'laser' ? 'laser' : 'manual', color: d.color });
        }
        break;
      }
      case 'opening': {
        const o = it as OpeningItem;
        if (isPt(o.a) && isPt(o.b) && isMm(o.widthMm) && isMm(o.heightMm)) {
          items.push({ id: o.id, kind: 'opening', a: o.a, b: o.b, widthMm: o.widthMm ?? null,
            heightMm: o.heightMm ?? null, count: isNum(o.count) && o.count >= 1 ? Math.round(o.count) : 1,
            color: o.color });
        }
        break;
      }
      case 'point': {
        const p = it as PointItem;
        if (isPt(p.p) && POINT_TYPES.includes(p.type)) {
          items.push({ id: p.id, kind: 'point', p: p.p, type: p.type, color: p.color });
        }
        break;
      }
      case 'route': {
        const r = it as RouteItem;
        if (Array.isArray(r.pts) && r.pts.length >= 2 && r.pts.length <= MAX_ROUTE_POINTS && r.pts.every(isPt) && isMm(r.mm)) {
          const type = ROUTE_TYPES.includes(r.type) ? r.type : ROUTE_TYPE_BY_COLOR[r.color] ?? 'other';
          items.push({ id: r.id, kind: 'route', type, pts: r.pts.map((p) => ({ x: p.x, y: p.y })), mm: r.mm ?? null,
            source: r.source === 'laser' ? 'laser' : 'manual', color: r.color });
        }
        break;
      }
      case 'label': {
        const t = it as LabelItem;
        if (isPt(t.p) && typeof t.text === 'string' && t.text.trim()) {
          items.push({ id: t.id, kind: 'label', p: t.p, text: t.text.slice(0, MAX_LABEL_LENGTH), color: t.color });
        }
        break;
      }
    }
  }
  // An older layer is read as this version: what this app saves back is what it understands.
  return { v: Math.max(l.v, MARKUP_VERSION), w: l.w, h: l.h, unit: l.unit === 'm' ? 'm' : 'cm',
    size: MARK_SIZES.includes(l.size as MarkSize) ? l.size : 'm', items: items.slice(0, MAX_ITEMS) };
}

export function isNewer(layer: MarkupLayer): boolean {
  return layer.v > MARKUP_VERSION;
}

const segment = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);

/** A broken line's length in photo pixels. */
export function pathPx(pts: Pt[]): number {
  let sum = 0;
  for (let i = 1; i < pts.length; i++) sum += segment(pts[i - 1], pts[i]);
  return sum;
}

/** Shorter than this on the photo, a dimension says too little about the scale to be trusted. */
const MIN_SCALE_PX = 20;

/**
 * Millimetres per photo pixel, read off the dimensions he typed — the median, so one dimension on a
 * far wall does not drag the rest. Null = no typed dimension yet: a route then waits for its own
 * number. Only as good as the photo: a plan or a wall shot square-on is close, a room shot at an
 * angle is not — hence «≈» on everything it gives.
 */
export function mmPerPx(layer: Pick<MarkupLayer, 'items'>): number | null {
  const ratios: number[] = [];
  for (const it of layer.items) {
    if (it.kind !== 'dim' || it.mm === null) continue;
    const px = segment(it.a, it.b);
    if (px >= MIN_SCALE_PX) ratios.push(it.mm / px);
  }
  if (!ratios.length) return null;
  ratios.sort((x, y) => x - y);
  const mid = Math.floor(ratios.length / 2);
  return ratios.length % 2 ? ratios[mid] : (ratios[mid - 1] + ratios[mid]) / 2;
}

export type RouteLength = { mm: number; estimated: boolean };

/** The length a route shows: his own, else the photo's estimate, else null («?»). */
export function routeLength(it: RouteItem, scale: number | null): RouteLength | null {
  if (it.mm !== null) return { mm: it.mm, estimated: false };
  if (scale === null) return null;
  return { mm: Math.round(pathPx(it.pts) * scale), estimated: true };
}

/** 7400 mm → «7,4 м»; a route is read in metres whatever unit the dimensions use. */
export function formatMetres(mm: number): string {
  return `${String(Math.round(mm / 100) / 10).replace('.', ',')} м`;
}

/** `color` = the first such route's, for the legend's swatch. */
export type RouteTotal = { mm: number; estimated: boolean; routes: number; unknown: number; color: MarkupColor };

/**
 * Metres per route TYPE, in `ROUTE_TYPES` order: «Кабель розеток: 18,6 м». The legend prints it; the
 * estimate step will read the same figures, so there is one sum. `unknown` = routes with no length.
 */
export function routeTotals(layer: Pick<MarkupLayer, 'items'>): Map<RouteType, RouteTotal> {
  const scale = mmPerPx(layer);
  const found = new Map<RouteType, RouteTotal>();
  for (const it of layer.items) {
    if (it.kind !== 'route') continue;
    const t = found.get(it.type) ?? { mm: 0, estimated: false, routes: 0, unknown: 0, color: it.color };
    const len = routeLength(it, scale);
    found.set(it.type, len
      ? { ...t, mm: t.mm + len.mm, estimated: t.estimated || len.estimated, routes: t.routes + 1 }
      : { ...t, routes: t.routes + 1, unknown: t.unknown + 1 });
  }
  const out = new Map<RouteType, RouteTotal>();
  for (const type of ROUTE_TYPES) {
    const t = found.get(type);
    if (t) out.set(type, t);
  }
  return out;
}
