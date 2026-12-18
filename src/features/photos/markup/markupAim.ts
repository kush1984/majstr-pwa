import { itemPts, planeFrames, snapAxis, type MarkupLayer, type Pt } from './markupModel.ts';

/**
 * Where the crosshair's «＋» actually lands, and what the screen shows before it does — ONE function for
 * both, so the preview never promises a spot the button then misses (owner, 2026-12-12).
 *
 * <p>In order: a route corner on a point within a finger lands ON it (a cable to a socket); otherwise the
 * spot lines up with any element already placed within a third of a finger, on each axis — the dashed
 * guides of Figma / PowerPoint, so two sockets end at one height on a slightly crooked photo; then a
 * route's leg from its last corner is levelled — strictly with «Рівно» (AutoCAD's ortho), softly within
 * 6° without it. Weak on purpose: ImageMeter warns a strong snap jumps to the wrong place.</p>
 */
export type Aim = {
  p: Pt;
  /** The route corner landed on a point. */
  onPoint: boolean;
  /** The element the spot lines up with vertically (same x) / horizontally (same y), for its guide. */
  guideX: Pt | null;
  guideY: Pt | null;
};

/** A guide catches within this share of the finger's tolerance. */
const GUIDE_SHARE = 1 / 3;

/** Everything a guide lines up with: points, route corners, the ends of sizes and openings, labels, a
 *  wall reference's corners, and the corners of the route under way. */
function anchors(layer: MarkupLayer, route: Pt[] | null): Pt[] {
  const out: Pt[] = [];
  for (const it of layer.items) out.push(...itemPts(it));
  if (route) out.push(...route);
  return out;
}

export function aim(layer: MarkupLayer, route: Pt[] | null, raw: Pt, tolerance: number,
  opts: { straight: boolean; corner: boolean }): Aim {
  if (opts.corner) {
    // The NEAREST point within a finger, not the last one placed: with two sockets side by side the
    // cable dropped onto the newer one and ran aslant past the socket right under it (owner, 2026-12-18).
    let near: Pt | null = null;
    let best = tolerance;
    for (const it of layer.items) {
      if (it.kind !== 'point') continue;
      const d = Math.hypot(it.p.x - raw.x, it.p.y - raw.y);
      if (d < best) { best = d; near = it.p; }
    }
    if (near) return { p: near, onPoint: true, guideX: null, guideY: null };
  }
  const catchPx = tolerance * GUIDE_SHARE;
  let x = raw.x;
  let y = raw.y;
  let guideX: Pt | null = null;
  let guideY: Pt | null = null;
  let bestX = catchPx;
  let bestY = catchPx;
  for (const a of anchors(layer, route)) {
    const dx = Math.abs(a.x - raw.x);
    const dy = Math.abs(a.y - raw.y);
    // Not the spot itself: a guide is about lining up with something ELSEWHERE on the photo.
    if (dx <= bestX && dy > catchPx) { bestX = dx; x = a.x; guideX = a; }
    if (dy <= bestY && dx > catchPx) { bestY = dy; y = a.y; guideY = a; }
  }
  const last = opts.corner && route?.length ? route[route.length - 1] : null;
  if (last) {
    // On a wall reference «Рівно» means level and plumb ON THE WALL, not on the screen: a wall shot at an
    // angle has its level lines slanting on the photo.
    // The wall the leg STARTS on: its end may overshoot the wall's edge by a finger and still run level.
    const wall = opts.straight ? planeFrames(layer).find((f) => f.contains(last)) : undefined;
    if (wall) {
      const l = wall.toWall(last);
      const u = wall.toWall({ x, y });
      const q = wall.toPhoto(Math.abs(u.x - l.x) >= Math.abs(u.y - l.y) ? { x: u.x, y: l.y } : { x: l.x, y: u.y });
      x = q.x;
      y = q.y;
      guideX = null;
      guideY = null;
    } else if (opts.straight) {
      if (Math.abs(x - last.x) >= Math.abs(y - last.y)) y = last.y;
      else x = last.x;
    } else {
      const s = snapAxis(last, { x, y });
      x = s.x;
      y = s.y;
    }
  }
  return {
    p: { x, y },
    onPoint: false,
    guideX: guideX && guideX.x === x ? guideX : null,
    guideY: guideY && guideY.y === y ? guideY : null,
  };
}
