import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { assistantApi } from '@/api/assistant.ts';
import { ASSISTANT_SUMMARY_KEY } from './assistantKeys.ts';
import { routes } from '@/lib/config.ts';
import { formatMoney } from '@/lib/format.ts';
import { useInboxCount } from '@/features/inbox/useInbox.ts';
import { useMe } from '@/features/auth/useMe.ts';
import { exampleKind } from './exampleKind.ts';

/** «Грудень», «December» — the month on its own, capitalised. */
export function monthName(date: Date, language: string): string {
  const name = new Intl.DateTimeFormat(language.startsWith('en') ? 'en' : 'uk', { month: 'long' }).format(date);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * «Помічник» on the home screen (2026-12-24): what it is for in five seconds — two buttons, each with one example
 * line: «🎤 Порахувати ціну» (a new run) and «🎤 Записати» («Вхідні» with the microphone on; the number waiting there
 * on the button). Under them, once a price went to a client this month, the month in one line.
 */
export function AssistantHomeCard() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const inbox = useInboxCount();
  const me = useMe();
  const waiting = inbox.data ?? 0;
  const summary = useQuery({ queryKey: ASSISTANT_SUMMARY_KEY, queryFn: () => assistantApi.summary(), staleTime: 60_000 });
  const month = summary.data;

  return (
    <section className="mb-4 rounded-card border border-border bg-surface p-2.5" aria-label={t('assistant.home.label')}>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => void navigate(routes.assistant)}
          className="flex min-h-[84px] flex-col items-start justify-between rounded-xl bg-brand px-3 py-2.5 text-left text-white shadow-cta"
        >
          <span className="text-[15px] font-bold leading-tight">🎤 {t('assistant.home.price')}</span>
          <span className="mt-1 text-xs leading-snug text-white/80">{t(`assistant.home.priceExample.${exampleKind(me.data?.trades)}`)}</span>
        </button>
        <button
          type="button"
          onClick={() => void navigate(`${routes.inbox}?mic=1`)}
          className="relative flex min-h-[84px] flex-col items-start justify-between rounded-xl bg-surface-sunken px-3 py-2.5 text-left"
        >
          <span className="flex items-center gap-1.5 text-[15px] font-bold leading-tight text-primary">
            🎤 {t('assistant.home.note')}
            {waiting > 0 && (
              <span className="rounded-full bg-brand px-1.5 py-0.5 text-[11px] font-bold leading-none text-white"
                aria-label={t('assistant.home.waiting', { count: waiting })}>{waiting}</span>
            )}
          </span>
          <span className="mt-1 text-xs leading-snug text-muted">{t('assistant.home.noteExample')}</span>
        </button>
      </div>
      {month && month.monthSent >= 1 && (
        <p className="mt-2 px-1 text-xs text-secondary">
          {month.monthAdded > 0
            ? t('assistant.home.monthAdded', {
              month: monthName(new Date(), i18n.language), count: month.monthSent, sum: formatMoney(month.monthAdded),
            })
            : t('assistant.home.month', { month: monthName(new Date(), i18n.language), count: month.monthSent })}
        </p>
      )}
    </section>
  );
}
