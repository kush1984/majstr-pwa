import type { PurchaseMode } from './UpgradeIntentModal.tsx';

/**
 * A purchase stopped for an unverified email (iteration-warm-masters, A). The sheet asks for the email
 * BEFORE the tariffs, sends the letter and remembers here what he came to buy and where he was; once the
 * server says the email is verified, `PendingPurchaseHost` opens the same sheet again — on this device,
 * where he tapped. Kept 3 days, erased once offered. Nothing personal: a mode, a button id, an object id.
 */
export interface PendingPurchase {
  mode: PurchaseMode;
  trigger?: string;
  unlockProjectId?: string;
  /** Where he tapped — the verify page brings him back there. */
  path: string;
  savedAt: number;
}

const KEY = 'majstr.pendingPurchase';
export const PENDING_PURCHASE_TTL_MS = 3 * 24 * 60 * 60 * 1000;

type Listener = () => void;
const listeners = new Set<Listener>();

export function savePendingPurchase(p: Omit<PendingPurchase, 'savedAt'>, now = Date.now()): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...p, savedAt: now }));
  } catch {
    // Blocked storage: after verifying he taps the PRO button again — nothing breaks.
  }
  for (const l of listeners) l();
}

export function readPendingPurchase(now = Date.now()): PendingPurchase | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<PendingPurchase>;
    if (!p.mode || typeof p.path !== 'string' || typeof p.savedAt !== 'number'
        || now - p.savedAt > PENDING_PURCHASE_TTL_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return p as PendingPurchase;
  } catch {
    return null;
  }
}

export function clearPendingPurchase(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing kept, nothing to clear.
  }
  for (const l of listeners) l();
}

export function subscribePendingPurchase(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
