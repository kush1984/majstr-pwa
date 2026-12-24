import { useSyncExternalStore } from 'react';

/**
 * The height of a screen's sticky bottom action bar («Помічник»'s «Далі», «Надіслати»…), so a toast on a phone is
 * shown ABOVE it, never over the button (owner, 2026-12-24). 0 = no bar on screen.
 */
let height = 0;
const listeners = new Set<() => void>();

export function setBottomBarHeight(px: number): void {
  const next = Math.max(0, Math.round(px));
  if (next === height) return;
  height = next;
  for (const l of listeners) l();
}

export function useBottomBarHeight(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => height,
    () => 0,
  );
}
