import type { Trade } from '@/api/types.ts';
import { ROUTE_TYPES, type RouteType } from './markupModel.ts';

/**
 * Which kind of route the «Траса» tool starts on. A plumber who had to switch from «Розетки» to
 * «Холодна» on every photo would stop drawing routes: the last one he drew is kept on this phone, and
 * the very first follows his trades (a convenience — lost storage only means one more tap).
 */

const KEY = 'majstr.markup.routeType.v1';

export function startingRouteType(trades: readonly Trade[] | undefined): RouteType {
  try {
    const kept = localStorage.getItem(KEY);
    if (kept && (ROUTE_TYPES as readonly string[]).includes(kept)) return kept as RouteType;
  } catch {
    // Blocked storage: fall through to his trades.
  }
  const has = (x: Trade) => (trades ?? []).includes(x);
  return has('PLUMBING') && !has('ELECTRICAL') ? 'cold' : 'sockets';
}

export function keepRouteType(type: RouteType): void {
  try {
    localStorage.setItem(KEY, type);
  } catch {
    // Private mode: next time he picks again.
  }
}

const STRAIGHT_KEY = 'majstr.markup.straight.v1';

/** «Рівно» stays as he left it on this phone; off until he turns it on (owner, 2026-12-12). */
export function startingStraight(): boolean {
  try {
    return localStorage.getItem(STRAIGHT_KEY) === '1';
  } catch {
    return false;
  }
}

export function keepStraight(on: boolean): void {
  try {
    localStorage.setItem(STRAIGHT_KEY, on ? '1' : '0');
  } catch {
    // Private mode: off again next time.
  }
}
