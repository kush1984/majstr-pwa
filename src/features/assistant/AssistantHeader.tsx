import { useTranslation } from 'react-i18next';

/** Back, a small line naming the object, the step's title — the same top on every assistant screen. */
export function AssistantHeader({ kicker, title, onBack }: { kicker?: string | null; title: string; onBack?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="mb-4 flex items-center gap-3">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label={t('common.back')}
          className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-surface-sunken text-lg text-primary"
        >
          ←
        </button>
      )}
      <div className="min-w-0">
        {kicker && <p className="truncate text-xs text-muted">{kicker}</p>}
        <h1 className="text-xl font-extrabold tracking-tight text-primary">{title}</h1>
      </div>
    </div>
  );
}
