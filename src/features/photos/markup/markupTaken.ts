import type { MarkupLayer } from './markupModel.ts';
import { photoQuantities } from './toEstimate.ts';
import { readSurface } from './toMeasurements.ts';

/**
 * What this photo already GAVE to the estimate and to the measurements, remembered on this phone
 * (owner, 2026-12-08: «Готово» asked again every time, even after both were done). Kept as a
 * signature of what was taken: the same counts / sizes again ask nothing; a photo changed since asks
 * again. A convenience, not data — lost (another phone, cleared storage), «Що далі?» simply asks.
 */

export type TakenStep = 'estimate' | 'measurements';
type Taken = Partial<Record<TakenStep, string>>;

const STORE_KEY = 'majstr.markupTaken.v1';

/** What «В кошторис» would bring: each kind with its quantity. */
export function estimateSignature(layer: MarkupLayer): string {
  return JSON.stringify(photoQuantities(layer).map((q) => [q.key, q.qty, q.unknown]));
}

/** What «В обміри» would write, read both ways (the sheet lets him say wall or floor). */
export function measurementsSignature(layer: MarkupLayer): string {
  return JSON.stringify([readSurface(layer, 'wall'), readSurface(layer, 'floor')]);
}

const signature = (step: TakenStep, layer: MarkupLayer) =>
  step === 'estimate' ? estimateSignature(layer) : measurementsSignature(layer);

function readAll(): Record<string, Taken> {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, Taken>) : {};
  } catch {
    return {};
  }
}

export function markTaken(photoId: string, step: TakenStep, layer: MarkupLayer): void {
  try {
    const all = readAll();
    all[photoId] = { ...all[photoId], [step]: signature(step, layer) };
    localStorage.setItem(STORE_KEY, JSON.stringify(all));
  } catch {
    // Private mode / blocked storage: «Що далі?» asks next time.
  }
}

/** Which steps this photo ever gave, whatever it holds now — the photo tile's «✅» badge. */
export function takenSteps(photoId: string): TakenStep[] {
  const t = readAll()[photoId] ?? {};
  return (['estimate', 'measurements'] as const).filter((s) => t[s] !== undefined);
}

/**
 * Per step: `done` — this very content was already taken; `earlier` — something was taken from this
 * photo before, but the photo has changed since (taking again adds it all once more).
 */
export function takenState(photoId: string, layer: MarkupLayer): Record<TakenStep, { done: boolean; earlier: boolean }> {
  const t = readAll()[photoId] ?? {};
  const one = (step: TakenStep) => {
    const was = t[step];
    const done = was !== undefined && was === signature(step, layer);
    return { done, earlier: was !== undefined && !done };
  };
  return { estimate: one('estimate'), measurements: one('measurements') };
}
