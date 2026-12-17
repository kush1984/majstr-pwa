import {
  type MarkupColor,
  type MarkupItem,
  type MarkupLayer,
  type MarkSize,
  type MarkupUnit,
  type PointType,
  type Pt,
  type RouteType,
  type ValueSource,
  MAX_ITEMS,
  MAX_ROUTE_POINTS,
  POINT_TYPE_COLOR,
  ROUTE_TYPE_COLOR,
  mmPerPx,
  orderCorners,
  planeFrames,
  routeLength,
  snapAxis,
} from './markupModel.ts';
import { aim } from './markupAim.ts';
import { hitTest } from './markupScene.ts';

/**
 * What the markup editor knows, and every change it can make — PURE, so the rules of a tap are
 * tested without a canvas or a finger.
 *
 * <p><b>A tool is ARMED for one element (redesign 2026-12-09, after ImageMeter / Procore):</b> nothing is
 * placed unless a tool is armed. A dimension or an opening is drawn (press → drag → release, or tap → tap)
 * and the editor goes back to VIEW, where a tap only selects or lets go — a stray tap can no longer leave
 * a dot. «+ Розмір» re-arms the last tool. Points, labels and route corners are placed at the screen's
 * CROSSHAIR with a button (`placeAt`, `routeAdd`), so those tools stay armed: no tap places them.</p>
 *
 * <p>A route corner placed on a point lands ON it — a cable runs to the socket, not next to it. Where a
 * crosshair element lands is `aim` (guides to what is placed, «Рівно» on a route's legs).</p>
 */
export type Tool = 'dim' | 'opening' | 'point' | 'label' | 'route' | 'plane';

export type Panel =
  | null
  | { kind: 'dim'; id: string }
  | { kind: 'opening'; id: string }
  | { kind: 'route'; id: string }
  | { kind: 'plane'; id: string }
  | { kind: 'label'; id: string | null; p: Pt }
  | { kind: 'more' }
  | { kind: 'feedback' };

export interface EditorState {
  layer: MarkupLayer;
  /** Layers before each change, newest last — «↶ Скасувати». */
  past: MarkupLayer[];
  tool: Tool;
  /** The tool places something. False = VIEW: a tap selects or lets go, nothing is drawn. */
  armed: boolean;
  /** The first tap of a two-tap tool, waiting for its second. */
  pending: Pt | null;
  /** The corners of a route — or of a wall reference («Еталон стіни») — being placed; null = none under
   *  way. One field for both, so «↶», «Скасувати початок» and «Готово» treat them alike. */
  route: Pt[] | null;
  selectedId: string | null;
  pointType: PointType;
  /** What the next route carries; its colour follows unless one was picked by hand after. */
  routeType: RouteType;
  /** A colour the master picked for what he draws next; null = each tool's own colour. */
  color: MarkupColor | null;
  /** «Рівно»: every route leg strictly level or plumb (owner, 2026-12-12). Kept on this phone. */
  straight: boolean;
  panel: Panel;
  hiddenWorks: boolean;
}

export type EditorAction =
  | { type: 'tap'; p: Pt; tolerance: number; id: string }
  | { type: 'dragStart'; id?: string }
  | { type: 'drag'; id: string; part: DragPart; p: Pt }
  /** The first end of a dimension / opening, dragged before the second tap (owner, 2026-12-09). */
  | { type: 'movePending'; p: Pt }
  /** «Скасувати початок»: the first end is dropped, nothing was drawn. */
  | { type: 'cancelPending' }
  /** A point at the crosshair (the point tool), or a label's place (opens its words). */
  | { type: 'placeAt'; p: Pt; tolerance: number; id: string }
  /** A route corner at the crosshair; on a point it lands ON the point. */
  | { type: 'routeAdd'; p: Pt; tolerance: number; id?: string }
  /** Back to VIEW: the armed tool is put down, a half-drawn element dropped. */
  | { type: 'disarm' }
  /** `source` = 'laser' when the electronic tape sent it (see markupModel); the keypad omits it. */
  | { type: 'setDim'; id: string; mm: number | null; next?: boolean; source?: ValueSource }
  | { type: 'setRoute'; id: string; mm: number | null; source?: ValueSource }
  /** `p` = the crosshair: the route ends THERE unless it already ends on that spot (owner, 2026-12-17 —
   *  «Завершити» ended on the last «＋», so the dashed leg he was looking at was silently dropped).
   *  No `p` (a mouse that left the photo, Enter, a double click): it ends on its last corner. */
  | { type: 'finishRoute'; id: string; p?: Pt; tolerance?: number }
  /** «↶»: the last corner of the route under way goes; the first one gone = no route. */
  | { type: 'routeUndo' }
  | { type: 'setOpening'; id: string; widthMm: number | null; heightMm: number | null; count: number }
  /** A wall reference's real size; `id` = the new reference when the fourth corner places it. */
  | { type: 'setPlane'; id: string; widthMm: number | null; heightMm: number | null }
  | { type: 'setLabel'; id: string | null; p: Pt; text: string; newId: string }
  | { type: 'deleteSelected' }
  | { type: 'setColor'; color: MarkupColor }
  | { type: 'setTool'; tool: Tool }
  | { type: 'setPointType'; pointType: PointType }
  /** No `id` = for the next route; an `id` = retype that route (its colour follows). */
  | { type: 'setRouteType'; routeType: RouteType; id?: string }
  | { type: 'setStraight'; straight: boolean }
  | { type: 'setUnit'; unit: MarkupUnit }
  | { type: 'setSize'; size: MarkSize }
  | { type: 'toggleHidden' }
  | { type: 'panel'; panel: Panel }
  | { type: 'undo' };

/** An end of a line, a point, or (a number) a route's corner. */
export type DragPart = 'a' | 'b' | 'p' | number;

const HISTORY = 60;

export function initialState(layer: MarkupLayer, hiddenWorks: boolean, routeType: RouteType = 'sockets',
  straight = false): EditorState {
  return { layer, past: [], tool: 'dim', armed: false, pending: null, route: null, selectedId: null, pointType: 'socket',
    routeType, color: null, straight, panel: null, hiddenWorks };
}

function commit(s: EditorState, layer: MarkupLayer): EditorState {
  return { ...s, layer, past: [...s.past, s.layer].slice(-HISTORY) };
}

function withItems(layer: MarkupLayer, items: MarkupItem[]): MarkupLayer {
  return { ...layer, items };
}

function replaceItem(layer: MarkupLayer, id: string, edit: (it: MarkupItem) => MarkupItem): MarkupLayer {
  return withItems(layer, layer.items.map((it) => (it.id === id ? edit(it) : it)));
}

const near = (a: Pt, b: Pt, tol: number) => Math.hypot(a.x - b.x, a.y - b.y) < tol;

function tap(s: EditorState, p: Pt, tolerance: number, id: string): EditorState {
  // VIEW, or a crosshair tool (points, routes, labels are placed by their button, never by a tap): a tap
  // on an element picks it — its number opens its panel — and a tap on nothing lets the pick go.
  if (!s.armed || (s.tool !== 'dim' && s.tool !== 'opening')) {
    if (s.pending || s.route) return s;
    const hit = hitTest(s.layer, p, tolerance, s.selectedId);
    const it = hit?.part === 'body' ? s.layer.items.find((i) => i.id === hit.id) : undefined;
    if (!it) return s.selectedId || s.panel ? { ...s, selectedId: null, panel: null } : s;
    return { ...s, selectedId: it.id, panel: panelFor(it) };
  }
  if (s.layer.items.length >= MAX_ITEMS) return s;
  if (!s.pending) return { ...s, pending: p, selectedId: null, panel: null };
  const a = s.pending;
  const b = s.tool === 'dim' ? snapAxis(a, p) : p;
  if (near(a, b, tolerance)) return { ...s, pending: null }; // a double tap on one spot is not a line
  const color = s.color ?? 'green';
  const item: MarkupItem = s.tool === 'dim'
    ? { id, kind: 'dim', a, b, mm: null, source: 'manual', color }
    : { id, kind: 'opening', a, b, widthMm: null, heightMm: null, count: 1, color };
  const next = commit(s, withItems(s.layer, [...s.layer.items, item]));
  // One element per arming: the editor is back in VIEW, the keypad open for what was just drawn.
  return { ...next, pending: null, armed: false, selectedId: id, panel: { kind: s.tool, id } };
}

/** The panel an element opens when picked — a point has none (its bar is in the editor). */
function panelFor(it: MarkupItem): Panel {
  return it.kind === 'dim' ? { kind: 'dim', id: it.id }
    : it.kind === 'opening' ? { kind: 'opening', id: it.id }
      : it.kind === 'route' ? { kind: 'route', id: it.id }
        : it.kind === 'label' ? { kind: 'label', id: it.id, p: it.p }
          : it.kind === 'plane' ? { kind: 'plane', id: it.id }
            : null;
}

/** The crosshair's button: a point of the chosen type, or the place of a new label. */
function placeAt(s: EditorState, raw: Pt, tolerance: number, id: string): EditorState {
  if (s.layer.items.length >= MAX_ITEMS) return s;
  const { p } = aim(s.layer, null, raw, tolerance, { straight: false, corner: false });
  if (s.tool === 'label') return { ...s, selectedId: null, panel: { kind: 'label', id: null, p } };
  if (s.tool !== 'point') return s;
  const item: MarkupItem = { id, kind: 'point', p, type: s.pointType, color: s.color ?? POINT_TYPE_COLOR[s.pointType] };
  return { ...commit(s, withItems(s.layer, [...s.layer.items, item])), selectedId: null };
}

/**
 * A wall reference's corner at the crosshair. The fourth places it — corners put in round order from the
 * top-left whatever order he tapped — and asks for its real width × height.
 */
function planeCornerAdd(s: EditorState, raw: Pt, tolerance: number, id: string): EditorState {
  if (s.layer.items.length >= MAX_ITEMS) return s;
  const { p } = aim(s.layer, s.route, raw, tolerance, { straight: false, corner: false });
  const corners = s.route ?? [];
  if (corners.some((q) => near(q, p, tolerance))) return s; // one corner twice is not a rectangle
  const next = [...corners, p];
  if (next.length < 4) return { ...s, route: next, selectedId: null, panel: null };
  const item: MarkupItem = { id, kind: 'plane', pts: orderCorners(next), widthMm: null, heightMm: null, color: s.color ?? 'green' };
  const placed = commit(s, withItems(s.layer, [...s.layer.items, item]));
  return { ...placed, route: null, armed: false, selectedId: id, panel: { kind: 'plane', id } };
}

function routeAdd(s: EditorState, raw: Pt, tolerance: number, id?: string): EditorState {
  if (s.tool === 'plane') return id ? planeCornerAdd(s, raw, tolerance, id) : s;
  if (s.tool !== 'route') return s;
  const { p } = aim(s.layer, s.route, raw, tolerance, { straight: s.straight, corner: true });
  if (!s.route) return { ...s, route: [p], selectedId: null, panel: null };
  if (s.route.length >= MAX_ROUTE_POINTS) return s;
  const last = s.route[s.route.length - 1];
  if (near(last, p, tolerance)) return s; // the same spot twice is not a corner
  return { ...s, route: [...s.route, p] };
}

function finishRoute(s: EditorState, id: string, at?: Pt, tolerance = 0): EditorState {
  const pts = at && s.route ? routeAdd(s, at, tolerance).route ?? s.route : s.route;
  // One corner and nothing at the crosshair to end on: not a route yet — keep drawing.
  if (pts && pts.length < 2 && at) return s;
  if (!pts || pts.length < 2) return { ...s, route: null };
  const item: MarkupItem = { id, kind: 'route', type: s.routeType, pts, mm: null, source: 'manual',
    color: s.color ?? ROUTE_TYPE_COLOR[s.routeType] };
  const next = commit(s, withItems(s.layer, [...s.layer.items, item]));
  // With a typed dimension (or a wall reference under it) the length is already estimated; without, ask.
  const panel: Panel = routeLength(item, mmPerPx(next.layer), planeFrames(next.layer)) === null ? { kind: 'route', id } : null;
  return { ...next, route: null, armed: false, selectedId: id, panel };
}

export function editorReducer(s: EditorState, a: EditorAction): EditorState {
  switch (a.type) {
    case 'tap':
      return tap(s, a.p, a.tolerance, a.id);
    case 'placeAt':
      return placeAt(s, a.p, a.tolerance, a.id);
    case 'routeAdd':
      return routeAdd(s, a.p, a.tolerance, a.id);
    case 'routeUndo':
      return s.route ? { ...s, route: s.route.length > 1 ? s.route.slice(0, -1) : null } : s;
    case 'disarm':
      return { ...s, armed: false, pending: null, route: null };
    case 'movePending':
      return s.pending ? { ...s, pending: a.p } : s;
    case 'cancelPending':
      return { ...s, pending: null, route: null };
    case 'dragStart':
      // Grabbing an item selects it (it need not have been selected first) and puts a panel away.
      return a.id
        ? { ...s, past: [...s.past, s.layer].slice(-HISTORY), selectedId: a.id, panel: null }
        : { ...s, past: [...s.past, s.layer].slice(-HISTORY) };
    case 'drag':
      // Already committed at dragStart: moving an end is ONE undo step, not one per frame.
      return {
        ...s,
        layer: replaceItem(s.layer, a.id, (it) => {
          if (it.kind === 'point' || it.kind === 'label') return { ...it, p: a.p };
          if (it.kind === 'route' || it.kind === 'plane') {
            return typeof a.part === 'number' && a.part < it.pts.length
              ? { ...it, pts: it.pts.map((q, i) => (i === a.part ? a.p : q)) }
              : it;
          }
          if (a.part === 'p' || typeof a.part === 'number') return it;
          const other = a.part === 'a' ? it.b : it.a;
          const p = it.kind === 'dim' ? snapAxis(other, a.p) : a.p;
          return { ...it, [a.part]: p };
        }),
      };
    case 'setDim': {
      const it = s.layer.items.find((i) => i.id === a.id);
      if (!it || it.kind !== 'dim') return { ...s, panel: null };
      const source = a.source ?? 'manual';
      const next = it.mm === a.mm && it.source === source ? s
        : commit(s, replaceItem(s.layer, a.id, (i) => ({ ...i, mm: a.mm, source } as MarkupItem)));
      // «Наступний»: the next dimension starts where this one ended — a wall measured piece by piece.
      return a.next
        ? { ...next, panel: null, selectedId: null, tool: 'dim', armed: true, pending: it.b }
        : { ...next, panel: null, selectedId: null };
    }
    case 'setRoute': {
      const it = s.layer.items.find((i) => i.id === a.id);
      if (!it || it.kind !== 'route') return { ...s, panel: null };
      const source = a.source ?? 'manual';
      const next = it.mm === a.mm && it.source === source ? s
        : commit(s, replaceItem(s.layer, a.id, (i) => (i.kind === 'route' ? { ...i, mm: a.mm, source } : i)));
      return { ...next, panel: null, selectedId: null };
    }
    case 'finishRoute':
      return finishRoute(s, a.id, a.p, a.tolerance);
    case 'setOpening':
      return {
        ...commit(s, replaceItem(s.layer, a.id, (i) =>
          i.kind === 'opening' ? { ...i, widthMm: a.widthMm, heightMm: a.heightMm, count: Math.max(1, Math.round(a.count)) } : i)),
        panel: null,
        selectedId: null,
      };
    case 'setPlane': {
      const it = s.layer.items.find((i) => i.id === a.id);
      if (!it || it.kind !== 'plane') return { ...s, panel: null };
      const next = it.widthMm === a.widthMm && it.heightMm === a.heightMm ? s
        : commit(s, replaceItem(s.layer, a.id, (i) => (i.kind === 'plane' ? { ...i, widthMm: a.widthMm, heightMm: a.heightMm } : i)));
      return { ...next, panel: null, selectedId: null };
    }
    case 'setLabel': {
      const text = a.text.trim();
      if (a.id) {
        const layer = text
          ? replaceItem(s.layer, a.id, (i) => (i.kind === 'label' ? { ...i, text } : i))
          : withItems(s.layer, s.layer.items.filter((i) => i.id !== a.id));
        return { ...commit(s, layer), panel: null, selectedId: null };
      }
      if (!text) return { ...s, panel: null };
      const item: MarkupItem = { id: a.newId, kind: 'label', p: a.p, text, color: s.color ?? 'black' };
      return { ...commit(s, withItems(s.layer, [...s.layer.items, item])), panel: null, armed: false };
    }
    case 'deleteSelected':
      if (!s.selectedId) return s;
      return {
        ...commit(s, withItems(s.layer, s.layer.items.filter((i) => i.id !== s.selectedId))),
        selectedId: null,
        panel: null,
      };
    case 'setColor':
      return s.selectedId
        ? { ...commit(s, replaceItem(s.layer, s.selectedId, (i) => ({ ...i, color: a.color }))), color: a.color }
        : { ...s, color: a.color };
    case 'setTool':
      // Arms the tool (one element; points / routes / labels until «Готово»).
      return { ...s, tool: a.tool, armed: true, pending: null, route: null, selectedId: null, panel: null };
    case 'setPointType':
      // A colour picked by hand stays; otherwise each type brings its own (a socket is electrics).
      return { ...s, pointType: a.pointType, tool: 'point', armed: true, pending: null, route: null };
    case 'setStraight':
      return { ...s, straight: a.straight };
    case 'setRouteType':
      if (a.id) {
        return {
          ...commit(s, replaceItem(s.layer, a.id, (i) =>
            (i.kind === 'route' ? { ...i, type: a.routeType, color: ROUTE_TYPE_COLOR[a.routeType] } : i))),
          routeType: a.routeType,
        };
      }
      // A type chosen brings its colour: «Холодна» after a hand-picked yellow is blue.
      return { ...s, routeType: a.routeType, color: null, tool: 'route', armed: true, pending: null };
    case 'setUnit':
      return a.unit === s.layer.unit ? s : commit(s, { ...s.layer, unit: a.unit });
    case 'setSize':
      return a.size === (s.layer.size ?? 'm') ? s : commit(s, { ...s.layer, size: a.size });
    case 'toggleHidden':
      return { ...s, hiddenWorks: !s.hiddenWorks };
    case 'panel':
      return { ...s, panel: a.panel };
    case 'undo': {
      // A first tap waiting for its second is undone first — it is the last thing he did.
      if (s.pending) return { ...s, pending: null };
      // A route under way loses its last corner, one at a time.
      if (s.route) return { ...s, route: s.route.length > 1 ? s.route.slice(0, -1) : null };
      // A handle touched but not moved left a step identical to now (dragStart commits before the
      // first move): skipped, or «↶» would seem to do nothing once.
      const past = trimUnchanged(s.past, s.layer);
      const prev = past.at(-1);
      if (!prev) return { ...s, past };
      return { ...s, layer: prev, past: past.slice(0, -1), selectedId: null, panel: null };
    }
  }
}

export function canUndo(s: EditorState): boolean {
  return s.pending !== null || s.route !== null || trimUnchanged(s.past, s.layer).length > 0;
}

/** The history without its trailing steps that are the very layer shown now. */
function trimUnchanged(past: MarkupLayer[], layer: MarkupLayer): MarkupLayer[] {
  let end = past.length;
  while (end > 0 && past[end - 1] === layer) end--;
  return end === past.length ? past : past.slice(0, end);
}
