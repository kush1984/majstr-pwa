/**
 * Product events for Google Tag Manager (iteration-gtm-events). GA4 and Google Ads read them from
 * the container; the names and the three purchase keys are a contract with the GTM workspace — do
 * not rename them.
 *
 * <p>The boundary is the PostHog rule's: nothing personal reaches the dataLayer — no email, name,
 * phone, user id, object or estimate name or id, no price but a purchase's own amount. And only what
 * the SERVER confirmed: a registration it answered, an estimate it counted, a payment it settled.</p>
 *
 * <p>`window.dataLayer` exists only where `public/gtm-init.js` made it — majstr.pro. Dev, previews
 * and the Playwright suites have none, so every push there is a no-op. A push never throws.</p>
 */
export type GtmEvent =
  | { event: 'sign_up'; method: 'email' | 'google' | 'telegram' }
  | { event: 'first_estimate' }
  | { event: 'estimate_sent' }
  | { event: 'purchase'; value: number; currency: 'UAH'; transaction_id: string };

type GtmName = GtmEvent['event'];
type ParamsOf<N extends GtmName> = Omit<Extract<GtmEvent, { event: N }>, 'event'>;

interface WithDataLayer {
  dataLayer?: unknown[];
}

export function pushEvent<N extends GtmName>(
  name: N,
  ...params: keyof ParamsOf<N> extends never ? [] : [ParamsOf<N>]
): void {
  try {
    const layer = (window as WithDataLayer).dataLayer;
    if (!Array.isArray(layer)) return;
    layer.push({ event: name, ...(params[0] ?? {}), ...(isInternal() ? { traffic_type: 'internal' } : {}) });
  } catch {
    // Analytics never breaks the app.
  }
}

/** The owner's own devices (`/?internal=1`, set by public/gtm-init.js): every push says so. */
export function isInternal(): boolean {
  try {
    return localStorage.getItem('majstr.internal') === '1';
  } catch {
    return false;
  }
}

/**
 * Once per key on this device: the second guard behind server truth (a reload, a double tap, a
 * replayed offline op). True the first time — the caller pushes then; storage that throws (private
 * mode) answers true once per page instead of never.
 */
const memory = new Set<string>();

export function firstTime(key: string): boolean {
  const k = `majstr.gtm.${key}`;
  if (memory.has(k)) return false;
  memory.add(k);
  try {
    if (localStorage.getItem(k) !== null) return false;
    localStorage.setItem(k, '1');
  } catch {
    // No storage: the in-memory set is all the guard there is.
  }
  return true;
}

/** Test seam: forget the in-memory half of the latch. */
export function resetGtmLatchForTests(): void {
  memory.clear();
}
