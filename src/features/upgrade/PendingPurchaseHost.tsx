import { useEffect, useState, useSyncExternalStore } from 'react';
import { useMe } from '@/features/auth/useMe.ts';
import { useEmailGate } from '@/features/email/useEmailGate.ts';
import { UpgradeIntentModal } from './UpgradeIntentModal.tsx';
import {
  clearPendingPurchase, readPendingPurchase, subscribePendingPurchase, type PendingPurchase,
} from './pendingPurchase.ts';

function subscribeVisibility(onChange: () => void): () => void {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

const isVisible = () => document.visibilityState === 'visible';

/**
 * Brings a master back to the purchase he started before verifying his email (`pendingPurchase.ts`).
 * One instance for the whole app, like `TrialOfferHost`. The letter's link usually opens in the mail
 * app's browser, so this instance learns of the verification only by asking: each time the app comes
 * back to the foreground while a purchase waits, it asks the server (`useEmailGate`), and on «yes»
 * opens the sheet as he left it.
 */
export function PendingPurchaseHost() {
  const { data: me } = useMe();
  const gate = useEmailGate();
  const visible = useSyncExternalStore(subscribeVisibility, isVisible, () => true);
  const waiting = useSyncExternalStore(subscribePendingPurchase, () => readPendingPurchase() != null, () => false);
  const [offer, setOffer] = useState<PendingPurchase | null>(null);

  useEffect(() => {
    if (!me || !waiting || !visible || offer) return;
    let cancelled = false;
    void gate().then((verified) => {
      if (cancelled || !verified) return;
      const pending = readPendingPurchase();
      clearPendingPurchase();
      if (pending) setOffer(pending);
    });
    return () => { cancelled = true; };
  }, [me, waiting, visible, offer, gate]);

  if (!offer) return null;
  return (
    <UpgradeIntentModal
      open
      onClose={() => setOffer(null)}
      mode={offer.mode}
      trigger={offer.trigger}
      unlockProjectId={offer.unlockProjectId}
    />
  );
}
