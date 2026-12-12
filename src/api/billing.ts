import { api } from './client.ts';
import type { BillingPeriod, PaymentStatus, ReferralStatsResponse, UserResponse } from './types.ts';

export interface CheckoutResponse {
  /** monobank hosted payment page to redirect to (or the dev return URL when the
   *  backend runs in dev-simulation without a merchant token). */
  pageUrl: string;
}

/** PRO subscription billing (monobank acquiring). */
export const billingApi = {
  /**
   * Start a PRO checkout. `period` picks the tariff (the server owns the amount —
   * the client never sends a price); `autoRenew` opts into card tokenization +
   * auto-renewal (recharged for the same period).
   */
  checkout(period: BillingPeriod, autoRenew: boolean): Promise<CheckoutResponse> {
    return api
      .post<CheckoutResponse>('/api/billing/checkout', { period, autoRenew })
      .then((r) => r.data);
  },

  /**
   * Buy ONE object without a subscription (V214). The server owns the price; the webhook adds an
   * object credit, and the payer comes back to the return page with `?for=object`. With `unlock` (a
   * view-only object of his, iteration-read-only-objects) the server checks it first and the return
   * URL carries `&unlock=<id>`, where the credit is spent on that object.
   */
  checkoutObject(unlock?: string): Promise<CheckoutResponse> {
    return api
      .post<CheckoutResponse>('/api/billing/checkout-object', undefined, unlock ? { params: { unlock } } : undefined)
      .then((r) => r.data);
  },

  /**
   * Activate the one-time self-serve PRO trial (FREE only, no card); its length is the server's
   * `trialDays` (`/api/plan/limits`).
   * Returns the updated profile; the caller refreshes `me`. 409 TRIAL_UNAVAILABLE
   * if already used or not on FREE.
   */
  startTrial(): Promise<UserResponse> {
    return api.post<UserResponse>('/api/billing/trial').then((r) => r.data);
  },

  /**
   * One of his payments — the return page's `p=` (iteration-gtm-events): reports the purchase once it is
   * paid. Someone else's id is 404.
   */
  payment(id: string): Promise<PaymentStatus> {
    return api.get<PaymentStatus>(`/api/billing/payments/${encodeURIComponent(id)}`).then((r) => r.data);
  },

  /** Master→master referral stats for the "Запроси майстра" profile panel. */
  referralStats(): Promise<ReferralStatsResponse> {
    return api.get<ReferralStatsResponse>('/api/referrals/me').then((r) => r.data);
  },
};
