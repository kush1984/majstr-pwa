import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { newUuid } from '@/lib/uuid.ts';
import { track } from '@/lib/posthog.ts';
import { cn } from '@/lib/cn.ts';
import { canUndo, type DragPart, editorReducer, initialState, type EditorState, type Tool } from './editorState.ts';
import {
  MARKUP_COLORS,
  POINT_TYPES,
  type MarkupColor,
  type MarkupLayer,
  type PointType,
  type Pt,
  type RouteType,
  MARK_SIZES,
  ROUTE_TYPES,
  ROUTE_TYPE_COLOR,
  formatMetres,
  isConvexQuad,
  itemPts,
  legMm,
  lengthDraft,
  mmPerPx,
  openingOnPlane,
  orderCorners,
  planeFrame,
  planeFrames,
  planeGrid,
  parseLength,
  pointCounts,
  routeLength,
  MARKUP_UNITS,
  type MarkupUnit,
} from './markupModel.ts';
import { COLOR_HEX, type SceneLabels, type Stamp, buildScene, canvasMeasure, drawScene, footerHeight, grabTest, nearestEnd } from './markupScene.ts';
import { MarkupKeypad } from './MarkupKeypad.tsx';
import { keepRouteType, keepStraight, startingStraight } from './routePrefs.ts';
import { aim, type Aim } from './markupAim.ts';

/**
 * The full-screen markup editor (photo-markup, step 1). One canvas, the photo and its layer drawn in
 * PHOTO pixels under a view transform. One finger: a tap places, a press on a point or a line's end
 * drags it, a swipe moves the photo, a hold places precisely with the loupe; two fingers zoom. Points,
 * routes and labels go at the CROSSHAIR: a press on it drags the crosshair (the loupe shows what is under
 * it, the photo scrolls at the edges), a press elsewhere moves the photo, «＋» places (owner, 2026-12-12).
 * With a mouse the crosshair follows the pointer and a click places.
 *
 * <p>Everything a master does mid-photo happens in a short panel at the bottom — never a dialog over
 * the picture: the keypad leaves the photo visible above it, so he types the number while looking at
 * the line it belongs to. The loupe sits in the top corner AWAY from the finger, so the point being
 * placed is never under the thumb that places it.</p>
 */

/** A finger is ~28 css px wide wherever the photo is zoomed. */
const FINGER_PX = 28;
/** The picked element's end rings, radius in css px — a thumb-sized target. */
const HANDLE_PX = 22;
const LOUPE_PX = 132;
const LOUPE_ZOOM = 2.5;
/** A press this close to the crosshair grabs it (css px) — a thumb finds it at 375 px. */
const CROSS_GRAB_PX = 30;
/** The crosshair keeps this far from the canvas's edges (css px). */
const CROSS_MARGIN_PX = 24;
/** Dragged within this of an edge, the photo scrolls under the crosshair (css px). */
const EDGE_SCROLL_PX = 44;
/** A finger that moved less than this is still a tap (css px). */
const SLOP_PX = 8;

type View = { scale: number; tx: number; ty: number };
type Gesture =
  | null
  // Down, not yet decided: a tap (place / select), a drag of `grab`, a swipe (pan) or a hold (place).
  | { kind: 'press'; pointerId: number; start: Pt; grab: { id: string; part: DragPart } | null; onPending: boolean }
  | { kind: 'draw'; pointerId: number }
  | { kind: 'place'; pointerId: number }
  | { kind: 'pan'; pointerId: number; start: Pt; view0: View }
  | { kind: 'drag'; pointerId: number; id: string; part: DragPart }
  | { kind: 'dragPending'; pointerId: number }
  /** The crosshair itself, dragged; `offset` = where the finger took it. */
  | { kind: 'cross'; pointerId: number; start: Pt; offset: Pt; moved: boolean }
  | { kind: 'pinch'; d0: number; mid0: Pt; view0: View };

export type MarkupEditorResult = { layer: MarkupLayer; hiddenWorks: boolean };

export function PhotoMarkupEditor({
  image,
  initialLayer,
  initialHidden,
  initialDraft = null,
  onChange,
  stamp,
  shared,
  readOnly = false,
  saving = false,
  onSave,
  onClose,
  onToggleShare,
  onRemoveAll,
  onFeedback,
  onToEstimate,
  onToMeasurements,
  initialRouteType,
}: {
  image: CanvasImageSource;
  initialLayer: MarkupLayer;
  initialHidden: boolean;
  /** Unsaved work kept on the phone (the app was closed mid-drawing): the editor opens ON it, and it
   *  counts as a change against `initialLayer` until saved or thrown away. */
  initialDraft?: { layer: MarkupLayer; hidden: boolean } | null;
  /** Every change, for the page's leave guard and its draft. */
  onChange?: (s: { layer: MarkupLayer; hiddenWorks: boolean; dirty: boolean }) => void;
  /** The «Приховані роботи» stamp's words — date, object, master. */
  stamp: Stamp;
  shared: boolean;
  readOnly?: boolean;
  saving?: boolean;
  onSave: (r: MarkupEditorResult) => void;
  onClose: (dirty: boolean) => void;
  onToggleShare: () => void;
  onRemoveAll: (() => void) | null;
  onFeedback: (text: string) => Promise<void>;
  /** «В кошторис з фото» with the layer as it is on screen; absent = not offered. */
  onToEstimate?: (layer: MarkupLayer) => void;
  /** «В обміри» with the layer as it is on screen; absent = not offered. */
  onToMeasurements?: (layer: MarkupLayer) => void;
  /** The kind «Траса» starts on — his last one, or by his trades (`routePrefs`). */
  initialRouteType?: RouteType;
}) {
  const { t } = useTranslation();
  const [state, dispatch] = useReducer(editorReducer, undefined,
    () => initialState(initialDraft?.layer ?? initialLayer, initialDraft?.hidden ?? initialHidden, initialRouteType,
      startingStraight()));
  // The kind he draws in, and «Рівно», are kept for the next photo.
  useEffect(() => { keepRouteType(state.routeType); }, [state.routeType]);
  useEffect(() => { keepStraight(state.straight); }, [state.straight]);
  const stateRef = useRef<EditorState>(state);
  stateRef.current = state;

  const labels: SceneLabels = useMemo(() => ({
    colors: Object.fromEntries(MARKUP_COLORS.map((c) => [c, t(`markup.colors.${c}`)])) as Record<MarkupColor, string>,
    pointCount: (type, n) => t(`markup.pointCount.${type}`, { n }),
    routeType: (type) => t(`markup.routeTypes.${type}`),
    missing: '?',
  }), [t]);

  const dirty = state.layer !== initialLayer || state.hiddenWorks !== initialHidden;
  useEffect(() => {
    onChange?.({ layer: state.layer, hiddenWorks: state.hiddenWorks, dirty });
  }, [state.layer, state.hiddenWorks, dirty, onChange]);

  // ---- view ---------------------------------------------------------------
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loupeRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<View>({ scale: 1, tx: 0, ty: 0 });
  const fitRef = useRef(1);
  const zoomedRef = useRef(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<{ photo: Pt; screen: Pt } | null>(null);
  const [frame, setFrame] = useState(0); // bumps a redraw when only the view moved
  /**
   * The mouse left the photo — for the buttons under it. The crosshair and the route's dashed leg hide
   * then, instead of hanging at the photo's edge and pointing at the buttons (owner, 2026-12-17: «тягне
   * пряму вниз до моїх кнопок»). The way drawing apps do it: the rubber band lives only over the canvas.
   */
  const [mouseAway, setMouseAway] = useState(false);
  /** A mouse is the main pointer: a click places a corner, so «＋» gives way to the keys hint. */
  const [finePointer] = useState(() =>
    typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  const overlayRef = useRef<HTMLDivElement>(null);
  const [overlayH, setOverlayH] = useState(0);

  // The photo AND the band under it (legend, stamp) fit the screen — the band is part of the picture.
  const bandRef = useRef(0);
  const fit = useCallback((w: number, h: number) => {
    const { layer } = stateRef.current;
    const total = layer.h + bandRef.current;
    const scale = Math.min(w / layer.w, h / total);
    fitRef.current = scale;
    viewRef.current = { scale, tx: (w - layer.w * scale) / 2, ty: (h - total * scale) / 2 };
  }, []);
  // Measured in the font it is drawn in, or a wrapped stamp line would make the band taller than fitted.
  const bandMeasure = useMemo(() => {
    const ctx = document.createElement('canvas').getContext('2d');
    return ctx ? canvasMeasure(ctx) : undefined;
  }, []);
  const band = footerHeight(state.layer, { labels, stamp: state.hiddenWorks ? stamp : null }, bandMeasure);
  useEffect(() => {
    bandRef.current = band;
    const el = wrapRef.current;
    if (!el || zoomedRef.current) return;
    const r = el.getBoundingClientRect();
    fit(r.width, r.height);
    setFrame((f) => f + 1);
  }, [band, fit]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize({ w: r.width, h: r.height });
      if (!zoomedRef.current) fit(r.width, r.height);
      setFrame((f) => f + 1);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  // ---- drawing ------------------------------------------------------------
  const paint = useCallback((ctx: CanvasRenderingContext2D, dpr: number, v: View, w: number, h: number, s: EditorState,
    cursor: Pt | null, aimed: Aim | null = null) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0f14';
    ctx.fillRect(0, 0, w * dpr, h * dpr);
    ctx.setTransform(dpr * v.scale, 0, 0, dpr * v.scale, dpr * v.tx, dpr * v.ty);
    ctx.drawImage(image, 0, 0, s.layer.w, s.layer.h);
    drawScene(ctx, buildScene(s.layer, {
      labels,
      stamp: s.hiddenWorks ? stamp : null,
      selectedId: s.selectedId,
      measure: canvasMeasure(ctx),
    }));
    // The picked element's ends: big rings a thumb finds (≥ 44 css px, Procore / ImageMeter), drawn in
    // SCREEN size whatever the zoom — the scene's own handles scale with the photo and get tiny.
    const sel = s.selectedId ? s.layer.items.find((i) => i.id === s.selectedId) : undefined;
    if (sel) {
      const ends = itemPts(sel);
      for (const q of ends) {
        ctx.fillStyle = 'rgba(249,115,22,0.25)';
        ctx.beginPath();
        ctx.arc(q.x, q.y, HANDLE_PX / v.scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 3 / v.scale;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(q.x, q.y, 4 / v.scale, 0, Math.PI * 2);
        ctx.fillStyle = '#f97316';
        ctx.fill();
      }
    }
    // A wall reference picked — or «Рівно» laying a route on one: its grid, so «рівно» is seen to follow
    // the wall, not the screen. Editor only; never in the picture the client gets.
    const gridOf = (() => {
      const sel = s.selectedId ? s.layer.items.find((i) => i.id === s.selectedId) : undefined;
      if (sel?.kind === 'plane') return planeFrame(sel);
      if (s.armed && s.tool === 'route' && s.straight && cursor) return planeFrames(s.layer).find((f) => f.contains(cursor)) ?? null;
      return null;
    })();
    if (gridOf) {
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1 / v.scale;
      ctx.beginPath();
      for (const g of planeGrid(gridOf)) { ctx.moveTo(g.a.x, g.a.y); ctx.lineTo(g.b.x, g.b.y); }
      ctx.stroke();
    }
    // A wall reference being placed: its corners so far, closing back to the first.
    if (s.route && s.tool === 'plane') {
      ctx.strokeStyle = COLOR_HEX.green;
      ctx.lineWidth = 3 / v.scale;
      ctx.setLineDash([8 / v.scale, 6 / v.scale]);
      ctx.beginPath();
      // Drawn in the order the reference will have (round from the top-left), not the order tapped —
      // corners tapped across would otherwise show as a cross.
      const taken = cursor ? [...s.route, cursor] : s.route;
      const path = taken.length >= 3 ? orderCorners(taken) : taken;
      path.forEach((q, i) => (i === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
      if (path.length === 4) ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#f97316';
      for (const q of s.route) {
        ctx.beginPath();
        ctx.arc(q.x, q.y, 9 / v.scale, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // A route under way: its corners so far, and a guide to where the next one will land.
    if (s.route && s.tool !== 'plane') {
      const color = COLOR_HEX[s.color ?? ROUTE_TYPE_COLOR[s.routeType]];
      ctx.strokeStyle = color;
      ctx.lineWidth = 4 / v.scale;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      s.route.forEach((q, i) => (i === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
      ctx.stroke();
      if (cursor) {
        const last = s.route[s.route.length - 1];
        ctx.setLineDash([8 / v.scale, 6 / v.scale]);
        ctx.beginPath();
        ctx.moveTo(last.x, last.y);
        ctx.lineTo(cursor.x, cursor.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 3 / v.scale;
      for (const q of s.route) {
        ctx.beginPath();
        ctx.arc(q.x, q.y, 9 / v.scale, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // What the crosshair lines up with: a dashed guide from that element to the spot.
    if (aimed && (aimed.guideX || aimed.guideY)) {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.5 / v.scale;
      ctx.setLineDash([6 / v.scale, 5 / v.scale]);
      ctx.beginPath();
      if (aimed.guideX) { ctx.moveTo(aimed.guideX.x, aimed.guideX.y); ctx.lineTo(aimed.p.x, aimed.p.y); }
      if (aimed.guideY) { ctx.moveTo(aimed.guideY.x, aimed.guideY.y); ctx.lineTo(aimed.p.x, aimed.p.y); }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Where «＋» will actually land — with «Рівно» or a guide it is not always under the crosshair.
    if (aimed) {
      ctx.fillStyle = '#f97316';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 / v.scale;
      ctx.beginPath();
      ctx.arc(aimed.p.x, aimed.p.y, 6 / v.scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // The leg being laid, in metres while it is laid — on a wall reference holding it, else by the photo's
    // scale (a typed size); nothing when neither is there.
    const leg = s.route && s.tool === 'route' && cursor
      ? legMm(s.route[s.route.length - 1], cursor, mmPerPx(s.layer), planeFrames(s.layer)) : null;
    if (cursor && leg !== null) {
      const text = `≈ ${formatMetres(leg)}`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = '700 14px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      const tw = ctx.measureText(text).width;
      const sx = cursor.x * v.scale + v.tx + 18;
      const sy = cursor.y * v.scale + v.ty - 30;
      const bx = Math.max(4, Math.min(w - tw - 16, sx));
      const by = Math.max(4, sy);
      ctx.fillStyle = 'rgba(11,15,20,0.85)';
      ctx.beginPath();
      ctx.roundRect?.(bx, by, tw + 12, 24, 8);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + 6, by + 12);
      ctx.setTransform(dpr * v.scale, 0, 0, dpr * v.scale, dpr * v.tx, dpr * v.ty);
    }
    // The first tap of a two-tap tool, and a guide to where the second will land.
    if (s.pending) {
      const r = 10 / v.scale;
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 3 / v.scale;
      ctx.beginPath();
      ctx.arc(s.pending.x, s.pending.y, r, 0, Math.PI * 2);
      ctx.stroke();
      if (cursor) {
        ctx.setLineDash([8 / v.scale, 6 / v.scale]);
        ctx.beginPath();
        if (s.tool === 'opening') {
          ctx.rect(Math.min(s.pending.x, cursor.x), Math.min(s.pending.y, cursor.y),
            Math.abs(cursor.x - s.pending.x), Math.abs(cursor.y - s.pending.y));
        } else {
          ctx.moveTo(s.pending.x, s.pending.y);
          ctx.lineTo(cursor.x, cursor.y);
        }
        ctx.stroke();
      }
    }
  }, [image, labels, stamp]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.w === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (canvas.width !== Math.round(size.w * dpr)) canvas.width = Math.round(size.w * dpr);
    if (canvas.height !== Math.round(size.h * dpr)) canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const id = requestAnimationFrame(() => {
      const aimed = crossAim(state);
      paint(ctx, dpr, viewRef.current, size.w, size.h, state, hover?.photo ?? (state.route ? aimed?.p ?? null : null), aimed);
    });
    return () => cancelAnimationFrame(id);
    // crossAim reads refs and the size/overlay this effect already follows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, size, frame, hover, paint, overlayH, mouseAway]);

  // The loupe: the spot under the finger, magnified, ABOVE the finger (Shift, CHI 2007 — ~22 mm over the
  // touch); near the top edge it moves to the side away from the finger. The finger never covers the point.
  const loupeAt = (f: Pt): { left: number; top: number } => {
    const above = f.y - LOUPE_PX - 64;
    if (above >= 4) return { left: Math.max(4, Math.min(size.w - LOUPE_PX - 4, f.x - LOUPE_PX / 2)), top: above };
    const left = f.x > size.w / 2 ? f.x - LOUPE_PX - 56 : f.x + 56;
    return { left: Math.max(4, Math.min(size.w - LOUPE_PX - 4, left)), top: Math.max(4, f.y - LOUPE_PX / 2) };
  };
  useEffect(() => {
    const canvas = loupeRef.current;
    if (!canvas || !hover) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = LOUPE_PX * dpr;
    canvas.height = LOUPE_PX * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const scale = viewRef.current.scale * LOUPE_ZOOM;
    const v: View = { scale, tx: LOUPE_PX / 2 - hover.photo.x * scale, ty: LOUPE_PX / 2 - hover.photo.y * scale };
    paint(ctx, dpr, v, LOUPE_PX, LOUPE_PX, stateRef.current, null);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(LOUPE_PX / 2 - 14, LOUPE_PX / 2);
    ctx.lineTo(LOUPE_PX / 2 + 14, LOUPE_PX / 2);
    ctx.moveTo(LOUPE_PX / 2, LOUPE_PX / 2 - 14);
    ctx.lineTo(LOUPE_PX / 2, LOUPE_PX / 2 + 14);
    ctx.stroke();
  }, [hover, paint]);

  // ---- touch --------------------------------------------------------------
  const pointers = useRef(new Map<number, Pt>());
  const gesture = useRef<Gesture>(null);

  // How much of the canvas the bottom overlay covers right now.
  useEffect(() => {
    const el = overlayRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setOverlayH(el.getBoundingClientRect().height));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /**
   * The item a panel is open for stays in sight above that panel — the number is typed while looking
   * at its line (the ImageMeter way). Moved only when it is hidden, and put back when the panel closes
   * if the master has not moved the photo since.
   */
  const shiftedRef = useRef<{ before: View; after: View } | null>(null);
  const panelItemId = state.panel && 'id' in state.panel ? state.panel.id : null;
  useEffect(() => {
    const v = viewRef.current;
    if (!panelItemId) {
      const sh = shiftedRef.current;
      shiftedRef.current = null;
      if (sh && v.tx === sh.after.tx && v.ty === sh.after.ty && v.scale === sh.after.scale) {
        viewRef.current = sh.before;
        setFrame((f) => f + 1);
      }
      return;
    }
    const it = stateRef.current.layer.items.find((i) => i.id === panelItemId);
    if (!it || size.h === 0) return;
    const ys = itemPts(it).map((q) => q.y);
    const bottom = Math.max(...ys) * v.scale + v.ty;
    const top = Math.min(...ys) * v.scale + v.ty;
    const limit = size.h - overlayH - 24;
    if (bottom <= limit) return;
    // Up by what is hidden, never so far that its top leaves the screen.
    const dy = Math.max(limit - bottom, 24 - top);
    if (dy >= 0) return;
    const before = shiftedRef.current?.before ?? { ...v };
    viewRef.current = { ...v, ty: v.ty + dy };
    shiftedRef.current = { before, after: viewRef.current };
    setFrame((f) => f + 1);
  }, [panelItemId, overlayH, size.h]);

  const local = (e: { clientX: number; clientY: number }): Pt => {
    const r = canvasRef.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  };
  const toPhoto = (p: Pt): Pt => {
    const v = viewRef.current;
    const { layer } = stateRef.current;
    return {
      x: Math.max(0, Math.min(layer.w, (p.x - v.tx) / v.scale)),
      y: Math.max(0, Math.min(layer.h, (p.y - v.ty) / v.scale)),
    };
  };
  const tolerance = () => FINGER_PX / viewRef.current.scale;

  /** The tool draws by finger (dimension, opening); the others place at the crosshair by a button. */
  const drawsByFinger = (s: EditorState) => s.armed && (s.tool === 'dim' || s.tool === 'opening');
  /** Points, routes and labels are placed at the screen's crosshair, never by a tap (redesign 2026-12-09). */
  const usesCrosshair = (s: EditorState) => s.armed && !drawsByFinger(s);

  /**
   * Where a moved end lands: on the nearest end of ANOTHER element within a finger (a chain of sizes, a
   * cable to a socket), with a short buzz when it catches — the iOS ruler's feedback. Weak on purpose: a
   * finger's width, never more (ImageMeter warns a strong snap jumps to the wrong place).
   */
  const snapped = useRef<string | null>(null);
  const snapPoint = (p: Pt, excludeId: string | null): Pt => {
    const hit = nearestEnd(stateRef.current.layer, p, tolerance(), excludeId);
    const key = hit ? `${hit.x}:${hit.y}` : null;
    if (key && key !== snapped.current) navigator.vibrate?.(12);
    snapped.current = key;
    return hit ?? p;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (readOnly) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, local(e));
    if (stateRef.current.panel) {
      // A tap on the photo puts a half-open panel away rather than drawing under it.
      dispatch({ type: 'panel', panel: null });
      gesture.current = null;
      return;
    }
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view0: { ...viewRef.current } };
      setHover(null);
      return;
    }
    if (pointers.current.size > 2) return;
    const screen = local(e);
    const photo = toPhoto(screen);
    const s = stateRef.current;
    snapped.current = null;
    if (usesCrosshair(s)) {
      const c = crosshairScreen();
      if (Math.hypot(screen.x - c.x, screen.y - c.y) <= CROSS_GRAB_PX) {
        gesture.current = { kind: 'cross', pointerId: e.pointerId, start: screen, offset: { x: c.x - screen.x, y: c.y - screen.y }, moved: false };
        return;
      }
    }
    // Only the SELECTED element's ends move (Procore, ImageMeter): a press on anything else never shifts
    // it by accident. The half-drawn first end of a size moves too.
    const onPending = Boolean(s.pending) && Math.hypot(photo.x - s.pending!.x, photo.y - s.pending!.y) <= tolerance();
    const grab = !onPending && s.selectedId ? grabTest(s.layer, photo, (HANDLE_PX + 8) / viewRef.current.scale, s.selectedId) : null;
    gesture.current = {
      kind: 'press', pointerId: e.pointerId, start: screen,
      grab: grab && grab.id === s.selectedId && grab.part !== 'body' ? { id: grab.id, part: grab.part } : null, onPending,
    };
    // The loupe only where the finger is about to place or move a point — never on a pan.
    if (onPending || gesture.current.grab || (drawsByFinger(s) && !s.pending)) setHover({ photo, screen });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointers.current.has(e.pointerId)) {
      // A mouse with no button down: the crosshair follows it, so the route's leg follows the mouse.
      if (e.pointerType === 'mouse' && usesCrosshair(stateRef.current) && !stateRef.current.panel) {
        crossRef.current = clampCross(local(e));
        if (mouseAway) setMouseAway(false);
        setFrame((f) => f + 1);
      }
      return;
    }
    pointers.current.set(e.pointerId, local(e));
    const g = gesture.current;
    if (!g) return;
    if (g.kind === 'pinch') {
      const pts = [...pointers.current.values()];
      if (pts.length < 2) return;
      const [a, b] = pts;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const scale = Math.max(fitRef.current * 0.8, Math.min(fitRef.current * 10, g.view0.scale * (d / Math.max(1, g.d0))));
      // The photo point that was under the fingers stays under them.
      const px = (g.mid0.x - g.view0.tx) / g.view0.scale;
      const py = (g.mid0.y - g.view0.ty) / g.view0.scale;
      viewRef.current = { scale, tx: mid.x - px * scale, ty: mid.y - py * scale };
      zoomedRef.current = true;
      setFrame((f) => f + 1);
      return;
    }
    if (e.pointerId !== g.pointerId) return;
    const screen = local(e);
    const s = stateRef.current;
    if (g.kind === 'cross') {
      if (!g.moved && Math.hypot(screen.x - g.start.x, screen.y - g.start.y) <= SLOP_PX) return;
      if (!g.moved) {
        gesture.current = { ...g, moved: true };
        startEdgeScroll();
      }
      moveCross({ x: screen.x + g.offset.x, y: screen.y + g.offset.y });
      return;
    }
    if (g.kind === 'press') {
      const moved = Math.hypot(screen.x - g.start.x, screen.y - g.start.y) > SLOP_PX;
      if (!moved) return;
      if (g.onPending) {
        gesture.current = { kind: 'dragPending', pointerId: g.pointerId };
      } else if (g.grab) {
        // The selected element's end follows the finger. One undo step.
        dispatch({ type: 'dragStart', id: g.grab.id });
        gesture.current = { kind: 'drag', pointerId: g.pointerId, id: g.grab.id, part: g.grab.part };
      } else if (drawsByFinger(s) && !s.pending) {
        // A size / an opening is drawn in one stroke: the press was its start, the release is its end.
        dispatch({ type: 'tap', p: snapPoint(toPhoto(g.start), null), tolerance: tolerance(), id: newUuid() });
        gesture.current = { kind: 'draw', pointerId: g.pointerId };
      } else {
        // Everywhere else one finger moves the photo — it never draws.
        gesture.current = { kind: 'pan', pointerId: g.pointerId, start: g.start, view0: { ...viewRef.current } };
        setHover(null);
        return;
      }
    }
    const cur = gesture.current;
    if (!cur) return;
    if (cur.kind === 'pan') {
      const v0 = cur.view0;
      viewRef.current = { scale: v0.scale, tx: v0.tx + screen.x - cur.start.x, ty: v0.ty + screen.y - cur.start.y };
      zoomedRef.current = true;
      setFrame((f) => f + 1);
      return;
    }
    const photo = snapPoint(toPhoto(screen), cur.kind === 'drag' ? cur.id : null);
    if (cur.kind === 'drag') dispatch({ type: 'drag', id: cur.id, part: cur.part, p: photo });
    if (cur.kind === 'dragPending') dispatch({ type: 'movePending', p: photo });
    setHover({ photo, screen });
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = gesture.current;
    const had = pointers.current.size;
    pointers.current.delete(e.pointerId);
    if (g?.kind === 'pinch') {
      if (pointers.current.size === 0) gesture.current = null;
      return;
    }
    if (g?.kind === 'cross') {
      stopEdgeScroll();
      // A click ON the crosshair with a mouse places there, as a click anywhere does.
      if (!g.moved && e.pointerType === 'mouse' && e.type === 'pointerup') placeAtCrosshair();
      gesture.current = null;
      setHover(null);
      return;
    }
    if (g && e.pointerId === g.pointerId && had === 1 && e.type === 'pointerup') {
      const s = stateRef.current;
      if (g.kind === 'press' && !g.onPending && !g.grab && e.pointerType === 'mouse' && usesCrosshair(s) && !s.panel) {
        // A mouse hides nothing it points at: a click is the place (the crosshair is already there).
        crossRef.current = clampCross(local(e));
        placeAtCrosshair();
        gesture.current = null;
        setHover(null);
        return;
      }
      if (g.kind === 'draw') {
        // The release is the second end of the stroke.
        const before = s;
        dispatch({ type: 'tap', p: snapPoint(toPhoto(local(e)), null), tolerance: tolerance(), id: newUuid() });
        countAdded(before);
      } else if (g.kind === 'press' && !g.onPending) {
        // A tap (the finger never left its spot): with a size tool armed it is an end (tap → tap still
        // works); otherwise it picks an element or lets the pick go — it never places a point.
        const before = s;
        dispatch({ type: 'tap', p: toPhoto(local(e)), tolerance: tolerance(), id: newUuid() });
        countAdded(before);
      }
    }
    gesture.current = null;
    snapped.current = null;
    setHover(null);
  };

  /**
   * The crosshair, on the screen: where he dragged it (it stays there, it does not jump back), else the
   * middle of what the canvas shows above the bottom bars. Always kept inside that area.
   */
  const crossRef = useRef<Pt | null>(null);
  const clampCross = (p: Pt): Pt => ({
    x: Math.max(CROSS_MARGIN_PX, Math.min(size.w - CROSS_MARGIN_PX, p.x)),
    y: Math.max(CROSS_MARGIN_PX, Math.min(Math.max(CROSS_MARGIN_PX, size.h - overlayH - CROSS_MARGIN_PX), p.y)),
  });
  const crosshairScreen = (): Pt => clampCross(crossRef.current ?? { x: size.w / 2, y: Math.max(40, (size.h - overlayH) / 2) });
  /** Where «＋» would land now — the same `aim` the reducer applies, for the preview and the guides. */
  const crossAim = (s: EditorState): Aim | null => {
    if (!usesCrosshair(s) || s.panel || readOnly || size.w === 0 || mouseAway) return null;
    return aim(s.layer, s.tool === 'route' || s.tool === 'plane' ? s.route : null, toPhoto(crosshairScreen()), tolerance(),
      { straight: s.straight, corner: s.tool === 'route' });
  };
  const showCrossLoupe = () => {
    const a = crossAim(stateRef.current);
    if (a) setHover({ photo: a.p, screen: crosshairScreen() });
  };
  /**
   * Dragged near an edge, the photo scrolls under the crosshair — or a long route could not be laid
   * without letting go. Faster the nearer the edge; stops where the photo ends.
   */
  const edgeRef = useRef<Pt | null>(null);
  const edgeFrame = useRef<number | null>(null);
  const moveCross = (wanted: Pt) => {
    crossRef.current = clampCross(wanted);
    edgeRef.current = wanted;
    showCrossLoupe();
  };
  const stopEdgeScroll = () => {
    if (edgeFrame.current !== null) cancelAnimationFrame(edgeFrame.current);
    edgeFrame.current = null;
    edgeRef.current = null;
  };
  const startEdgeScroll = () => {
    const step = () => {
      const want = edgeRef.current;
      if (want) {
        const bottom = Math.max(CROSS_MARGIN_PX, size.h - overlayH - CROSS_MARGIN_PX);
        const push = (v: number, lo: number, hi: number) =>
          v < lo + EDGE_SCROLL_PX ? -(lo + EDGE_SCROLL_PX - v) : v > hi - EDGE_SCROLL_PX ? v - (hi - EDGE_SCROLL_PX) : 0;
        const speed = (d: number) => Math.sign(d) * Math.min(14, Math.abs(d) * 0.25);
        let dx = speed(push(want.x, CROSS_MARGIN_PX, size.w - CROSS_MARGIN_PX));
        let dy = speed(push(want.y, CROSS_MARGIN_PX, bottom));
        // Not past the photo's own edge.
        const under = toPhoto(crosshairScreen());
        const { layer } = stateRef.current;
        if ((dx < 0 && under.x <= 0) || (dx > 0 && under.x >= layer.w)) dx = 0;
        if ((dy < 0 && under.y <= 0) || (dy > 0 && under.y >= layer.h)) dy = 0;
        if (dx || dy) {
          const v = viewRef.current;
          viewRef.current = { ...v, tx: v.tx - dx, ty: v.ty - dy };
          zoomedRef.current = true;
          showCrossLoupe();
          setFrame((f) => f + 1);
        }
      }
      edgeFrame.current = requestAnimationFrame(step);
    };
    stopEdgeScroll();
    edgeFrame.current = requestAnimationFrame(step);
  };
  useEffect(() => () => {
    if (edgeFrame.current !== null) cancelAnimationFrame(edgeFrame.current);
  }, []);
  const placeAtCrosshair = () => {
    const before = stateRef.current;
    const p = toPhoto(crosshairScreen());
    if (before.tool === 'route') dispatch({ type: 'routeAdd', p, tolerance: tolerance() });
    else if (before.tool === 'plane') {
      dispatch({ type: 'routeAdd', p, tolerance: tolerance(), id: newUuid() });
      countAdded(before);
    } else {
      dispatch({ type: 'placeAt', p, tolerance: tolerance(), id: newUuid() });
      countAdded(before);
    }
  };

  /** «✓ Завершити»: the route ends at the crosshair (when it is on the photo), else on its last corner. */
  const finishRoute = () => {
    dispatch(mouseAway
      ? { type: 'finishRoute', id: newUuid() }
      : { type: 'finishRoute', id: newUuid(), p: toPhoto(crosshairScreen()), tolerance: tolerance() });
  };
  /** A double click ends a route on its last corner — the click before it already placed that corner. */
  const onDoubleClick = () => {
    const s = stateRef.current;
    if (s.armed && s.tool === 'route' && s.route && !s.panel && !readOnly) dispatch({ type: 'finishRoute', id: newUuid() });
  };
  // Keys while a route is drawn, as in drawing apps: Enter ends it, Esc / Backspace take the last corner back.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = stateRef.current;
      if (!s.armed || s.tool !== 'route' || !s.route || s.panel || readOnly) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        dispatch({ type: 'finishRoute', id: newUuid() });
      } else if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        dispatch({ type: 'routeUndo' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [readOnly]);

  // What a tap just added, for the funnel — read off the reducer's NEXT state on the following render.
  const added = useRef<EditorState | null>(null);
  const countAdded = (before: EditorState) => { added.current = before; };
  useEffect(() => {
    const before = added.current;
    if (!before) return;
    added.current = null;
    const fresh = state.layer.items.filter((i) => !before.layer.items.some((b) => b.id === i.id));
    for (const it of fresh) track('markup_element_added', { kind: it.kind });
  }, [state]);

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const p = local(e);
    const v = viewRef.current;
    const scale = Math.max(fitRef.current * 0.8, Math.min(fitRef.current * 10, v.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    const px = (p.x - v.tx) / v.scale;
    const py = (p.y - v.ty) / v.scale;
    viewRef.current = { scale, tx: p.x - px * scale, ty: p.y - py * scale };
    zoomedRef.current = true;
    setFrame((f) => f + 1);
  };

  // ---- the hint line -------------------------------------------------------
  const selected = state.selectedId ? state.layer.items.find((i) => i.id === state.selectedId) ?? null : null;
  const hint = readOnly ? t('markup.newer')
    : !state.armed ? t(selected ? 'markup.hint.selected' : 'markup.hint.view')
    : state.tool === 'point' ? t('markup.hint.crossPoint')
    : state.tool === 'route' ? t(finePointer ? 'markup.route.mouseKeys' : 'markup.hint.crossRoute')
    : state.tool === 'label' ? t('markup.hint.crossLabel')
    : state.tool === 'plane' ? t('markup.hint.crossPlane', { n: (state.route?.length ?? 0) + 1 })
    : state.tool === 'dim' ? t(state.pending ? 'markup.hint.dimEnd' : 'markup.hint.dimStart')
      : state.tool === 'opening' ? t(state.pending ? 'markup.hint.openingEnd' : 'markup.hint.openingStart')
        : state.tool === 'point' ? t('markup.hint.point')
          : state.tool === 'route' ? t(!state.route ? 'markup.hint.routeStart' : state.route.length < 2 ? 'markup.hint.routeNext' : 'markup.hint.routeMore')
            : t('markup.hint.label');

  const counts = pointCounts(state.layer.items);

  const toolButton = (tool: Tool | 'more', icon: string, label: string) => {
    const active = tool === 'more' ? state.panel?.kind === 'more' : state.armed && state.tool === tool && state.panel?.kind !== 'more';
    return (
      <button
        key={tool}
        type="button"
        disabled={readOnly}
        aria-pressed={active}
        onClick={() => {
          if (tool === 'more') dispatch({ type: 'panel', panel: state.panel?.kind === 'more' ? null : { kind: 'more' } });
          else if (active) dispatch({ type: 'disarm' });
          else dispatch({ type: 'setTool', tool });
        }}
        className={cn(
          'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[13px] font-semibold',
          'phone-land:min-h-0 phone-land:w-full',
          active ? 'bg-brand text-white' : 'text-white/90',
          readOnly && 'opacity-40',
        )}
      >
        <span className="text-xl leading-none" aria-hidden>{icon}</span>
        {label}
      </button>
    );
  };

  return (
    <div className="ph-mask fixed inset-0 z-50 flex flex-col bg-[#0b0f14] text-white phone-land:flex-row">
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Top bar: close, what this is, undo, done — always in reach. */}
        <div className="flex items-center gap-2 px-2 pb-1 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <button type="button" onClick={() => onClose(dirty)} aria-label={t('markup.close')}
            className="flex h-12 w-12 items-center justify-center rounded-xl text-2xl text-white/90">✕</button>
          <span className="hidden text-base font-bold min-[400px]:inline">{t('markup.title')}</span>
          <span className="hidden rounded-full border border-white/30 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white/70 min-[400px]:inline">
            {t('markup.beta')}
          </span>
          <span className="flex-1" />
          <button type="button" disabled={!canUndo(state) || readOnly} onClick={() => dispatch({ type: 'undo' })}
            aria-label={t('markup.undo')}
            className="flex h-12 min-w-12 items-center justify-center gap-1 rounded-xl px-3 text-base font-semibold text-white/90 disabled:opacity-35">
            <span aria-hidden className="text-xl">↶</span>
            <span>{t('markup.undo')}</span>
          </button>
          <button type="button" disabled={saving || readOnly} onClick={() => onSave({ layer: state.layer, hiddenWorks: state.hiddenWorks })}
            className="h-12 rounded-xl bg-brand px-4 text-base font-bold text-white disabled:opacity-60">
            {saving ? t('markup.saving') : t('markup.done')}
          </button>
        </div>
        <div className="flex min-h-8 items-center gap-2 px-4 pb-1">
          <p className="min-w-0 flex-1 text-[13px] text-white/70" aria-live="polite">{hint}</p>
          {/* A first end placed by mistake is the commonest stray dot: one tap takes it away. */}
          {(state.pending || state.route) && !readOnly && (
            <button type="button" onClick={() => dispatch({ type: 'cancelPending' })}
              className="flex-shrink-0 rounded-full bg-white/10 px-3 py-1 text-[13px] font-semibold text-white">
              ✕ {t('markup.cancelStart')}
            </button>
          )}
        </div>

        <div ref={wrapRef} className="relative min-h-0 flex-1 overflow-hidden">
          <canvas
            ref={canvasRef}
            data-testid="markup-canvas"
            className="absolute inset-0 h-full w-full touch-none select-none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={(e) => { if (e.pointerType === 'mouse' && !pointers.current.size) setMouseAway(true); }}
            onDoubleClick={onDoubleClick}
            onWheel={onWheel}
          />
          {hover && (
            <canvas
              ref={loupeRef}
              aria-hidden
              className="pointer-events-none absolute z-20 rounded-full border-2 border-white shadow-lg"
              style={{ width: LOUPE_PX, height: LOUPE_PX, ...loupeAt(hover.screen) }}
            />
          )}
          {/* Points, routes and labels go where the crosshair is — the finger moves the photo under it and
              the button places, so a stray tap can never leave a dot (Google Maps measure, magicplan). */}
          {usesCrosshair(state) && !state.panel && !readOnly && !mouseAway && (
            <div aria-hidden className="pointer-events-none absolute z-10"
              style={{ left: crosshairScreen().x - 22, top: crosshairScreen().y - 22, width: 44, height: 44 }}>
              {/* The ring says «grab me»: a press inside it drags the crosshair, outside it the photo. */}
              <span className="absolute -inset-2 rounded-full border-2 border-white/40" />
              <span className="absolute left-1/2 top-0 h-full w-[2px] -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.6)]" />
              <span className="absolute left-0 top-1/2 h-[2px] w-full -translate-y-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.6)]" />
              <span className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#f97316]" />
            </div>
          )}
          {state.hiddenWorks && (
            <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-black/70 px-3 py-1 text-xs font-semibold">
              🔒 {t('markup.hiddenBadge')}
            </span>
          )}
          {/* Everything that opens at the bottom lies OVER the photo instead of shrinking it (owner,
              2026-12-09: the photo jumped when an item was picked, because the canvas got shorter and
              re-fitted). An item being edited is moved into sight above it (keepVisible). */}
          <div ref={overlayRef} className="absolute inset-x-0 bottom-0 z-10">
          {/* A picked element with no panel of its own (a point): say so, and offer delete / let go —
              the next tap elsewhere would otherwise draw, not deselect. */}
          {selected && !state.panel && !readOnly && (
            <div className="flex items-center gap-2 bg-[#0b0f14]/90 px-2 py-2">
              <span className="min-w-0 flex-1 truncate text-[13px] text-white/80">{t('markup.selectedHint')}</span>
              <button type="button" onClick={() => dispatch({ type: 'deleteSelected' })}
                className="flex h-11 items-center gap-1 rounded-xl bg-white/10 px-3 text-sm font-semibold text-[#fca5a5]">
                🗑 {t('markup.deleteThis')}
              </button>
              <button type="button" onClick={() => dispatch({ type: 'disarm' })}
                className="h-11 rounded-xl bg-white/10 px-3 text-sm font-semibold text-white">
                {t('markup.deselect')}
              </button>
            </div>
          )}
          {/* The point tool's type row: the chosen type sticks; the count is live. */}
          {state.armed && state.tool === 'point' && !state.panel && !readOnly && (
            <div className="flex gap-2 bg-[#0b0f14]/90 px-2 pt-2">
              <button type="button" onClick={placeAtCrosshair}
                className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-brand text-base font-bold text-white">
                ＋ {t('markup.cross.placePoint', { type: t(`markup.pointTypes.${state.pointType}`) })}
              </button>
              <button type="button" onClick={() => dispatch({ type: 'disarm' })}
                className="min-h-12 rounded-xl bg-white/10 px-4 text-sm font-semibold text-white">
                {t('markup.cross.done')}
              </button>
            </div>
          )}
          {state.armed && state.tool === 'point' && !state.panel && !readOnly && (
            <div className="flex gap-2 overflow-x-auto bg-[#0b0f14]/90 px-2 py-2 scrollbar-none">
              {POINT_TYPES.map((pt: PointType) => (
                <button key={pt} type="button" aria-pressed={state.pointType === pt}
                  onClick={() => dispatch({ type: 'setPointType', pointType: pt })}
                  className={cn('flex min-h-11 flex-shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold',
                    state.pointType === pt ? 'border-brand bg-brand text-white' : 'border-white/25 text-white/90')}>
                  {t(`markup.pointTypes.${pt}`)}
                  {(counts.get(pt) ?? 0) > 0 && <span className="rounded-full bg-black/30 px-1.5 text-xs">{counts.get(pt)}</span>}
                </button>
              ))}
            </div>
          )}

          {/* The route tool's row: what runs there (its colour follows), and «Завершити» once it has two
              corners — outside the scrolling chips, so it is never scrolled away. */}
          {state.armed && state.tool === 'route' && !state.panel && !readOnly && (
            <div className="flex gap-2 bg-[#0b0f14]/90 px-2 pt-2">
              {/* With a mouse a click IS the corner — no «＋»; the keys are in the hint line above the photo. */}
              {finePointer ? (
                <span aria-hidden className="flex-1" />
              ) : (
                <button type="button" onClick={placeAtCrosshair}
                  className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-brand text-base font-bold text-white">
                  ＋ {t(state.route ? 'markup.cross.routeNext' : 'markup.cross.routeStart')}
                </button>
              )}
              {state.route && (
                <button type="button" onClick={() => dispatch({ type: 'routeUndo' })} aria-label={t('markup.route.undoCorner')}
                  title={t('markup.route.undoCorner')}
                  className="min-h-12 min-w-12 rounded-xl bg-white/10 px-3 text-lg font-bold text-white">
                  ↶
                </button>
              )}
              {state.route ? (
                <button type="button" onClick={finishRoute}
                  className="min-h-12 rounded-xl bg-white px-4 text-sm font-bold text-[#0b0f14]">
                  ✓ {t('markup.route.finish')}
                </button>
              ) : (
                <button type="button" onClick={() => dispatch({ type: 'disarm' })}
                  className="min-h-12 rounded-xl bg-white/10 px-4 text-sm font-semibold text-white">
                  {t('markup.cross.done')}
                </button>
              )}
            </div>
          )}
          {state.armed && state.tool === 'route' && !state.panel && !readOnly && (
            <div className="flex items-center gap-2 bg-[#0b0f14]/90 py-2 pl-2">
              <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto scrollbar-none">
                {ROUTE_TYPES.map((rt) => (
                  <button key={rt} type="button" aria-pressed={state.routeType === rt}
                    onClick={() => dispatch({ type: 'setRouteType', routeType: rt })}
                    className={cn('flex min-h-11 flex-shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold',
                      state.routeType === rt ? 'border-brand bg-brand text-white' : 'border-white/25 text-white/90')}>
                    <span aria-hidden className="h-3 w-3 rounded-full" style={{ background: COLOR_HEX[ROUTE_TYPE_COLOR[rt]] }} />
                    {t(`markup.routeChips.${rt}`)}
                  </button>
                ))}
              </div>
              <button type="button" aria-pressed={state.straight}
                onClick={() => dispatch({ type: 'setStraight', straight: !state.straight })}
                className={cn('mr-2 flex min-h-11 flex-shrink-0 items-center gap-1 rounded-full border px-3 text-sm font-semibold',
                  state.straight ? 'border-white bg-white text-[#0b0f14]' : 'border-white/25 text-white/90')}>
                {t('markup.route.straight')}
              </button>
            </div>
          )}
          {/* A wall reference: four corners at the crosshair, then its real size. */}
          {state.armed && state.tool === 'plane' && !state.panel && !readOnly && (
            <div className="flex gap-2 bg-[#0b0f14]/90 p-2">
              <button type="button" onClick={placeAtCrosshair}
                className="flex min-h-12 flex-1 items-center justify-center rounded-xl bg-brand text-base font-bold text-white">
                ＋ {t('markup.plane.corner', { n: (state.route?.length ?? 0) + 1 })}
              </button>
              <button type="button" onClick={() => dispatch({ type: 'disarm' })}
                className="min-h-12 rounded-xl bg-white/10 px-4 text-sm font-semibold text-white">
                {t('markup.cross.done')}
              </button>
            </div>
          )}
          {/* A label at the crosshair. */}
          {state.armed && state.tool === 'label' && !state.panel && !readOnly && (
            <div className="flex gap-2 bg-[#0b0f14]/90 p-2">
              <button type="button" onClick={placeAtCrosshair}
                className="flex min-h-12 flex-1 items-center justify-center rounded-xl bg-brand text-base font-bold text-white">
                ＋ {t('markup.cross.label')}
              </button>
              <button type="button" onClick={() => dispatch({ type: 'disarm' })}
                className="min-h-12 rounded-xl bg-white/10 px-4 text-sm font-semibold text-white">
                {t('markup.cross.done')}
              </button>
            </div>
          )}
          {/* VIEW: nothing is armed — a tap only picks. The last tool is one big tap away (ImageMeter's
              «Add» repeating the last measure). */}
          {!state.armed && !selected && !state.panel && !readOnly && (
            <div className="flex justify-end p-2">
              <button type="button" onClick={() => dispatch({ type: 'setTool', tool: state.tool })}
                className="flex min-h-12 items-center gap-2 rounded-full bg-brand px-5 text-base font-bold text-white shadow-lg">
                ＋ {t(`markup.toolNames.${state.tool}`)}
              </button>
            </div>
          )}

          {state.panel && !readOnly && (
            <MarkupPanel
              state={state}
              selected={selected}
              shared={shared}
              dispatch={dispatch}
              onToggleShare={onToggleShare}
              onRemoveAll={onRemoveAll}
              onFeedback={onFeedback}
              onToEstimate={onToEstimate}
              onToMeasurements={onToMeasurements}
            />
          )}
          </div>
        </div>

      </div>

      {/* The four big buttons: bottom in portrait, the right edge in landscape (where the thumb is). */}
      <nav
        aria-label={t('markup.title')}
        className="flex gap-1 border-t border-white/10 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1 phone-land:w-24 phone-land:flex-col phone-land:border-l phone-land:border-t-0 phone-land:py-2 phone-land:pr-[max(0.5rem,env(safe-area-inset-right))]"
      >
        {toolButton('dim', '↔', t('markup.tools.dim'))}
        {toolButton('opening', '▭', t('markup.tools.opening'))}
        {toolButton('point', '◉', t('markup.tools.point'))}
        {toolButton('route', '〰', t('markup.tools.route'))}
        {toolButton('more', '⋯', t('markup.tools.more'))}
      </nav>
    </div>
  );
}

/** The short bottom panels — the only thing that ever opens over the photo. */
function MarkupPanel({
  state,
  selected,
  shared,
  dispatch,
  onToggleShare,
  onRemoveAll,
  onFeedback,
  onToEstimate,
  onToMeasurements,
}: {
  state: EditorState;
  selected: MarkupLayerItem | null;
  shared: boolean;
  dispatch: React.Dispatch<Parameters<typeof editorReducer>[1]>;
  onToggleShare: () => void;
  onRemoveAll: (() => void) | null;
  onFeedback: (text: string) => Promise<void>;
  onToEstimate?: (layer: MarkupLayer) => void;
  onToMeasurements?: (layer: MarkupLayer) => void;
}) {
  const { t } = useTranslation();
  const panel = state.panel;
  const unit = state.layer.unit;
  const size = state.layer.size ?? 'm';
  // An element's own panel carries its delete — «Ще» was the only door, and nobody found it.
  const canDelete = Boolean(selected) && panel !== null && 'id' in panel && panel.id === selected?.id;
  const shell = (title: string, body: React.ReactNode) => (
    <div className="max-h-[62vh] overflow-y-auto rounded-t-2xl bg-[#151b23] px-3 pb-3 pt-2 shadow-[0_-8px_24px_rgba(0,0,0,0.4)]">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="min-w-0 flex-1 text-sm font-bold text-white/90">{title}</span>
        {canDelete && (
          <button type="button" onClick={() => dispatch({ type: 'deleteSelected' })}
            className="flex h-11 items-center gap-1 rounded-xl px-3 text-sm font-semibold text-[#fca5a5]">
            🗑 {t('markup.deleteThis')}
          </button>
        )}
        <button type="button" onClick={() => dispatch({ type: 'panel', panel: null })} aria-label={t('markup.close')}
          className="flex h-11 w-11 items-center justify-center text-xl text-white/70">✕</button>
      </div>
      {body}
    </div>
  );

  if (!panel) return null;

  if (panel.kind === 'dim') {
    const item = state.layer.items.find((i) => i.id === panel.id);
    if (!item || item.kind !== 'dim') return null;
    return shell(t('markup.keypad.dimTitle'), (
      <DimensionEntry
        key={item.id}
        initial={lengthDraft(item.mm, unit)}
        unit={unit}
        onUnit={(u) => dispatch({ type: 'setUnit', unit: u })}
        onCommit={(draft, next) => dispatch({ type: 'setDim', id: item.id, mm: parseLength(draft, unit), next })}
      />
    ));
  }

  if (panel.kind === 'opening') {
    const item = state.layer.items.find((i) => i.id === panel.id);
    if (!item || item.kind !== 'opening') return null;
    const onWall = openingOnPlane(item, planeFrames(state.layer));
    return shell(t('markup.opening.title'), (
      <OpeningEntry
        key={item.id}
        initial={{ w: lengthDraft(item.widthMm, unit), h: lengthDraft(item.heightMm, unit), n: String(item.count) }}
        fromPhoto={onWall ? { w: lengthDraft(onWall.w, unit), h: lengthDraft(onWall.h, unit) } : null}
        unit={unit}
        onUnit={(u) => dispatch({ type: 'setUnit', unit: u })}
        onCommit={(v) => dispatch({ type: 'setOpening', id: item.id, widthMm: parseLength(v.w, unit),
          heightMm: parseLength(v.h, unit), count: Math.max(1, Number.parseInt(v.n, 10) || 1) })}
      />
    ));
  }

  if (panel.kind === 'route') {
    const item = state.layer.items.find((i) => i.id === panel.id);
    if (!item || item.kind !== 'route') return null;
    const scale = mmPerPx(state.layer);
    const estimate = routeLength({ ...item, mm: null }, scale);
    return shell(t('markup.route.title'), (
      <>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {ROUTE_TYPES.map((rt) => (
          <button key={rt} type="button" aria-pressed={item.type === rt}
            onClick={() => dispatch({ type: 'setRouteType', routeType: rt, id: item.id })}
            className={cn('flex min-h-10 items-center gap-1.5 rounded-full border px-2.5 text-[13px] font-semibold',
              item.type === rt ? 'border-brand bg-brand text-white' : 'border-white/25 text-white/90')}>
            <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: COLOR_HEX[ROUTE_TYPE_COLOR[rt]] }} />
            {t(`markup.routeChips.${rt}`)}
          </button>
        ))}
      </div>
      <RouteEntry
        key={item.id}
        initial={lengthDraft(item.mm, unit)}
        unit={unit}
        typed={item.mm !== null}
        estimate={estimate ? formatMetres(estimate.mm) : null}
        onUnit={(u) => dispatch({ type: 'setUnit', unit: u })}
        onCommit={(draft) => dispatch({ type: 'setRoute', id: item.id, mm: parseLength(draft, unit) })}
      />
      </>
    ));
  }

  if (panel.kind === 'plane') {
    const item = state.layer.items.find((i) => i.id === panel.id);
    if (!item || item.kind !== 'plane') return null;
    return shell(t('markup.plane.title'), (
      <PlaneEntry
        key={item.id}
        initial={{ w: lengthDraft(item.widthMm, unit), h: lengthDraft(item.heightMm, unit) }}
        unit={unit}
        bent={!isConvexQuad(item.pts)}
        onUnit={(u) => dispatch({ type: 'setUnit', unit: u })}
        onCommit={(v) => dispatch({ type: 'setPlane', id: item.id, widthMm: parseLength(v.w, unit), heightMm: parseLength(v.h, unit) })}
      />
    ));
  }

  if (panel.kind === 'label') {
    const item = panel.id ? state.layer.items.find((i) => i.id === panel.id) : undefined;
    return shell(t('markup.label.title'), (
      <LabelEntry
        initial={item?.kind === 'label' ? item.text : ''}
        canRemove={Boolean(item)}
        onCommit={(text) => {
          const before = state.layer.items.length;
          dispatch({ type: 'setLabel', id: panel.id, p: panel.p, text, newId: newUuid() });
          if (!panel.id && text.trim() && before < 300) track('markup_element_added', { kind: 'label' });
        }}
      />
    ));
  }

  if (panel.kind === 'feedback') {
    return shell(t('markup.feedback.title'), <FeedbackEntry onSend={onFeedback} onDone={() => dispatch({ type: 'panel', panel: null })} />);
  }

  // «⋯»
  const row = 'flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] font-semibold text-white/90';
  return shell(t('markup.tools.more'), (
    <div className="space-y-1">
      <button type="button" className={row} onClick={() => dispatch({ type: 'setTool', tool: 'label' })}>
        <span aria-hidden className="w-6 text-center text-lg">T</span>{t('markup.more.label')}
      </button>
      <button type="button" className={row} onClick={() => dispatch({ type: 'setTool', tool: 'plane' })}>
        <span aria-hidden className="w-6 text-center text-lg">▱</span>
        <span className="flex flex-col">
          {t('markup.more.plane')}
          <span className="text-xs font-normal text-white/60">{t('markup.more.planeHint')}</span>
        </span>
      </button>
      {onToEstimate && (
        <button type="button" className={row}
          onClick={() => { dispatch({ type: 'panel', panel: null }); onToEstimate(state.layer); }}>
          <span aria-hidden className="w-6 text-center text-lg">📋</span>{t('markup.more.toEstimate')}
        </button>
      )}
      {onToMeasurements && (
        <button type="button" className={row}
          onClick={() => { dispatch({ type: 'panel', panel: null }); onToMeasurements(state.layer); }}>
          <span aria-hidden className="w-6 text-center text-lg">📐</span>{t('markup.more.toMeasurements')}
        </button>
      )}

      <div className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-white/50">{t('markup.more.color')}</div>
      <div className="flex flex-wrap gap-2 px-3">
        {MARKUP_COLORS.map((c) => {
          const current = (selected?.color ?? state.color) === c;
          return (
            <button key={c} type="button" aria-pressed={current} onClick={() => dispatch({ type: 'setColor', color: c })}
              className={cn('flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm', current ? 'border-white' : 'border-white/20')}>
              <span aria-hidden className="h-4 w-4 rounded-full border border-white/40" style={{ background: COLOR_HEX[c] }} />
              {t(`markup.colors.${c}`)}
            </button>
          );
        })}
      </div>

      <button type="button" className={cn(row, 'mt-2', !selected && 'opacity-50')} disabled={!selected}
        onClick={() => dispatch({ type: 'deleteSelected' })}>
        <span aria-hidden className="w-6 text-center text-lg">🗑</span>
        {selected ? t('markup.more.delete') : t('markup.more.deleteNone')}
      </button>

      <div className="flex items-center gap-3 px-3 pt-1">
        <span className="text-[15px] font-semibold text-white/90">{t('markup.more.unit')}</span>
        {MARKUP_UNITS.map((u) => (
          <button key={u} type="button" aria-pressed={unit === u} onClick={() => dispatch({ type: 'setUnit', unit: u })}
            className={cn('min-h-11 min-w-14 rounded-xl border px-3 text-sm font-bold', unit === u ? 'border-brand bg-brand text-white' : 'border-white/25')}>
            {t(`markup.keypad.${u}`)}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-3 px-3 pt-2">
        <span className="text-[15px] font-semibold text-white/90">{t('markup.more.size')}</span>
        {MARK_SIZES.map((z) => (
          <button key={z} type="button" aria-pressed={size === z} onClick={() => dispatch({ type: 'setSize', size: z })}
            className={cn('min-h-11 min-w-11 rounded-xl border px-3 text-sm font-bold', size === z ? 'border-brand bg-brand text-white' : 'border-white/25')}>
            {t(`markup.more.sizes.${z}`)}
          </button>
        ))}
      </div>

      <label className={cn(row, 'mt-2 cursor-pointer')}>
        <input type="checkbox" role="switch" className="h-6 w-6 accent-[#f97316]" checked={state.hiddenWorks}
          onChange={() => {
            if (!state.hiddenWorks) track('markup_hidden_works_on');
            dispatch({ type: 'toggleHidden' });
          }} />
        <span className="flex flex-col">
          {t('markup.more.hidden')}
          <span className="text-xs font-normal text-white/60">{t('markup.more.hiddenHint')}</span>
        </span>
      </label>
      <label className={cn(row, 'cursor-pointer')}>
        <input type="checkbox" role="switch" className="h-6 w-6 accent-[#f97316]" checked={shared} onChange={onToggleShare} />
        <span className="flex flex-col">
          {t('markup.more.showClient')}
          <span className="text-xs font-normal text-white/60">{shared ? t('markup.more.shownClient') : t('markup.more.privateHint')}</span>
        </span>
      </label>

      <button type="button" className={cn(row, 'mt-2')} onClick={() => dispatch({ type: 'panel', panel: { kind: 'feedback' } })}>
        <span aria-hidden className="w-6 text-center text-lg">✉</span>{t('markup.more.feedback')}
      </button>
      {onRemoveAll && (
        <button type="button" className={cn(row, 'text-red-300')} onClick={onRemoveAll}>
          <span aria-hidden className="w-6 text-center text-lg">⌫</span>{t('markup.more.removeAll')}
        </button>
      )}
    </div>
  ));
}

type MarkupLayerItem = MarkupLayer['items'][number];

function UnitSwitch({ unit, onUnit }: { unit: MarkupUnit; onUnit: (u: MarkupUnit) => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex gap-1">
      {MARKUP_UNITS.map((u) => (
        <button key={u} type="button" aria-pressed={unit === u} onClick={() => onUnit(u)}
          className={cn('min-h-11 min-w-12 rounded-lg px-2 text-sm font-bold', unit === u ? 'bg-brand text-white' : 'bg-white/10 text-white/80')}>
          {t(`markup.keypad.${u}`)}
        </button>
      ))}
    </div>
  );
}

function DimensionEntry({ initial, unit, onUnit, onCommit }: {
  initial: string;
  unit: MarkupUnit;
  onUnit: (u: MarkupUnit) => void;
  onCommit: (draft: string, next: boolean) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(initial);
  const [fresh, setFresh] = useState(true);
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <output className="min-h-11 flex-1 rounded-xl bg-black/40 px-3 py-1 text-right font-mono text-2xl font-bold tabular-nums" aria-live="polite">
          {draft || '0'}
        </output>
        <UnitSwitch unit={unit} onUnit={onUnit} />
      </div>
      <MarkupKeypad value={draft} fresh={fresh} onChange={(s) => { setFresh(false); setDraft(s); }} integer={unit === 'mm'} aside={<>
        <button type="button" onClick={() => onCommit(draft, true)}
          className="flex-1 rounded-xl bg-white/10 text-sm font-bold">{t('markup.keypad.next')} →</button>
        <button type="button" onClick={() => onCommit(draft, false)}
          className="flex-[2] rounded-xl bg-brand text-base font-bold text-white">{t('markup.keypad.done')}</button>
      </>} />
    </div>
  );
}

/**
 * A route's length: what the photo gives (from a typed dimension), or his own figure over it. An empty
 * field = «рахувати з фото» again.
 */
function RouteEntry({ initial, unit, typed, estimate, onUnit, onCommit }: {
  initial: string;
  unit: MarkupUnit;
  typed: boolean;
  /** «7,4 м» read off the photo; null = no typed dimension to read it from. */
  estimate: string | null;
  onUnit: (u: MarkupUnit) => void;
  onCommit: (draft: string) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(initial);
  const [fresh, setFresh] = useState(true);
  return (
    <div className="space-y-2">
      <p className="text-[13px] text-white/70">
        {estimate ? t('markup.route.estimate', { value: estimate }) : t('markup.route.noScale')}
      </p>
      <div className="flex items-center gap-2">
        <output className="min-h-11 flex-1 rounded-xl bg-black/40 px-3 py-1 text-right font-mono text-2xl font-bold tabular-nums" aria-live="polite">
          {draft || (estimate ? `≈ ${estimate}` : '0')}
        </output>
        <UnitSwitch unit={unit} onUnit={onUnit} />
      </div>
      <MarkupKeypad value={draft} fresh={fresh} onChange={(s) => { setFresh(false); setDraft(s); }} integer={unit === 'mm'} aside={<>
        {typed && estimate && (
          <button type="button" onClick={() => onCommit('')}
            className="flex-1 rounded-xl bg-white/10 px-1 text-xs font-bold leading-tight">{t('markup.route.fromPhoto')}</button>
        )}
        <button type="button" onClick={() => onCommit(draft)}
          className="flex-[2] rounded-xl bg-brand text-base font-bold text-white">{t('markup.keypad.done')}</button>
      </>} />
    </div>
  );
}

function OpeningEntry({ initial, fromPhoto, unit, onUnit, onCommit }: {
  initial: { w: string; h: string; n: string };
  /** Width × height read off a wall reference it lies on — offered, taken only by his tap. */
  fromPhoto: { w: string; h: string } | null;
  unit: MarkupUnit;
  onUnit: (u: MarkupUnit) => void;
  onCommit: (v: { w: string; h: string; n: string }) => void;
}) {
  const { t } = useTranslation();
  const [v, setV] = useState(initial);
  const [field, setField] = useState<'w' | 'h' | 'n'>('w');
  // The first key after choosing a field REPLACES what is there (a calculator, not a text field):
  // the count starts at «1», and pressing «2» must mean 2, not 12.
  const [fresh, setFresh] = useState(true);
  const choose = (f: 'w' | 'h' | 'n') => { setField(f); setFresh(true); };
  const order: ('w' | 'h' | 'n')[] = ['w', 'h', 'n'];
  const names = { w: t('markup.opening.width'), h: t('markup.opening.height'), n: t('markup.opening.count') };
  const last = field === 'n';
  const unitLabel = t(`markup.keypad.${unit}`);
  return (
    <div className="space-y-2">
      {fromPhoto && (
        <button type="button" onClick={() => { setV({ ...v, w: fromPhoto.w, h: fromPhoto.h }); choose('n'); }}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/25 px-3 text-sm font-semibold text-white">
          {t('markup.opening.fromPhoto', { w: fromPhoto.w, h: fromPhoto.h, unit: unitLabel })}
        </button>
      )}
      <div className="flex items-stretch gap-2">
        {order.map((f) => (
          <button key={f} type="button" aria-pressed={field === f} onClick={() => choose(f)}
            className={cn('flex min-h-12 flex-1 flex-col items-start justify-center rounded-xl px-2 text-left',
              field === f ? 'bg-black/50 ring-2 ring-brand' : 'bg-black/30')}>
            <span className="text-[11px] font-semibold uppercase text-white/60">{names[f]}</span>
            <span className="font-mono text-xl font-bold tabular-nums">{v[f] || (f === 'n' ? '1' : '—')}</span>
          </button>
        ))}
        <UnitSwitch unit={unit} onUnit={onUnit} />
      </div>
      <MarkupKeypad value={v[field]} fresh={fresh} onChange={(s) => { setFresh(false); setV({ ...v, [field]: field === 'n' ? s.replace(/[^\d]/g, '') : s }); }} integer={field === 'n' || unit === 'mm'} aside={<>
        <button type="button" disabled={last} onClick={() => choose(order[order.indexOf(field) + 1])}
          className="flex-1 rounded-xl bg-white/10 text-sm font-bold disabled:opacity-40">{t('markup.keypad.next')} →</button>
        <button type="button" onClick={() => onCommit(v)}
          className="flex-[2] rounded-xl bg-brand text-base font-bold text-white">{t('markup.keypad.done')}</button>
      </>} />
    </div>
  );
}

/**
 * A wall reference's real width × height (the top side, then the left). The words say what it is for; a
 * quadrilateral its corners cannot make a rectangle of is said plainly, never measured on.
 */
function PlaneEntry({ initial, unit, bent, onUnit, onCommit }: {
  initial: { w: string; h: string };
  unit: MarkupUnit;
  bent: boolean;
  onUnit: (u: MarkupUnit) => void;
  onCommit: (v: { w: string; h: string }) => void;
}) {
  const { t } = useTranslation();
  const [v, setV] = useState(initial);
  const [field, setField] = useState<'w' | 'h'>('w');
  const [fresh, setFresh] = useState(true);
  const choose = (f: 'w' | 'h') => { setField(f); setFresh(true); };
  const names = { w: t('markup.plane.width'), h: t('markup.plane.height') };
  return (
    <div className="space-y-2">
      <p className={cn('text-[13px]', bent ? 'text-[#fca5a5]' : 'text-white/70')}>
        {bent ? t('markup.plane.bent') : t('markup.plane.why')}
      </p>
      <div className="flex items-stretch gap-2">
        {(['w', 'h'] as const).map((f) => (
          <button key={f} type="button" aria-pressed={field === f} onClick={() => choose(f)}
            className={cn('flex min-h-12 flex-1 flex-col items-start justify-center rounded-xl px-2 text-left',
              field === f ? 'bg-black/50 ring-2 ring-brand' : 'bg-black/30')}>
            <span className="text-[11px] font-semibold uppercase text-white/60">{names[f]}</span>
            <span className="font-mono text-xl font-bold tabular-nums">{v[f] || '—'}</span>
          </button>
        ))}
        <UnitSwitch unit={unit} onUnit={onUnit} />
      </div>
      <MarkupKeypad value={v[field]} fresh={fresh} onChange={(x) => { setFresh(false); setV({ ...v, [field]: x }); }} integer={unit === 'mm'} aside={<>
        <button type="button" disabled={field === 'h'} onClick={() => choose('h')}
          className="flex-1 rounded-xl bg-white/10 text-sm font-bold disabled:opacity-40">{t('markup.keypad.next')} →</button>
        <button type="button" onClick={() => onCommit(v)}
          className="flex-[2] rounded-xl bg-brand text-base font-bold text-white">{t('markup.keypad.done')}</button>
      </>} />
    </div>
  );
}

function LabelEntry({ initial, canRemove, onCommit }: { initial: string; canRemove: boolean; onCommit: (text: string) => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState(initial);
  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); onCommit(text); }}>
      <input
        autoFocus
        value={text}
        maxLength={80}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('markup.label.placeholder')}
        aria-label={t('markup.label.title')}
        className="min-h-12 w-full rounded-xl border border-white/20 bg-black/40 px-3 text-base text-white placeholder:text-white/40 focus:border-brand focus:outline-none"
      />
      <div className="grid grid-cols-2 gap-2">
        {canRemove
          ? <button type="button" onClick={() => onCommit('')} className="min-h-14 rounded-xl bg-white/10 text-base font-bold">{t('markup.label.remove')}</button>
          : <span />}
        <button type="submit" className="min-h-14 rounded-xl bg-brand text-base font-bold text-white">{t('markup.label.save')}</button>
      </div>
    </form>
  );
}

function FeedbackEntry({ onSend, onDone }: { onSend: (text: string) => Promise<void>; onDone: () => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!text.trim() || busy) return;
        setBusy(true);
        try {
          await onSend(text.trim());
          onDone();
        } finally {
          setBusy(false);
        }
      }}
    >
      <textarea
        autoFocus
        rows={4}
        maxLength={2000}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('markup.feedback.placeholder')}
        aria-label={t('markup.feedback.title')}
        className="w-full rounded-xl border border-white/20 bg-black/40 px-3 py-2 text-base text-white placeholder:text-white/40 focus:border-brand focus:outline-none"
      />
      <button type="submit" disabled={!text.trim() || busy}
        className="min-h-14 w-full rounded-xl bg-brand text-base font-bold text-white disabled:opacity-50">{t('markup.feedback.send')}</button>
    </form>
  );
}
