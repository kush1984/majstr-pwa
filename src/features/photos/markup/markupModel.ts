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
/**
 * 2 = routes («Траса»): an older app would drop them on save, so it must refuse to save over one.
 * 3 = a wall reference («Еталон стіни», `plane`). Only a layer that HOLDS one is stored as 3
 * (`storedVersion`): a phone still on the previous app keeps editing every other photo.
 */
export const MARKUP_VERSION = 3;
/** What a layer with no `plane` is stored as — the version the previous app understands. */
const BASE_VERSION = 2;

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

/**
 * «Еталон стіни» (owner, 2026-12-12, after ImageMeter's Perspective Reference): four corners of something
 * rectangular on one flat surface — the wall itself, a door, a tile — and its real width × height. It lets
 * the photo be read as if taken square-on, so a route lying on that surface is measured right on a photo
 * shot at an angle. `pts` go round from the top-left (`orderCorners`), so `widthMm` is the top side.
 */
export type PlaneItem = {
  id: string;
  kind: 'plane';
  pts: Pt[];
  widthMm: number | null;
  heightMm: number | null;
  color: MarkupColor;
};

export type MarkupItem = DimensionItem | OpeningItem | PointItem | LabelItem | RouteItem | PlaneItem;

/** An element's handles: a point's spot, a line's two ends, a route's or a wall reference's corners. */
export function itemPts(it: MarkupItem): Pt[] {
  if (it.kind === 'point' || it.kind === 'label') return [it.p];
  if (it.kind === 'route' || it.kind === 'plane') return it.pts;
  return [it.a, it.b];
}

/** Millimetres as a third unit (owner, 2026-12-17: tradesmen read tapes and plans in mm). */
export type MarkupUnit = 'mm' | 'cm' | 'm';
export const MARKUP_UNITS: readonly MarkupUnit[] = ['mm', 'cm', 'm'];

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
  return { v: BASE_VERSION, w, h, unit: 'cm', size: 'm', items: [] };
}

/** The version a layer is stored as: 3 only when it holds a `plane`; a newer app's layer keeps its own. */
export function storedVersion(layer: Pick<MarkupLayer, 'v' | 'items'>): number {
  if (layer.v > MARKUP_VERSION) return layer.v;
  return layer.items.some((i) => i.kind === 'plane') ? MARKUP_VERSION : BASE_VERSION;
}

/** «245», «245,5» in cm → 2455 mm; «2,45» in m → 2450 mm. Empty or nonsense → null. */
export function parseLength(input: string, unit: MarkupUnit): number | null {
  const s = input.replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const mm = Math.round(Number(s) * (unit === 'm' ? 1000 : unit === 'mm' ? 1 : 10));
  return mm > 0 && mm <= MAX_MM ? mm : null;
}

/** 2455 mm → «2455» (mm), «245,5» (cm) or «2,455» (m) — the decimal comma, no unit. */
export function formatLength(mm: number, unit: MarkupUnit): string {
  if (unit === 'mm') return String(Math.round(mm));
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
      case 'plane': {
        const q = it as PlaneItem;
        if (Array.isArray(q.pts) && q.pts.length === 4 && q.pts.every(isPt) && isMm(q.widthMm) && isMm(q.heightMm)) {
          items.push({ id: q.id, kind: 'plane', pts: q.pts.map((p) => ({ x: p.x, y: p.y })), widthMm: q.widthMm ?? null,
            heightMm: q.heightMm ?? null, color: q.color });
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
  // An older layer is read as what this app saves back: the version its items need, never less than 2.
  const kept = items.slice(0, MAX_ITEMS);
  return { v: storedVersion({ v: l.v, items: kept }), w: l.w, h: l.h, unit: l.unit === 'm' || l.unit === 'mm' ? l.unit : 'cm',
    size: MARK_SIZES.includes(l.size as MarkSize) ? l.size : 'm', items: kept };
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
 * far wall does not drag the rest. With no typed dimension, a wall reference with both sizes gives it
 * (its perimeter in mm over its perimeter on the photo — owner, 2026-12-17: «воно ж знає вже якісь
 * розміри»), so a route running past the reference's edge is not left at «?». Null = neither: a route
 * then waits for its own number. Only as good as the photo: a plan or a wall shot square-on is close,
 * a room shot at an angle is not — hence «≈» on everything it gives.
 */
export function mmPerPx(layer: Pick<MarkupLayer, 'items'>): number | null {
  const ratios: number[] = [];
  for (const it of layer.items) {
    if (it.kind !== 'dim' || it.mm === null) continue;
    const px = segment(it.a, it.b);
    if (px >= MIN_SCALE_PX) ratios.push(it.mm / px);
  }
  if (!ratios.length) {
    for (const it of layer.items) {
      if (it.kind !== 'plane' || !planeFrame(it)) continue;
      const px = pathPx([...it.pts, it.pts[0]]);
      if (px >= MIN_SCALE_PX) ratios.push((2 * ((it.widthMm ?? 0) + (it.heightMm ?? 0))) / px);
    }
  }
  if (!ratios.length) return null;
  ratios.sort((x, y) => x - y);
  const mid = Math.floor(ratios.length / 2);
  return ratios.length % 2 ? ratios[mid] : (ratios[mid - 1] + ratios[mid]) / 2;
}

export type RouteLength = { mm: number; estimated: boolean };

/**
 * The length a route shows: his own; else, when every corner lies on a wall reference, measured ON that
 * wall (the angle of the shot taken out); else the photo's scale; else null («?»). With no reference on
 * the photo this is what it always was.
 */
export function routeLength(it: RouteItem, scale: number | null, planes: readonly PlaneFrame[] = []): RouteLength | null {
  if (it.mm !== null) return { mm: it.mm, estimated: false };
  const plane = planes.find((f) => it.pts.every((p) => f.contains(p)));
  if (plane) return { mm: Math.round(plane.pathMm(it.pts)), estimated: true };
  if (scale === null) return null;
  return { mm: Math.round(pathPx(it.pts) * scale), estimated: true };
}

/** A leg from `a` to `b` in millimetres: on a wall reference holding both, else by the photo's scale. */
export function legMm(a: Pt, b: Pt, scale: number | null, planes: readonly PlaneFrame[] = []): number | null {
  const plane = planes.find((f) => f.contains(a) && f.contains(b));
  if (plane) return plane.pathMm([a, b]);
  return scale === null ? null : segment(a, b) * scale;
}

// ---- «Еталон стіни»: the photo read as if square-on -----------------------------------------------

/**
 * Four corners in order round the quadrilateral, starting at the top-left (smallest x + y): the master
 * may tap them in any order. Sorting by angle round the centre never makes the sides cross.
 */
export function orderCorners(pts: readonly Pt[]): Pt[] {
  const cx = pts.reduce((sum, p) => sum + p.x, 0) / pts.length;
  const cy = pts.reduce((sum, p) => sum + p.y, 0) / pts.length;
  const round = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  let start = 0;
  round.forEach((p, i) => { if (p.x + p.y < round[start].x + round[start].y) start = i; });
  return [...round.slice(start), ...round.slice(0, start)];
}

/** A quadrilateral a wall's rectangle can be: four corners, every turn the same way, none on a line. */
export function isConvexQuad(pts: readonly Pt[]): boolean {
  if (pts.length !== 4) return false;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const c = pts[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) return false;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return true;
}

type M3 = [number, number, number, number, number, number, number, number, number];

/** The projective map of the unit square's corners (0,0) (1,0) (1,1) (0,1) onto `q` (Heckbert, 1989). */
function squareToQuad(q: readonly Pt[]): M3 {
  const [p0, p1, p2, p3] = q;
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  if (Math.abs(sx) < 1e-9 && Math.abs(sy) < 1e-9) {
    return [p1.x - p0.x, p2.x - p1.x, p0.x, p1.y - p0.y, p2.y - p1.y, p0.y, 0, 0, 1];
  }
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den;
  const h = (dx1 * sy - sx * dy1) / den;
  return [p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x, p0.x,
    p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y, p0.y, g, h, 1];
}

function invert(m: M3): M3 {
  const [a, b, c, d, e, f, g, h, i] = m;
  return [e * i - f * h, c * h - b * i, b * f - c * e,
    f * g - d * i, a * i - c * g, c * d - a * f,
    d * h - e * g, b * g - a * h, a * e - b * d];
}

function apply(m: M3, p: Pt): Pt {
  const w = m[6] * p.x + m[7] * p.y + m[8];
  return { x: (m[0] * p.x + m[1] * p.y + m[2]) / w, y: (m[3] * p.x + m[4] * p.y + m[5]) / w };
}

/** A wall reference ready to measure on: photo pixels ↔ millimetres on that wall. */
export type PlaneFrame = {
  id: string;
  widthMm: number;
  heightMm: number;
  /** A photo point → millimetres on the wall, from its top-left corner. */
  toWall: (p: Pt) => Pt;
  /** Millimetres on the wall → the photo point. */
  toPhoto: (u: Pt) => Pt;
  /** On the wall, or within a small margin of its edge (a cable run to the very corner). */
  contains: (p: Pt) => boolean;
  /** A broken line's length on the wall, in millimetres. */
  pathMm: (pts: readonly Pt[]) => number;
};

/** On the wall within this share of its size past an edge still counts as on it: a cable run to the
 *  wall's very corner overshoots it by a finger (seen in the browser check, 2026-12-12). */
const PLANE_MARGIN = 0.1;

/** The reference as a measuring frame — null until both sizes are typed and the corners make a quad. */
export function planeFrame(it: PlaneItem): PlaneFrame | null {
  if (it.widthMm === null || it.heightMm === null || !isConvexQuad(it.pts)) return null;
  const W = it.widthMm;
  const H = it.heightMm;
  const fwd = squareToQuad(it.pts);
  const back = invert(fwd);
  const toWall = (p: Pt): Pt => { const u = apply(back, p); return { x: u.x * W, y: u.y * H }; };
  const toPhoto = (u: Pt): Pt => apply(fwd, { x: u.x / W, y: u.y / H });
  const contains = (p: Pt): boolean => {
    const u = apply(back, p);
    return Number.isFinite(u.x) && Number.isFinite(u.y)
      && u.x >= -PLANE_MARGIN && u.x <= 1 + PLANE_MARGIN && u.y >= -PLANE_MARGIN && u.y <= 1 + PLANE_MARGIN;
  };
  const pathMm = (pts: readonly Pt[]): number => {
    let sum = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = toWall(pts[i - 1]);
      const b = toWall(pts[i]);
      sum += Math.hypot(b.x - a.x, b.y - a.y);
    }
    return sum;
  };
  return { id: it.id, widthMm: W, heightMm: H, toWall, toPhoto, contains, pathMm };
}

/** Every wall reference on the layer that can measure, newest first (a later one drawn over wins). */
export function planeFrames(layer: Pick<MarkupLayer, 'items'>): PlaneFrame[] {
  const out: PlaneFrame[] = [];
  for (let i = layer.items.length - 1; i >= 0; i--) {
    const it = layer.items[i];
    if (it.kind !== 'plane') continue;
    const f = planeFrame(it);
    if (f) out.push(f);
  }
  return out;
}

/**
 * An opening drawn on a wall reference, measured on the wall: the mean of its top and bottom edges ×
 * the mean of its sides, to 10 mm. Null when any of its corners is off every reference, or the
 * reference has no size. A suggestion the master TAKES (a button), never a silent value.
 */
export function openingOnPlane(it: OpeningItem, planes: readonly PlaneFrame[]): { w: number; h: number } | null {
  const x0 = Math.min(it.a.x, it.b.x);
  const x1 = Math.max(it.a.x, it.b.x);
  const y0 = Math.min(it.a.y, it.b.y);
  const y1 = Math.max(it.a.y, it.b.y);
  const corners = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const f = planes.find((q) => corners.every((c) => q.contains(c)));
  if (!f) return null;
  const [tl, tr, br, bl] = corners.map(f.toWall);
  const len = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
  const round = (mm: number) => Math.round(mm / 10) * 10;
  const w = round((len(tl, tr) + len(bl, br)) / 2);
  const h = round((len(tl, bl) + len(tr, br)) / 2);
  return w > 0 && h > 0 ? { w, h } : null;
}

/** The biggest wall reference with both sizes typed — what «В обміри» may take as the wall. */
export function biggestPlane(layer: Pick<MarkupLayer, 'items'>): PlaneItem | null {
  let best: PlaneItem | null = null;
  for (const it of layer.items) {
    if (it.kind !== 'plane' || it.widthMm === null || it.heightMm === null) continue;
    if (!best || it.widthMm * it.heightMm > best.widthMm! * best.heightMm!) best = it;
  }
  return best;
}

/** The grid drawn on a reference while it is picked: a step in round centimetres, about ten lines across. */
export function planeGrid(f: PlaneFrame): { a: Pt; b: Pt }[] {
  const longest = Math.max(f.widthMm, f.heightMm);
  const step = [100, 200, 250, 500, 1000, 2000].find((s) => longest / s <= 12) ?? 5000;
  const lines: { a: Pt; b: Pt }[] = [];
  for (let x = step; x < f.widthMm - 1; x += step) lines.push({ a: f.toPhoto({ x, y: 0 }), b: f.toPhoto({ x, y: f.heightMm }) });
  for (let y = step; y < f.heightMm - 1; y += step) lines.push({ a: f.toPhoto({ x: 0, y }), b: f.toPhoto({ x: f.widthMm, y }) });
  return lines;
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
  const planes = planeFrames(layer);
  const found = new Map<RouteType, RouteTotal>();
  for (const it of layer.items) {
    if (it.kind !== 'route') continue;
    const t = found.get(it.type) ?? { mm: 0, estimated: false, routes: 0, unknown: 0, color: it.color };
    const len = routeLength(it, scale, planes);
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
