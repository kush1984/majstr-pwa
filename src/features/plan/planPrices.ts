import {
  TEMP_FREE_GETS_ESTIMATE_IMPORT,
  TEMP_FREE_GETS_MEASUREMENTS_AND_ECONOMY,
  TEMP_FREE_GETS_RECEIPT_IMPORT,
} from './tempFreeUnlocks.ts';

/**
 * The prices and plan limits a page may print WITHOUT asking the server (the public landing makes no API
 * call before it paints). A MIRRORED PAIR with the backend — `billing.*-price` in majstr-backend's
 * `application.yml` and the FREE/PRO limits in `PlanConfig`: change a price or a limit there, change it here
 * in the same push (CLAUDE.md, both repos).
 */
export const PLAN_PRICES = {
  proMonth: 299,
  proHalfYear: 1494,
  proYear: 2748,
  /** One object without a subscription (V214). */
  oneObject: 149,
} as const;

export const FREE_LIMITS = { objects: 2, estimatesPerObject: 3, photosPerObject: 5 } as const;
export const PRO_LIMITS = { photosPerObject: 50 } as const;

/** 1494 over 6 months → 249 a month — what the period buttons print as well. */
export function perMonth(total: number, months: number): number {
  return Math.round(total / months);
}

/**
 * What PRO adds that FREE does not have, as `landing.v2.pricing.pro.*` keys — the fixed part, then each
 * temporary FREE unlock that has been switched OFF again: with the flag off that feature is PRO's, and the
 * landing says so by itself instead of keeping a stale promise (owner, 2026-12-16).
 */
export interface FreeUnlocks {
  measurementsEconomy: boolean;
  estimateImport: boolean;
  receiptReading: boolean;
}

const CURRENT_UNLOCKS: FreeUnlocks = {
  measurementsEconomy: TEMP_FREE_GETS_MEASUREMENTS_AND_ECONOMY,
  estimateImport: TEMP_FREE_GETS_ESTIMATE_IMPORT,
  receiptReading: TEMP_FREE_GETS_RECEIPT_IMPORT,
};

export function proExtras(unlocks: FreeUnlocks = CURRENT_UNLOCKS): Array<keyof FreeUnlocks> {
  return (Object.keys(unlocks) as Array<keyof FreeUnlocks>).filter((k) => !unlocks[k]);
}
