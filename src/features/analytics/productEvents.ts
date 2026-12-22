import type { QueryClient } from '@tanstack/react-query';
import type { PaymentStatus, PlanLimits, UserResponse } from '@/api/types.ts';
import { ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import { PLAN_LIMITS_KEY } from '@/features/plan/usePlanLimits.ts';
import { firstTime, pushEvent } from '@/lib/gtm.ts';

/**
 * WHEN each GTM product event fires (iteration-gtm-events) — `gtm.ts` is how. Each reads server
 * truth first, and a per-account latch on this device second. The latch keys hold the account id
 * on the DEVICE only; the dataLayer never sees it.
 */

/** A registration the server answered: once per account. */
export function signedUp(userId: string, method: 'email' | 'google' | 'telegram'): void {
  if (firstTime(`sign_up.${userId}`)) pushEvent('sign_up', { method });
}

/**
 * He created an estimate (the server answered, or — offline — the moment he acted). His first one
 * when the server's count of estimates on his objects read 0; the cache is bumped at once, so a
 * second create before the next read is not a first. Limits not loaded = not known = nothing.
 */
export function estimateCreated(qc: QueryClient): void {
  const limits = qc.getQueryData<PlanLimits>(PLAN_LIMITS_KEY);
  const me = qc.getQueryData<UserResponse>(ME_QUERY_KEY);
  if (!limits || limits.estimatesCreated === undefined || !me) return;
  const before = limits.estimatesCreated;
  qc.setQueryData<PlanLimits>(PLAN_LIMITS_KEY, { ...limits, estimatesCreated: before + 1 });
  if (before === 0 && firstTime(`first_estimate.${me.id}`)) pushEvent('first_estimate');
}

/** A link left the app — every time, alongside PostHog's `estimate_shared`. */
export function estimateSent(): void {
  pushEvent('estimate_sent');
}

/** A payment the server settled: once per payment id, whatever reloads the return page. */
export function purchased(payment: PaymentStatus): void {
  if (!payment.paid || payment.currency !== 'UAH') return;
  if (!firstTime(`purchase.${payment.id}`)) return;
  pushEvent('purchase', { value: Number(payment.amount), currency: 'UAH', transaction_id: payment.id });
}
