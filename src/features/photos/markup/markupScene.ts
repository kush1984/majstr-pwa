import {
  type MarkSize,
  type MarkupColor,
  type MarkupItem,
  type MarkupLayer,
  type PointType,
  type Pt,
  type RouteType,
  formatLength,
  isConvexQuad,
  itemPts,
  planeFrames,
  type PlaneFrame,
  type PlaneItem,
  formatMetres,
  mmPerPx,
  pathPx,
  pointCounts,
  pointNumbers,
  routeLength,
  routeTotals,
  usedColors,
} from './markupModel.ts';

/**
 * Layer → a flat list of drawing operations, in photo pixels. PURE: the editor's live canvas and the
 * composite for the client draw the SAME list (`drawScene`), so what the master sees is what the
 * client gets — and the geometry is testable without a canvas.
 *
 * Every size is a share of the PHOTO, not of the screen: a number reads the same on a zoomed phone,
 * a desktop and the stored composite. Every mark is drawn on a contrasting outline and every number
 * on a dark plate, so it reads on a white wall, a dark tile or a busy shelf.
 */

export const COLOR_HEX: Record<MarkupColor, string> = {
  green: '#16a34a',
  blue: '#2563eb',
  red: '#dc2626',
  yellow: '#facc15',
  orange: '#ea580c',
  gray: '#6b7280',
  black: '#111827',
};
const PLATE_BG = 'rgba(17, 24, 39, 0.86)';
const PLATE_FG = '#ffffff';
const FOOTER_BG = '#111827';
/** The halo under a line: dark under light colours, light under black. */
const haloFor = (c: MarkupColor) => (c === 'black' ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.55)');

export type DrawOp =
  | { op: 'line'; a: Pt; b: Pt; color: string; width: number; dash?: number[] }
  | { op: 'poly'; pts: Pt[]; fill: string }
  | { op: 'rect'; x: number; y: number; w: number; h: number; stroke?: string; fill?: string; width?: number; dash?: number[] }
  | { op: 'circle'; c: Pt; r: number; fill?: string; stroke?: string; width?: number }
  /** Text on a plate, centred on `c`, turned by `angle` (radians, never upside down). */
  | { op: 'plate'; c: Pt; angle: number; text: string; font: number; fg: string; bg: string; border?: string }
  | { op: 'text'; p: Pt; text: string; font: number; color: string; align: 'left' | 'center'; bold?: boolean };

export type Measure = (text: string, font: number) => number;
/** Close enough for layout tests and a canvas-less environment; the canvas passes `measureText`. */
export const approxMeasure: Measure = (text, font) => text.length * font * 0.58;

/** The width a canvas draws `text` at — the scene's font, so a band measured here is the band drawn. */
export function canvasMeasure(ctx: CanvasRenderingContext2D): Measure {
  return (text, font) => {
    ctx.font = `700 ${Math.round(font)}px system-ui, sans-serif`;
    return ctx.measureText(text).width;
  };
}

export type SceneLabels = {
  /** Legend name per colour («Розміри», «Холодна вода», …). */
  colors: Record<MarkupColor, string>;
  /** «Розеток: {{n}}» per point type, already formatted by the caller. */
  pointCount: (type: PointType, n: number) => string;
  /** The legend's name of a route type («Кабель розеток», «Каналізація»). */
  routeType: (type: RouteType) => string;
  /** Short mark drawn inside an unfilled dimension («?»). */
  missing: string;
};

export type Stamp = { title: string; lines: string[] };

export type SceneOptions = {
  labels: SceneLabels;
  /** «Приховані роботи» band at the bottom — date, object, master. Null = none. */
  stamp?: Stamp | null;
  /** Editor only: the chosen element gets handles at its ends. */
  selectedId?: string | null;
  measure?: Measure;
};

/**
 * The base size every mark is a share of: 4.5 % of the photo's short side. At 3.2 % a number on a
 * 2048 px photo read ~9 px on a 375 px phone at full view — too small for a glance on site.
 */
export function baseSize(layer: Pick<MarkupLayer, 'w' | 'h'>): number {
  return Math.max(12, Math.round(Math.min(layer.w, layer.h) * 0.045));
}

/**
 * The marks' size: a share of `baseSize` by the master's choice. «l» is the old fixed size — right for a
 * wall, far too big on a scanned plan where the drawing is a small part of the sheet. The band under the
 * photo keeps `baseSize`: it is read as a document, not over the picture.
 */
const MARK_SCALE: Record<MarkSize, number> = { s: 0.45, m: 0.8, l: 1 };

export function markSize(layer: Pick<MarkupLayer, 'w' | 'h' | 'size'>): number {
  return Math.max(10, Math.round(baseSize(layer) * MARK_SCALE[layer.size ?? 'm']));
}

/** Text along a line, kept readable: an angle beyond ±90° is turned half a circle. */
export function readableAngle(a: Pt, b: Pt): number {
  let ang = Math.atan2(b.y - a.y, b.x - a.x);
  if (ang > Math.PI / 2) ang -= Math.PI;
  if (ang <= -Math.PI / 2) ang += Math.PI;
  return ang;
}

function arrowHead(tip: Pt, from: Pt, size: number): Pt[] {
  const ang = Math.atan2(tip.y - from.y, tip.x - from.x);
  const spread = Math.PI / 7;
  return [
    tip,
    { x: tip.x - size * Math.cos(ang - spread), y: tip.y - size * Math.sin(ang - spread) },
    { x: tip.x - size * Math.cos(ang + spread), y: tip.y - size * Math.sin(ang + spread) },
  ];
}

const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function dimensionOps(it: Extract<MarkupItem, { kind: 'dim' }>, layer: MarkupLayer, s: number, labels: SceneLabels): DrawOp[] {
  const color = COLOR_HEX[it.color];
  const w = Math.max(2, s * 0.1);
  const head = s * 0.55;
  const ops: DrawOp[] = [
    { op: 'line', a: it.a, b: it.b, color: haloFor(it.color), width: w * 2.4 },
    { op: 'line', a: it.a, b: it.b, color, width: w },
    { op: 'poly', pts: arrowHead(it.a, it.b, head), fill: color },
    { op: 'poly', pts: arrowHead(it.b, it.a, head), fill: color },
  ];
  const text = it.mm === null ? labels.missing : formatLength(it.mm, layer.unit);
  ops.push({ op: 'plate', c: mid(it.a, it.b), angle: readableAngle(it.a, it.b), text, font: s, fg: PLATE_FG, bg: PLATE_BG, border: color });
  return ops;
}

function openingOps(it: Extract<MarkupItem, { kind: 'opening' }>, layer: MarkupLayer, s: number, labels: SceneLabels): DrawOp[] {
  const color = COLOR_HEX[it.color];
  const x = Math.min(it.a.x, it.b.x);
  const y = Math.min(it.a.y, it.b.y);
  const rw = Math.abs(it.b.x - it.a.x);
  const rh = Math.abs(it.b.y - it.a.y);
  const w = Math.max(2, s * 0.1);
  const size = (mm: number | null) => (mm === null ? labels.missing : formatLength(mm, layer.unit));
  const text = `${size(it.widthMm)} × ${size(it.heightMm)}${it.count > 1 ? `  ×${it.count}` : ''}`;
  return [
    { op: 'rect', x, y, w: rw, h: rh, stroke: haloFor(it.color), width: w * 2.4 },
    { op: 'rect', x, y, w: rw, h: rh, stroke: color, width: w, dash: [s * 0.5, s * 0.3] },
    { op: 'plate', c: { x: x + rw / 2, y: y + rh / 2 }, angle: 0, text, font: s, fg: PLATE_FG, bg: PLATE_BG, border: color },
  ];
}

function pointOps(it: Extract<MarkupItem, { kind: 'point' }>, n: number, s: number): DrawOp[] {
  const r = s * 0.62;
  const fill = COLOR_HEX[it.color];
  const fg = it.color === 'yellow' ? '#111827' : '#ffffff';
  return [
    { op: 'circle', c: it.p, r: r + s * 0.1, fill: haloFor(it.color) },
    { op: 'circle', c: it.p, r, fill },
    { op: 'text', p: it.p, text: String(n), font: s * 0.8, color: fg, align: 'center', bold: true },
  ];
}

/** The point half-way along a broken line, and the direction of the piece it lies on. */
export function pathMiddle(pts: Pt[]): { p: Pt; a: Pt; b: Pt } {
  let left = pathPx(pts) / 2;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len >= left && len > 0) {
      const k = left / len;
      return { p: { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }, a, b };
    }
    left -= len;
  }
  return { p: pts[0], a: pts[0], b: pts[pts.length - 1] };
}

function routeOps(it: Extract<MarkupItem, { kind: 'route' }>, scale: number | null, planes: readonly PlaneFrame[],
  s: number, labels: SceneLabels): DrawOp[] {
  const color = COLOR_HEX[it.color];
  // A route is the thing on the photo, not a measurement of it: a little bolder than a dimension.
  const w = Math.max(2, s * 0.14);
  const ops: DrawOp[] = [];
  for (let i = 1; i < it.pts.length; i++) ops.push({ op: 'line', a: it.pts[i - 1], b: it.pts[i], color: haloFor(it.color), width: w * 2.2 });
  // Sockets and lighting are both yellow (electrics): lighting is dashed, so the two read apart on the
  // photo itself, not only in the legend.
  const dash = it.type === 'lighting' ? [w * 2.5, w * 1.6] : undefined;
  for (let i = 1; i < it.pts.length; i++) ops.push({ op: 'line', a: it.pts[i - 1], b: it.pts[i], color, width: w, dash });
  // Lines are drawn with round caps, so a knee reads as one pipe; a dot marks each end.
  for (const c of [it.pts[0], it.pts[it.pts.length - 1]]) ops.push({ op: 'circle', c, r: w * 1.1, fill: color });
  const len = routeLength(it, scale, planes);
  const text = len ? `${len.estimated ? '≈ ' : ''}${formatMetres(len.mm)}` : labels.missing;
  const mid = pathMiddle(it.pts);
  // Level, not along the line: on a broken route the middle often falls on a riser, and a turned
  // «≈ 4,2 м» on a vertical piece is read with the head on one side (owner's phone check, 2026-12-07).
  ops.push({ op: 'plate', c: mid.p, angle: 0, text, font: s * 0.85, fg: PLATE_FG, bg: PLATE_BG, border: color });
  return ops;
}

/** Where a wall reference's size plate sits: the middle of its top side. */
export function planePlateAt(it: PlaneItem): Pt {
  return mid(it.pts[0], it.pts[1]);
}

/**
 * A wall reference: its outline, thin and dashed (it is a measuring aid, not a thing on the wall), and
 * its size on a plate at the top side — «3,2 × 2,7 м», «?» until typed, «⚠» when the corners cannot be a
 * rectangle seen at an angle (then nothing is measured on it).
 */
function planeOps(it: PlaneItem, layer: MarkupLayer, s: number, labels: SceneLabels): DrawOp[] {
  const color = COLOR_HEX[it.color];
  const w = Math.max(1.5, s * 0.08);
  const ops: DrawOp[] = [];
  for (let i = 0; i < 4; i++) {
    ops.push({ op: 'line', a: it.pts[i], b: it.pts[(i + 1) % 4], color, width: w, dash: [w * 4, w * 3] });
  }
  const size = (mm: number | null) => (mm === null ? labels.missing : formatLength(mm, layer.unit));
  const text = isConvexQuad(it.pts) ? `${size(it.widthMm)} × ${size(it.heightMm)}` : '⚠';
  ops.push({ op: 'plate', c: planePlateAt(it), angle: 0, text, font: s * 0.8, fg: PLATE_FG, bg: PLATE_BG, border: color });
  return ops;
}

function labelOps(it: Extract<MarkupItem, { kind: 'label' }>, s: number): DrawOp[] {
  return [{ op: 'plate', c: it.p, angle: 0, text: it.text, font: s * 0.9, fg: PLATE_FG, bg: PLATE_BG, border: COLOR_HEX[it.color] }];
}

function handles(it: MarkupItem, s: number): DrawOp[] {
  return itemPts(it).flatMap((c): DrawOp[] => [
    { op: 'circle', c, r: s * 0.7, stroke: '#ffffff', width: Math.max(2, s * 0.12) },
    { op: 'circle', c, r: s * 0.7, stroke: '#f97316', width: Math.max(1, s * 0.06) },
  ]);
}

/** `wrap`: a stamp line (date, object, master) wraps onto the next line — it is the record of WHEN, WHERE
 *  and WHO, so it is never cut with «…». A legend line is short and is fitted instead. */
type FooterLine = { swatch?: string; text: string; bold?: boolean; wrap?: boolean };

/** The legend (left) and the «Приховані роботи» stamp (right) — the lines the band under the photo holds. */
function footerColumns(layer: MarkupLayer, opts: Pick<SceneOptions, 'labels' | 'stamp'>): FooterLine[][] {
  const legend: FooterLine[] = [];
  // A colour names the marks of that trade; a route is named by its own type below, with its metres.
  for (const c of usedColors(layer.items.filter((i) => i.kind !== 'route'))) {
    legend.push({ swatch: COLOR_HEX[c], text: opts.labels.colors[c] });
  }
  for (const [type, r] of routeTotals(layer)) {
    // «Кабель розеток — ≈ 18,6 м»; «+ ?» when one of them still has no length.
    const metres = r.mm > 0 ? `${r.estimated ? '≈ ' : ''}${formatMetres(r.mm)}${r.unknown ? ' + ?' : ''}` : '?';
    legend.push({ swatch: COLOR_HEX[r.color], text: `${opts.labels.routeType(type)} — ${metres}` });
  }
  for (const [type, n] of pointCounts(layer.items)) legend.push({ text: opts.labels.pointCount(type, n) });
  const stamp: FooterLine[] = opts.stamp
    ? [{ text: opts.stamp.title, bold: true, wrap: true }, ...opts.stamp.lines.map((text) => ({ text, wrap: true }))]
    : [];
  if (legend.length && stamp.length) return [legend, stamp];
  const only = legend.length ? legend : stamp;
  if (only.length <= 3) return only.length ? [only] : [];
  // One group of many lines flows into two columns, so the band stays low.
  const half = Math.ceil(only.length / 2);
  return [only.slice(0, half), only.slice(half)];
}

function footerMetrics(layer: Pick<MarkupLayer, 'w' | 'h'>) {
  const font = baseSize(layer) * 0.6;
  return { font, lineH: font * 1.4, pad: font * 0.7, sw: font * 0.8 };
}

/** The band's columns as drawn rows: a stamp line too wide for its column becomes several rows. */
function footerRows(layer: MarkupLayer, opts: Pick<SceneOptions, 'labels' | 'stamp'>, measure: Measure): FooterLine[][] {
  const cols = footerColumns(layer, opts);
  const { font, pad, sw } = footerMetrics(layer);
  const colW = layer.w / Math.max(1, cols.length);
  return cols.map((lines) => lines.flatMap((l) => {
    const width = colW - pad * 2 - (l.swatch ? sw + font * 0.45 : 0);
    if (!l.wrap) return [{ ...l, text: fit(l.text, font, width, measure) }];
    return wrap(l.text, font, width, measure).map((text, i) => ({ ...l, text, swatch: i === 0 ? l.swatch : undefined }));
  }));
}

/**
 * How tall the band UNDER the photo is — 0 when there is nothing to name. The legend and the stamp
 * live there, outside the picture, so they can never cover a mark (the first cut drew them over the
 * photo's corner, and three sockets disappeared under it). The composite is this much taller than
 * the photo; the editor shows the band too. Pass the same `measure` the scene is drawn with.
 */
export function footerHeight(
  layer: MarkupLayer,
  opts: Pick<SceneOptions, 'labels' | 'stamp'>,
  measure: Measure = approxMeasure,
): number {
  const rows = footerRows(layer, opts, measure);
  if (rows.length === 0) return 0;
  const { lineH, pad } = footerMetrics(layer);
  return Math.ceil(Math.max(...rows.map((c) => c.length)) * lineH + pad * 2);
}

function footerOps(layer: MarkupLayer, opts: SceneOptions, measure: Measure): DrawOp[] {
  const rows = footerRows(layer, opts, measure);
  if (rows.length === 0) return [];
  const { font, lineH, pad, sw } = footerMetrics(layer);
  const height = footerHeight(layer, opts, measure);
  const y0 = layer.h;
  const colW = layer.w / rows.length;
  const ops: DrawOp[] = [{ op: 'rect', x: 0, y: y0, w: layer.w, h: height, fill: FOOTER_BG }];
  rows.forEach((lines, c) => {
    const x0 = colW * c + pad;
    lines.forEach((l, i) => {
      const cy = y0 + pad + lineH * i + lineH / 2;
      const textX = x0 + (l.swatch ? sw + font * 0.45 : 0);
      if (l.swatch) ops.push({ op: 'rect', x: x0, y: cy - sw / 2, w: sw, h: sw, fill: l.swatch });
      ops.push({ op: 'text', p: { x: textX, y: cy }, text: l.text, font, color: PLATE_FG, align: 'left', bold: l.bold });
    });
  });
  return ops;
}

/** Words onto as many rows as the width needs; a single word wider than a row is the one thing fitted. */
function wrap(text: string, font: number, width: number, measure: Measure): string[] {
  const rows: string[] = [];
  let row = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = row ? `${row} ${word}` : word;
    if (measure(next, font) <= width || !row) {
      row = next;
    } else {
      rows.push(row);
      row = word;
    }
  }
  if (row || rows.length === 0) rows.push(row);
  return rows.map((r) => fit(r, font, width, measure));
}

/** A line that does not fit its column is shortened with «…», never run into the next column. */
function fit(text: string, font: number, width: number, measure: Measure): string {
  if (measure(text, font) <= width) return text;
  let t = text;
  while (t.length > 1 && measure(t + '…', font) > width) t = t.slice(0, -1);
  return t + '…';
}

export function buildScene(layer: MarkupLayer, opts: SceneOptions): DrawOp[] {
  const s = markSize(layer);
  const measure = opts.measure ?? approxMeasure;
  const numbers = pointNumbers(layer.items);
  const ops: DrawOp[] = [];
  // Areas first, then lines, points and words on top — a number is never hidden under a frame.
  const order: MarkupItem['kind'][] = ['plane', 'opening', 'route', 'dim', 'point', 'label'];
  const scale = mmPerPx(layer);
  const planes = planeFrames(layer);
  for (const kind of order) {
    for (const it of layer.items) {
      if (it.kind !== kind) continue;
      if (it.kind === 'opening') ops.push(...openingOps(it, layer, s, opts.labels));
      else if (it.kind === 'dim') ops.push(...dimensionOps(it, layer, s, opts.labels));
      else if (it.kind === 'route') ops.push(...routeOps(it, scale, planes, s, opts.labels));
      else if (it.kind === 'point') ops.push(...pointOps(it, numbers.get(it.id) ?? 0, s));
      else if (it.kind === 'plane') ops.push(...planeOps(it, layer, s, opts.labels));
      else ops.push(...labelOps(it, s));
    }
  }
  const selected = opts.selectedId ? layer.items.find((i) => i.id === opts.selectedId) : undefined;
  if (selected) ops.push(...handles(selected, s));
  // A number on a line along the photo's edge would be cut in half by the frame: its plate is
  // pulled inside the picture (the line stays where it was drawn).
  const inside = ops.map((o) => (o.op === 'plate' ? keepInside(o, layer, measure) : o));
  inside.push(...footerOps(layer, opts, measure));
  return inside;
}

function keepInside(o: Extract<DrawOp, { op: 'plate' }>, layer: MarkupLayer, measure: Measure): DrawOp {
  const w = measure(o.text, o.font) + o.font * 0.8;
  const h = o.font * 1.44;
  const cos = Math.abs(Math.cos(o.angle));
  const sin = Math.abs(Math.sin(o.angle));
  const halfX = Math.min(layer.w / 2, (w * cos + h * sin) / 2);
  const halfY = Math.min(layer.h / 2, (w * sin + h * cos) / 2);
  return {
    ...o,
    c: {
      x: Math.max(halfX, Math.min(layer.w - halfX, o.c.x)),
      y: Math.max(halfY, Math.min(layer.h - halfY, o.c.y)),
    },
  };
}

/** What a touch at `p` lands on: an end to drag, or the element itself (its number / body). */
/** `part` as a number = that corner of a route. */
export type Hit = { id: string; part: 'a' | 'b' | 'p' | 'body' | number };

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * A tap ON a segment, away from its two ends: the ends stay free for a new size that starts where
 * this one stops (a wall measured piece by piece), the rest of the line picks the line (owner,
 * 2026-12-08: «протягнув неправильно лінію і змінити не можу»).
 */
function onSegmentInterior(p: Pt, a: Pt, b: Pt, tolerance: number): boolean {
  const len = dist(a, b);
  if (len === 0) return false;
  const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len);
  if (t <= 0 || t >= 1) return false;
  const along = t * len;
  if (along < tolerance || len - along < tolerance) return false;
  return dist(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }) <= tolerance;
}

/** How far `p` is from a segment's interior, or Infinity off it — the same window as onSegmentInterior. */
function interiorDistance(p: Pt, a: Pt, b: Pt, tolerance: number): number {
  if (!onSegmentInterior(p, a, b, tolerance)) return Infinity;
  const len = dist(a, b);
  const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len);
  return dist(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
}

/**
 * Ends of the SELECTED element win (they are what the master drags), then the NEAREST element whose
 * NUMBER (or mark) is under the finger. Only the number, not the whole line: a new dimension is often
 * started right at the end of the last one («ланцюжок»), and a tap there must place, not select.
 * `tolerance` is in photo pixels — the caller converts a finger's width at the current zoom.
 */
export function hitTest(layer: MarkupLayer, p: Pt, tolerance: number, selectedId?: string | null): Hit | null {
  const sel = selectedId ? layer.items.find((i) => i.id === selectedId) : undefined;
  if (sel) {
    if (sel.kind === 'point' || sel.kind === 'label') {
      if (dist(p, sel.p) <= tolerance) return { id: sel.id, part: 'p' };
    } else if (sel.kind === 'route' || sel.kind === 'plane') {
      const i = sel.pts.findIndex((q) => dist(p, q) <= tolerance);
      if (i >= 0) return { id: sel.id, part: i };
    } else {
      if (dist(p, sel.a) <= tolerance) return { id: sel.id, part: 'a' };
      if (dist(p, sel.b) <= tolerance) return { id: sel.id, part: 'b' };
    }
  }
  // The NEAREST element under the finger, not the topmost (owner's phone check, 2026-12-09: a tap on a
  // socket picked the dimension below it — at full view a finger covers a lot of photo). Each reach is
  // measured against its own window, so a label's or a number's larger target still counts.
  let best: { id: string; d: number } | null = null;
  const consider = (id: string, d: number, reach: number) => {
    if (d > reach) return;
    const score = d / reach;
    if (!best || score < best.d) best = { id, d: score };
  };
  for (let i = layer.items.length - 1; i >= 0; i--) {
    const it = layer.items[i];
    if (it.kind === 'point' || it.kind === 'label') {
      consider(it.id, dist(p, it.p), tolerance * (it.kind === 'label' ? 2 : 1));
    } else if (it.kind === 'route') {
      consider(it.id, dist(p, pathMiddle(it.pts).p), tolerance * 1.6);
      for (let k = 1; k < it.pts.length; k++) consider(it.id, interiorDistance(p, it.pts[k - 1], it.pts[k], tolerance), tolerance);
    } else if (it.kind === 'plane') {
      // Its size plate, and its sides — not its inside: the routes and points drawn ON the wall stay
      // pickable.
      consider(it.id, dist(p, planePlateAt(it)), tolerance * 1.6);
      for (let k = 0; k < 4; k++) consider(it.id, interiorDistance(p, it.pts[k], it.pts[(k + 1) % 4], tolerance), tolerance);
    } else {
      consider(it.id, dist(p, mid(it.a, it.b)), tolerance * 1.6);
      consider(it.id, interiorDistance(p, it.a, it.b, tolerance), tolerance);
    }
  }
  const found = best as { id: string; d: number } | null;
  return found ? { id: found.id, part: 'body' } : null;
}

/**
 * What a finger pressed down on can GRAB and drag — a point, a label, an end of a dimension or an
 * opening, a corner of a route — selected or not (owner, 2026-12-09: «не можна затиснути точку чи лінію
 * і перенести її, воно просто нову точку ставить»). The selected item wins a tie; otherwise the topmost.
 * A line's middle is not a handle: it is where a tap opens the number.
 */
export function grabTest(layer: MarkupLayer, p: Pt, tolerance: number, selectedId?: string | null): Hit | null {
  const sel = hitTest(layer, p, tolerance, selectedId);
  if (sel && sel.part !== 'body') return sel;
  for (let i = layer.items.length - 1; i >= 0; i--) {
    const it = layer.items[i];
    if (it.kind === 'point' || it.kind === 'label') {
      if (dist(p, it.p) <= tolerance) return { id: it.id, part: 'p' };
    } else if (it.kind === 'route' || it.kind === 'plane') {
      const k = it.pts.findIndex((q) => dist(p, q) <= tolerance);
      if (k >= 0) return { id: it.id, part: k };
    } else {
      if (dist(p, it.a) <= tolerance) return { id: it.id, part: 'a' };
      if (dist(p, it.b) <= tolerance) return { id: it.id, part: 'b' };
    }
  }
  return null;
}

/** The nearest end / corner / point of any element but `excludeId` within `tolerance` — what a moved end
 *  snaps onto (redesign 2026-12-09). */
export function nearestEnd(layer: MarkupLayer, p: Pt, tolerance: number, excludeId: string | null): Pt | null {
  let best: Pt | null = null;
  let bestD = tolerance;
  const consider = (q: Pt) => {
    const d = dist(p, q);
    if (d <= bestD) { best = q; bestD = d; }
  };
  for (const it of layer.items) {
    if (it.id === excludeId) continue;
    if (it.kind === 'point') consider(it.p);
    else if (it.kind === 'route' || it.kind === 'plane') it.pts.forEach(consider);
    else if (it.kind === 'dim' || it.kind === 'opening') { consider(it.a); consider(it.b); }
  }
  return best;
}

/** Draw a scene on a 2D context already scaled to photo pixels. */
export function drawScene(ctx: CanvasRenderingContext2D, ops: DrawOp[]): void {
  const fontOf = (px: number, bold?: boolean) =>
    `${bold ? '700' : '600'} ${Math.round(px)}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  for (const o of ops) {
    ctx.save();
    switch (o.op) {
      case 'line':
        ctx.strokeStyle = o.color;
        ctx.lineWidth = o.width;
        ctx.lineCap = 'round';
        if (o.dash) ctx.setLineDash(o.dash);
        ctx.beginPath();
        ctx.moveTo(o.a.x, o.a.y);
        ctx.lineTo(o.b.x, o.b.y);
        ctx.stroke();
        break;
      case 'poly':
        ctx.fillStyle = o.fill;
        ctx.beginPath();
        o.pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.closePath();
        ctx.fill();
        break;
      case 'rect':
        if (o.fill) {
          ctx.fillStyle = o.fill;
          ctx.fillRect(o.x, o.y, o.w, o.h);
        }
        if (o.stroke) {
          ctx.strokeStyle = o.stroke;
          ctx.lineWidth = o.width ?? 2;
          if (o.dash) ctx.setLineDash(o.dash);
          ctx.strokeRect(o.x, o.y, o.w, o.h);
        }
        break;
      case 'circle':
        ctx.beginPath();
        ctx.arc(o.c.x, o.c.y, o.r, 0, Math.PI * 2);
        if (o.fill) {
          ctx.fillStyle = o.fill;
          ctx.fill();
        }
        if (o.stroke) {
          ctx.strokeStyle = o.stroke;
          ctx.lineWidth = o.width ?? 2;
          ctx.stroke();
        }
        break;
      case 'plate': {
        ctx.font = fontOf(o.font, true);
        const tw = ctx.measureText(o.text).width;
        const padX = o.font * 0.4;
        const padY = o.font * 0.22;
        const w = tw + padX * 2;
        const h = o.font + padY * 2;
        ctx.translate(o.c.x, o.c.y);
        ctx.rotate(o.angle);
        ctx.fillStyle = o.bg;
        ctx.beginPath();
        roundRect(ctx, -w / 2, -h / 2, w, h, o.font * 0.25);
        ctx.fill();
        if (o.border) {
          ctx.strokeStyle = o.border;
          ctx.lineWidth = Math.max(1.5, o.font * 0.08);
          ctx.stroke();
        }
        ctx.fillStyle = o.fg;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(o.text, 0, o.font * 0.04);
        break;
      }
      case 'text':
        ctx.font = fontOf(o.font, o.bold);
        ctx.fillStyle = o.color;
        ctx.textAlign = o.align;
        ctx.textBaseline = 'middle';
        ctx.fillText(o.text, o.p.x, o.p.y + o.font * 0.04);
        break;
    }
    ctx.restore();
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** The composite for the client: photo + scene, as a JPEG at the photo's own size. */
export async function renderComposite(
  image: CanvasImageSource,
  layer: MarkupLayer,
  opts: SceneOptions,
  quality = 0.86,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d unavailable');
  const measure = canvasMeasure(ctx);
  // The band's height depends on how its stamp wraps, so it is measured with the font it is drawn in.
  canvas.width = layer.w;
  canvas.height = layer.h + footerHeight(layer, opts, measure);
  ctx.drawImage(image, 0, 0, layer.w, layer.h);
  drawScene(ctx, buildScene(layer, { ...opts, selectedId: null, measure }));
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) throw new Error('composite encode failed');
  return blob;
}
