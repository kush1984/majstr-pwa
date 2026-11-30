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
