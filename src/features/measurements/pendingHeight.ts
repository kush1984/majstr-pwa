import type { MeasurementItem, SurfacePayload } from '@/api/types.ts';

/**
 * A wall the sketch gave a length but no height (owner, 2026-11-30): one «rect» plane with its
 * length `a` and no `b`. It is kept — the master types one height for the room, or leaves it and
 * fills it in later — instead of being dropped or blocking the whole sketch.
 */
export function missingHeight(item: Pick<MeasurementItem, 'type' | 'payload'>): boolean {
  if (item.type !== 'SURFACE') return false;
  const segments = (item.payload as SurfacePayload | undefined)?.segments ?? [];
  if (segments.length !== 1) return false;
  const seg = segments[0];
  if (seg.shape !== 'rect') return false;
  const values = seg.values ?? {};
  return (values.a ?? 0) > 0 && !((values.b ?? 0) > 0);
}

/** The same wall with its height `b` filled in (in the sheet's unit, like `a`). */
export function withHeight(payload: SurfacePayload, height: number): SurfacePayload {
  return {
    ...payload,
    segments: payload.segments.map((s) => (s.shape === 'rect' ? { ...s, values: { ...(s.values ?? {}), b: height } } : s)),
  };
}

/** A saved element still waiting for a size (result 0): shown as «впишіть розміри», picked by no line. */
export function isToMeasure(item: Pick<MeasurementItem, 'result'>): boolean {
  return !(item.result > 0);
}

/**
 * A floor or ceiling the sketch gave as a walked contour that the system could not turn into an area
 * — it does not close, or a side was unread (owner's lesson sketch, 2026-11-30: the sheet's own sides
 * disagree by 0,4 m). Saved as it is, «to measure»: the master opens it in «Заміри», sees by how much
 * it misses, and fixes the side — instead of the whole sketch being held back by one room.
 */
export function isOpenContour(item: Pick<MeasurementItem, 'type' | 'payload'>): boolean {
  if (item.type !== 'SURFACE') return false;
  const segments = (item.payload as SurfacePayload | undefined)?.segments ?? [];
  return segments.length === 1 && segments[0].shape === 'poly';
}

/**
 * A wall the sketch gave only one of its two sizes (its length but no height, or — a side the walk
 * could not give — a height but no length): saved as it is, «впишіть розміри».
 */
export function isPartialRect(item: Pick<MeasurementItem, 'type' | 'payload'>): boolean {
  if (item.type !== 'SURFACE') return false;
  const segments = (item.payload as SurfacePayload | undefined)?.segments ?? [];
  if (segments.length !== 1 || segments[0].shape !== 'rect') return false;
  const v = segments[0].values ?? {};
  return ((v.a ?? 0) > 0) !== ((v.b ?? 0) > 0);
}

