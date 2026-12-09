/**
 * Lines added to an estimate from ANOTHER screen (photo markup's «В кошторис»), handed to the estimate
 * so it paints them green the way it paints its own adds (owner, 2026-12-09: «додана позиція з розмітки
 * не підсвічується зеленим»). Session-only: a hint for the next visit, not data.
 */
const KEY = 'majstr.pendingHighlight.v1';

export function handOffHighlight(estimateId: string, ids: string[]): void {
  try {
    const raw = sessionStorage.getItem(KEY);
    const all = (raw ? JSON.parse(raw) : {}) as Record<string, string[]>;
    all[estimateId] = [...(all[estimateId] ?? []), ...ids];
    sessionStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Blocked storage: no highlight, nothing else lost.
  }
}

/** The ids handed to this estimate, taken once. */
export function takeHighlight(estimateId: string): string[] {
  try {
    const raw = sessionStorage.getItem(KEY);
    const all = (raw ? JSON.parse(raw) : {}) as Record<string, string[]>;
    const ids = all[estimateId] ?? [];
    if (ids.length) {
      delete all[estimateId];
      sessionStorage.setItem(KEY, JSON.stringify(all));
    }
    return ids;
  } catch {
    return [];
  }
}
