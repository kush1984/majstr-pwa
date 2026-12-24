import type { TFunction } from 'i18next';
import type { NudgeView } from '@/api/types.ts';

/**
 * The ready text of «Нагадати клієнту» (iteration-assistant-4): short, polite, in the master's voice, signed with his
 * name. No sums and no object name — the client knows his own job, and an object's name is the master's label.
 * `url` = the signing / act link when there is one; a price sent as text is reminded without a link.
 */
export function reminderText(t: TFunction, nudge: NudgeView, url: string | null, masterName: string | null): string {
  const sent = new Date(nudge.since).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' });
  let body: string;
  if (nudge.kind === 'ACT_NOT_SIGNED') {
    body = t('nudges.remind.act', { url: url ?? '' });
  } else if (nudge.kind === 'CLIENT_OWES') {
    body = t('nudges.remind.owes');
  } else if (url) {
    body = t('nudges.remind.estimateLink', { url });
  } else {
    body = t('nudges.remind.estimateText', { date: sent });
  }
  const name = masterName?.trim();
  return [t('nudges.remind.hello'), body, name ? name : null].filter(Boolean).join('\n');
}

/** «сьогодні», «учора», «20 грудня» — when the client last opened the page. */
export function viewedWhen(t: TFunction, at: string, now: Date = new Date()): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(now) - day(new Date(at))) / 86_400_000);
  if (diff <= 0) return t('nudges.viewedToday');
  if (diff === 1) return t('nudges.viewedYesterday');
  return new Date(at).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' });
}
