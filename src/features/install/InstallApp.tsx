import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/Modal.tsx';
import { Button } from '@/components/Button.tsx';
import { toast } from '@/hooks/useToast.ts';
import { track } from '@/lib/posthog.ts';
import { useMe } from '@/features/auth/useMe.ts';
import { usePlanLimits } from '@/features/plan/usePlanLimits.ts';
import {
  detectPlatform,
  promptInstall,
  reportIconInstall,
  useInstallState,
  type InstallPlatform,
} from './installState.ts';

/** How many steps each platform's guide has (`install.steps.<platform>.<n>`). */
const STEPS: Record<InstallPlatform, number> = {
  ios: 3,
  'ios-inapp': 2,
  'mac-safari': 2,
  android: 3,
  desktop: 3,
  'desktop-firefox': 2,
};
/** The guides «Інший пристрій?» offers — one per kind of device, the in-app and Firefox cases left out. */
const OTHERS: InstallPlatform[] = ['ios', 'android', 'desktop', 'mac-safari'];
/** Platforms whose guide ends with «open majstr.pro elsewhere» — they get a copy-the-link button. */
const NEEDS_LINK: InstallPlatform[] = ['ios-inapp', 'desktop-firefox'];

const SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;
const SNOOZED = (userId: string) => `majstr.installCardSnoozedAt.${userId}`;

function snoozed(userId: string): boolean {
  try {
    const at = Number(localStorage.getItem(SNOOZED(userId)));
    return Number.isFinite(at) && at > 0 && Date.now() - at < SNOOZE_MS;
  } catch {
    return false;
  }
}

export function isPhone(platform: InstallPlatform): boolean {
  return platform === 'ios' || platform === 'ios-inapp' || platform === 'android';
}

/**
 * The one door both places use: on a browser that offers its own dialog a tap IS the install (owner,
 * 2026-12-18: «якщо можна кнопкою зразу — без інструкцій»); elsewhere it opens the few steps for THIS
 * device. Nothing at all once the app is installed here.
 */
export function useInstallApp(from: 'card' | 'profile') {
  const { t } = useTranslation();
  const { canPrompt, installed } = useInstallState();
  const [open, setOpen] = useState(false);
  const platform = detectPlatform();

  const start = () => {
    track('app_install_tap', { from, way: canPrompt ? 'prompt' : 'guide', platform });
    if (!canPrompt) {
      setOpen(true);
      return;
    }
    void promptInstall().then((accepted) => {
      if (accepted) toast.success(t('install.done'));
    });
  };

  return {
    visible: !installed,
    canPrompt,
    platform,
    start,
    sheet: <InstallAppSheet open={open} onClose={() => setOpen(false)} platform={platform} />,
  };
}

/** Steps for the device in hand; «Інший пристрій?» when he is helping someone else. */
export function InstallAppSheet({ open, onClose, platform }: { open: boolean; onClose: () => void; platform: InstallPlatform }) {
  const { t } = useTranslation();
  const [shown, setShown] = useState<InstallPlatform>(platform);
  const [others, setOthers] = useState(false);

  useEffect(() => {
    if (open) {
      setShown(platform);
      setOthers(false);
    }
  }, [open, platform]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText('https://majstr.pro');
      toast.success(t('install.linkCopied'));
    } catch {
      toast.info('https://majstr.pro');
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={t('install.sheetTitle')} mask={false}>
      <div className="space-y-4">
        <p className="text-sm text-secondary">{t('install.why')}</p>
        {others && (
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('install.otherDevice')}>
            {OTHERS.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={shown === p}
                onClick={() => setShown(p)}
                className={
                  'min-h-[40px] rounded-full border px-3 text-sm font-semibold ' +
                  (shown === p ? 'border-brand bg-brand-soft text-brand' : 'border-border text-secondary')
                }
              >
                {t(`install.device.${p}`)}
              </button>
            ))}
          </div>
        )}
        <ol className="space-y-3">
          {Array.from({ length: STEPS[shown] }, (_, i) => (
            <li key={i} className="flex gap-3">
              <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-bold text-brand">
                {i + 1}
              </span>
              <span className="pt-0.5 text-[15px] leading-snug text-primary">{t(`install.steps.${shown}.${i + 1}`)}</span>
            </li>
          ))}
        </ol>
        {NEEDS_LINK.includes(shown) && (
          <Button fullWidth variant="secondary" onClick={() => void copyLink()}>
            {t('install.copyLink')}
          </Button>
        )}
        {!others && (
          <button type="button" onClick={() => setOthers(true)} className="min-h-[40px] text-sm font-semibold text-brand">
            {t('install.otherDevice')}
          </button>
        )}
      </div>
    </Modal>
  );
}

/**
 * Whether the home card may show: not installed here, he has made an estimate (he knows he wants the app
 * by then — not on day one), not snoozed. Read by DashboardPage to keep one card at a time.
 */
export function useInstallCardVisible(): boolean {
  const { data: me } = useMe();
  const limits = usePlanLimits();
  const { installed } = useInstallState();
  useEffect(() => {
    // The icon start-up install is told to PostHog here, where consent has been read.
    reportIconInstall();
  }, []);
  if (!me || installed) return false;
  if ((limits.data?.estimatesCreated ?? 0) < 1) return false;
  return !snoozed(me.id);
}

export function InstallAppCard() {
  const { t } = useTranslation();
  const { data: me } = useMe();
  const install = useInstallApp('card');
  const [hidden, setHidden] = useState(false);
  if (!me || hidden || !install.visible) return null;

  const onLater = () => {
    try {
      localStorage.setItem(SNOOZED(me.id), String(Date.now()));
    } catch {
      // Blocked storage: hidden for this visit only.
    }
    setHidden(true);
  };
  const phone = isPhone(install.platform);

  return (
    <section className="mb-5 rounded-card border border-border bg-surface p-4" aria-labelledby="install-card-title">
      <div className="flex items-start justify-between gap-3">
        <h2 id="install-card-title" className="text-[15px] font-bold text-primary">
          {t(phone ? 'install.cardTitlePhone' : 'install.cardTitleComputer')}
        </h2>
        <button type="button" onClick={onLater} className="-mr-1 -mt-1 min-h-[36px] px-1 text-sm font-semibold text-muted">
          {t('install.notNow')}
        </button>
      </div>
      <p className="mt-0.5 text-sm text-muted">{t('install.cardText')}</p>
      <Button className="mt-3 w-full sm:w-auto sm:px-8" onClick={install.start}>
        {t(install.canPrompt ? 'install.installNow' : 'install.howTo')}
      </Button>
      {install.sheet}
    </section>
  );
}
