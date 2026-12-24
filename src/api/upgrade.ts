import { api } from './client.ts';

/**
 * PRO upgrade-intent tracking: which PRO button a master tapped. `click` is best-effort — it must
 * never surface an error to the master (the CTA still opens the purchase sheet). The admin joins these
 * clicks to monobank invoices and payments («PRO і оплати»).
 */
export const upgradeApi = {
  click(trigger: string): Promise<void> {
    return api
      .post('/api/upgrade/click', { trigger })
      .then(() => undefined)
      .catch(() => undefined);
  },
  /** The painted-door «що б ти хотів?» text; `trigger` = the door (PRO_PLUS). Best-effort like `click`. */
  interest(reason: string | null, trigger?: string): Promise<void> {
    return api
      .post('/api/upgrade/interest', { reason, trigger: trigger ?? null })
      .then(() => undefined)
      .catch(() => undefined);
  },
};
