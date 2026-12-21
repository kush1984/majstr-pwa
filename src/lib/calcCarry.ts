import type { Trade } from '@/api/types.ts';

/**
 * «Зробити кошторис для клієнта» on a public calculator page carries the calculation through sign-up
 * (iteration-public-pages): the page stores what it sent to `/api/public/materials/calc` here, and after
 * registration the app turns it into the first object (`POST /api/projects/from-calculator`). Kept in THIS
 * browser only — nothing reaches the server before sign-up — for 24 hours, erased once used, and it
 * survives the Google sign-in (same origin, localStorage).
 */
export type PublicCalculator = 'TILE' | 'DRYWALL' | 'PLASTER' | 'SCREED' | 'CONCRETE' | 'GAS_BLOCK';

export interface CalcCarry {
  calculator: PublicCalculator;
  inputs: Record<string, unknown>;
  savedAt: number;
  /** The object's client id, minted once — a create that is retried lands on the same object. */
  objectId: string;
}

const KEY = 'majstr.calcCarry';
export const CARRY_TTL_MS = 24 * 60 * 60 * 1000;

export function saveCarry(calculator: PublicCalculator, inputs: Record<string, unknown>, now = Date.now()): void {
  try {
    const carry: CalcCarry = { calculator, inputs, savedAt: now, objectId: crypto.randomUUID() };
    localStorage.setItem(KEY, JSON.stringify(carry));
  } catch {
    // Blocked storage: he still lands on sign-up, only without the calculation — nothing breaks.
  }
}

/** The carried calculation, or null when there is none, it is older than 24 h, or unreadable. */
export function readCarry(now = Date.now()): CalcCarry | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const carry = JSON.parse(raw) as Partial<CalcCarry>;
    if (!carry.calculator || !carry.inputs || typeof carry.savedAt !== 'number' || !carry.objectId
        || now - carry.savedAt > CARRY_TTL_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return carry as CalcCarry;
  } catch {
    return null;
  }
}

export function clearCarry(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing kept, nothing to clear.
  }
}

/**
 * The trade «Чим займаєтесь?» ticks for him: the one whose catalog holds the calculator's main position
 * (a gypsum plaster is the painter's, a cement-lime one the tiler's — as the library files them).
 */
export function carryTrade(carry: CalcCarry | null): Trade | null {
  if (!carry) return null;
  switch (carry.calculator) {
    case 'TILE': return 'TILING';
    case 'DRYWALL': return 'DRYWALL';
    case 'SCREED': return 'FLOORING';
    case 'PLASTER': return carry.inputs.plaster === 'CEMENT_LIME' ? 'TILING' : 'PAINTER';
    case 'CONCRETE':
    case 'GAS_BLOCK': return 'BUILDER';
  }
}
