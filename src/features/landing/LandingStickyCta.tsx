import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { routes } from '@/lib/config.ts';
import { stickyShown } from '@/seo/stickyCta.ts';

/**
 * The landing's sign-up bar on a phone — the same rule as the static pages (src/seo/stickyCta.ts): after the
 * first scroll, out of the way while an inline offer (`[data-cta]`) is on screen. A spacer of its height keeps
 * it off the page's last lines; `sm:hidden` keeps it off anything wider than a phone.
 */
export function LandingStickyCta() {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    let queued = false;
    const update = () => {
      queued = false;
      const inline = [...document.querySelectorAll<HTMLElement>('[data-cta]')].map((el) => el.getBoundingClientRect());
      setShown(stickyShown(window.scrollY, window.innerHeight, inline));
    };
    const schedule = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(update);
    };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    update();
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, []);

  if (!shown) return null;
  return (
    <>
      <div aria-hidden className="h-[calc(76px+env(safe-area-inset-bottom))] sm:hidden" />
      <div
        className="fixed inset-x-0 bottom-0 z-30 border-t border-landing-line bg-white px-4 pt-2.5 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] sm:hidden"
        style={{ paddingBottom: 'calc(0.625rem + env(safe-area-inset-bottom))' }}
      >
        <Link
          to={routes.register}
          data-track="sticky"
          className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-landing-amber text-base font-semibold text-white"
        >
          {t('landing.stickyCta')} <span aria-hidden>&nbsp;→</span>
        </Link>
      </div>
    </>
  );
}
