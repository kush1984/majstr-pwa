import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/Modal.tsx';
import { Button } from '@/components/Button.tsx';
import { upgradeApi } from '@/api/upgrade.ts';
import { toast } from '@/hooks/useToast.ts';

const POINTS = [
  { icon: '📐', key: 'project' },
  { icon: '🗺️', key: 'plan' },
  { icon: '🧠', key: 'ai' },
  { icon: '📊', key: 'review' },
] as const;

/**
 * «PRO+ — готуємо» (iteration-assistant-5): not a plan and nothing to pay — what is coming, «Хочу першим
 * спробувати» (an upgrade click, trigger PRO_PLUS) and an optional «Що б ти хотів у PRO+?». No price is named, and PRO+
 * appears nowhere outside the app until it exists («копія — це обіцянка»).
 */
export function ProPlusSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const [asked, setAsked] = useState(false);
  const [wish, setWish] = useState('');

  const close = () => {
    setAsked(false);
    setWish('');
    onClose();
  };

  const want = () => {
    void upgradeApi.click('PRO_PLUS');
    setAsked(true);
  };

  const send = () => {
    if (wish.trim()) void upgradeApi.interest(wish.trim(), 'PRO_PLUS');
    toast.success(t('proPlus.thanks'));
    close();
  };

  return (
    <Modal open={open} onClose={close} title={t('proPlus.title')}>
      {!asked ? (
        <>
          <p className="mb-3 text-sm leading-snug text-secondary">{t('proPlus.lead')}</p>
          <ul className="mb-4 space-y-2.5">
            {POINTS.map((p) => (
              <li key={p.key} className="flex gap-3">
                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-brand-soft text-base" aria-hidden="true">
                  {p.icon}
                </span>
                <span>
                  <span className="block text-sm font-bold text-primary">{t(`proPlus.${p.key}.title`)}</span>
                  <span className="block text-xs leading-snug text-muted">{t(`proPlus.${p.key}.text`)}</span>
                </span>
              </li>
            ))}
          </ul>
          <Button fullWidth className="py-3.5 text-base" onClick={want}>{t('proPlus.want')}</Button>
        </>
      ) : (
        <>
          <p className="mb-2 text-sm font-semibold text-primary">{t('proPlus.recorded')}</p>
          <label className="block">
            <span className="mb-1 block text-sm text-secondary">{t('proPlus.wishLabel')}</span>
            <textarea
              value={wish}
              onChange={(e) => setWish(e.target.value.slice(0, 1000))}
              rows={3}
              placeholder={t('proPlus.wishPlaceholder')}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-base text-gray-900 placeholder:text-gray-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
            />
          </label>
          <Button fullWidth className="mt-3 py-3 text-base" onClick={send}>
            {wish.trim() ? t('proPlus.send') : t('proPlus.done')}
          </Button>
        </>
      )}
      <p className="mt-2 text-center text-xs text-muted">{t('proPlus.note')}</p>
    </Modal>
  );
}
