import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Modal, ModalFooter } from '@/components/Modal.tsx';
import { Button } from '@/components/Button.tsx';
import { useMe } from '@/features/auth/useMe.ts';
import { decide, readSeen, rememberSeen } from './whatsNew.ts';
import { readCarry } from '@/lib/calcCarry.ts';
import { useCatalogNoticeOpen } from '@/features/catalog/CatalogUpdateNotice.tsx';
import type { WhatsNewItem } from './releases.ts';

/**
 * «Що нового у версії …» once after an update. Mounted on the home screen only: a master gets there past
 * «Чим займаєтесь?», and no «Що далі?» sheet opens there — so this never lands on top of onboarding.
 * A brand-new account is not told (it saw no older version); closing it in any way counts as seen.
 */
export function WhatsNewSheet() {
  const { data: me } = useMe();
  const [shown, setShown] = useState<{ items: WhatsNewItem[]; minor: boolean } | null>(null);
  const catalogNoticeOpen = useCatalogNoticeOpen();

  useEffect(() => {
    // One sheet at a time: a calculation carried from the website asks its own question on this screen, and
    // «Ваш каталог оновлено» goes first — this one follows once it is closed.
    if (!me || readCarry() || catalogNoticeOpen || shown) return;
    const decision = decide(__APP_VERSION__, readSeen(me.id), me.createdAt, Date.now());
    if (decision.kind === 'remember') rememberSeen(me.id, __APP_VERSION__);
    if (decision.kind === 'show') setShown({ items: decision.items, minor: decision.minor });
  }, [me, catalogNoticeOpen, shown]);

  if (!me || !shown) return null;

  const close = () => {
    rememberSeen(me.id, __APP_VERSION__);
    setShown(null);
  };

  return (
    <WhatsNewModal open title={['whatsNew.title', { version: __APP_VERSION__ }]} items={shown.items}
      minor={shown.minor} onClose={close} />
  );
}

/** The sheet itself — also the profile's history, with every release's points. */
export function WhatsNewModal({ open, title, items, minor = false, sections, onClose }: {
  open: boolean;
  title: [string, Record<string, string>?];
  items?: WhatsNewItem[];
  minor?: boolean;
  sections?: { version: string; items: WhatsNewItem[]; minor?: boolean }[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const look = (to: string) => {
    onClose();
    void navigate(to);
  };

  // In the profile's history a point may read shorter (`whatsNew.inHistory.<id>`): «…у Профілі, рядок «Версія
  // застосунку»» says where the history is, and the master is already in it.
  const list = (points: WhatsNewItem[], alsoMinor: boolean, inHistory = false) => (
    <>
      <ul className="space-y-3">
      {points.map(({ id, to }) => (
        <li key={id} className="flex gap-2.5 text-sm text-primary">
          <span aria-hidden="true" className="font-bold text-brand">•</span>
          <span className="min-w-0 flex-1">
            {t(inHistory ? [`whatsNew.inHistory.${id}`, `whatsNew.items.${id}`] : `whatsNew.items.${id}`)}
            {/* Nowhere to go when it is the page already open (the history lives in the profile). */}
            {to && to !== pathname && (
              <button
                type="button"
                onClick={() => look(to)}
                className="mt-1 block min-h-[44px] font-semibold text-brand"
              >
                {t('whatsNew.look')} →
              </button>
            )}
          </span>
        </li>
      ))}
      </ul>
      {alsoMinor && <p className="mt-2 text-xs text-muted">{t('whatsNew.minor')}</p>}
    </>
  );

  return (
    <Modal open={open} onClose={onClose} title={t(title[0], title[1])}>
      <div className="space-y-4">
        {items && list(items, minor)}
        {sections?.map((s) => (
          <section key={s.version}>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
              {t('whatsNew.version', { version: s.version })}
            </h3>
            {list(s.items, s.minor === true, true)}
          </section>
        ))}
      </div>
      <ModalFooter>
        <Button fullWidth onClick={onClose}>{t('whatsNew.ok')}</Button>
      </ModalFooter>
    </Modal>
  );
}
