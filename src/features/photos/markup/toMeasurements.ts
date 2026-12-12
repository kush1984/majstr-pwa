import type { MeasurementItemRequest } from '@/api/types.ts';
import { biggestPlane, type MarkupLayer } from './markupModel.ts';

/**
 * «В обміри» (photo-markup step 3, owner 2026-12-07) — the sizes typed on a photo become ONE surface
 * of the object's measurements, the same SURFACE element the «Заміри» tab and the tile layout write.
 * PURE: the sheet shows what this reads, lets him change it, and saves `surfaceRequest`.
 *
 * <p>Two readings, and he says which the photo is — never guessed silently:</p>
 * <ul>
 *   <li><b>Стіна</b> — a wall shot head-on: its width is the horizontal dimensions SUMMED (a wall is
 *   often measured piece by piece, «Наступний»), its height the longest vertical one, minus the
 *   openings drawn on it;</li>
 *   <li><b>Підлога</b> — a plan, or a floor: the longest horizontal × the longest vertical.</li>
 * </ul>
 * Every figure is the master's own typed (or the tape's) millimetres — a length read off the photo's
 * scale (a route's «≈») never becomes a measurement. A wall reference («Еталон стіни») counts: its width
 * × height are typed too, and a wall with no size of its own in a direction takes the biggest
 * reference's (2026-12-12) — shown in the sheet, his to change.
 */

export type SurfaceKind = 'wall' | 'floor';

export type OpeningDraft = { id: string; w: number; h: number; n: number };

export type SurfaceDraft = {
  /** Width (wall) / length (floor), mm; null = nothing typed in that direction. */
  a: number | null;
  /** Height (wall) / width (floor), mm. */
  b: number | null;
  /** Openings with both sides typed — on a wall only. */
  openings: OpeningDraft[];
};

/** A dimension is horizontal when it runs more across than up — the editor snaps most to an axis. */
function sides(layer: MarkupLayer): { across: number[]; up: number[] } {
  const across: number[] = [];
  const up: number[] = [];
  for (const it of layer.items) {
    if (it.kind !== 'dim' || it.mm === null) continue;
    const dx = Math.abs(it.b.x - it.a.x);
    const dy = Math.abs(it.b.y - it.a.y);
    (dx >= dy ? across : up).push(it.mm);
  }
  return { across, up };
}

const longest = (xs: number[]) => (xs.length ? Math.max(...xs) : null);

export function readSurface(layer: MarkupLayer, kind: SurfaceKind): SurfaceDraft {
  const { across, up } = sides(layer);
  if (kind === 'floor') return { a: longest(across), b: longest(up), openings: [] };
  const openings: OpeningDraft[] = [];
  for (const it of layer.items) {
    if (it.kind === 'opening' && it.widthMm !== null && it.heightMm !== null) {
      openings.push({ id: it.id, w: it.widthMm, h: it.heightMm, n: it.count });
    }
  }
  const plane = biggestPlane(layer);
  const a = across.length ? across.reduce((s, x) => s + x, 0) : plane?.widthMm ?? null;
  return { a, b: longest(up) ?? plane?.heightMm ?? null, openings };
}

/** What the photo most likely is: anything drawn as an opening, or a height, says a wall. */
export function guessKind(layer: MarkupLayer): SurfaceKind {
  const { across, up } = sides(layer);
  if (layer.items.some((i) => i.kind === 'opening' || i.kind === 'plane')) return 'wall';
  // Two or more lengths each way and no opening reads as a plan.
  return across.length >= 2 && up.length >= 2 ? 'floor' : 'wall';
}

/** m² to 0,01, openings off — the server recomputes the same from the payload. */
export function areaM2(a: number, b: number, openings: OpeningDraft[]): number {
  const gross = a * b;
  const holes = openings.reduce((s, o) => s + o.w * o.h * o.n, 0);
  return Math.max(0, Math.round((gross - holes) / 10_000) / 100);
}

/** The element as the measurements API takes it — the tile layout's shape exactly (`unit: 'MM'`). */
export function surfaceRequest(name: string, a: number, b: number, openings: OpeningDraft[]): MeasurementItemRequest {
  return {
    name,
    type: 'SURFACE',
    payload: {
      unit: 'MM',
      segments: [{ shape: 'rect', mode: 'd', values: { a, b } }],
      openings: openings.map((o) => ({ w: o.w, h: o.h, n: o.n })),
    },
  };
}
