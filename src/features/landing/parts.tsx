import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { routes } from '@/lib/config.ts';
import { config } from '@/lib/config.ts';
import type { PublicAppReview, PublicAppReviewSummary } from '@/api/types.ts';
import { TRADE_PAGES } from '@/seo/tradePages.ts';

/**
 * What both landings share (LandingPage.tsx switches between them by `LANDING_V2`): the nav, the phone
 * frame, the «Як це працює» loop, «Для кого», the reviews, the FAQ, the footer and the drawn icons. When
 * the old landing goes, only LandingPage.tsx's own sections go with it.
 */

/** The screens, all 390 × 844 at 3× (1170 × 2532). */
export const SHOT = { w: 1170, h: 2532 };

export const CTA_CLASS =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-landing-amber px-6 py-3.5 text-base font-semibold text-white shadow-[0_8px_20px_-8px_rgba(224,108,0,0.6)] transition hover:-translate-y-px hover:bg-landing-amber-deep';

function Wordmark({ light = false }: { light?: boolean }) {
  return (
    <span
      className={
        'flex items-center gap-2 text-xl font-extrabold tracking-tight ' +
        (light ? 'text-white' : 'text-landing-ink')
      }
    >
      <span
        className={
          'grid h-8 w-8 place-items-center rounded-lg text-[17px] font-extrabold ' +
          (light ? 'bg-white text-landing-amber' : 'bg-landing-amber text-white')
        }
        aria-hidden
      >
        M
      </span>
      Majstr.pro
    </span>
  );
}

export function LandingNav({ links }: { links: Array<{ href: string; label: string }> }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <nav className="sticky top-0 z-50 border-b border-landing-line/60 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-[1160px] items-center justify-between gap-4 px-4 sm:px-6">
        <Wordmark />
        <div className="hidden items-center gap-8 text-sm font-medium text-landing-muted lg:flex">
          {links.map((l) => (
            <a key={l.href} href={l.href} className="hover:text-landing-ink">
              {l.label}
            </a>
          ))}
        </div>
        <div className="flex items-center gap-2 sm:gap-4">
          {/* «Увійти» is always on screen: masters open the landing to get INTO their account too. */}
          <Link
            to={routes.login}
            className="rounded-lg px-3 py-2 text-sm font-semibold text-landing-ink hover:text-landing-amber-deep"
          >
            {t('landing.navSignIn')}
          </Link>
          {/* data-track names the three «/register» buttons apart in the admin's click report. */}
          <Link
            to={routes.register}
            data-track="nav:register"
            className={CTA_CLASS + ' hidden !px-5 !py-2.5 !text-sm lg:inline-flex'}
          >
            {t('landing.ctaTry')}
          </Link>
          <button
            type="button"
            data-track="nav:menu"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="landing-menu"
            aria-label={t('landing.navMenu')}
            className="grid h-10 w-10 place-items-center rounded-lg text-landing-ink lg:hidden"
          >
            <Icon name={open ? 'close' : 'menu'} />
          </button>
        </div>
      </div>
      {open && (
        <div id="landing-menu" className="border-t border-landing-line/60 bg-white px-4 py-2 lg:hidden">
          {links.map((l) => (
            <a
              key={l.href}
              href={l.href}
              onClick={() => setOpen(false)}
              className="block py-3 text-base font-medium text-landing-ink"
            >
              {l.label}
            </a>
          ))}
        </div>
      )}
    </nav>
  );
}

/** A real screen of the app in a CSS phone frame. */
export function Phone({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  return (
    <div
      className={
        'rounded-[2.2rem] bg-landing-ink p-[7px] shadow-[0_30px_60px_-24px_rgba(58,37,25,0.55)] ' +
        (className ?? '')
      }
    >
      <img
        src={src}
        alt={alt}
        width={SHOT.w}
        height={SHOT.h}
        className="block h-auto w-full rounded-[1.8rem] bg-white"
        loading="lazy"
        decoding="async"
      />
    </div>
  );
}

/** The widths `npm run landing:photos` writes for the hero (scripts/landing-photos.ts). */
export const HERO_WIDTHS = [640, 960, 1280, 1536];

/**
 * «Кошторис за 5 хвилин» with an arrow at the phone in the photo — TEXT and SVG over the image,
 * never baked into it, so it stays sharp on any screen. Everything is placed in % of the photo
 * box: the `object-[72%_45%]` crop keeps the phone at about (57 %, 59 %) of that box on a phone, a
 * tablet and a desktop alike, so the arrow is drawn to end just short of it. The arrow stretches
 * with the box (`preserveAspectRatio="none"`) while its stroke does not.
 */
export function HeroAccent() {
  const { t } = useTranslation();
  return (
    <div className="pointer-events-none absolute inset-0 text-landing-amber-deep" aria-hidden>
      <p
        className="absolute left-[6%] top-[7%] max-w-[50%] -rotate-[7deg] text-[26px] font-semibold leading-[1.05] sm:text-[34px] lg:left-[12%] lg:top-[11%] lg:max-w-none lg:whitespace-nowrap lg:text-[40px]"
        style={{ fontFamily: '"Caveat", "Segoe Print", "Bradley Hand", cursive' }}
      >
        {t('landing.heroAccent')}
      </p>
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute left-[18%] top-[31%] h-[22%] w-[33%] lg:left-[24%] lg:top-[24%] lg:h-[29%] lg:w-[27%]"
        fill="none"
        stroke="currentColor"
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M2 4 C 40 2, 80 30, 96 94" vectorEffect="non-scaling-stroke" />
        <path d="M84 80 L 96 96 L 99 76" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}

export function SectionTitle({ children, sub }: { children: ReactNode; sub?: string }) {
  return (
    <div className="mb-8 max-w-[40em]">
      <h2 className="text-[26px] font-extrabold leading-tight tracking-[-0.02em] sm:text-[32px]">{children}</h2>
      {sub && <p className="mt-2 text-landing-muted">{sub}</p>}
    </div>
  );
}

const HOW_VIDEO = {
  phone: { src: '/video/majstr-landing-loop-mobile.mp4', poster: '/video/majstr-landing-poster-mobile.jpg' },
  wide: { src: '/video/majstr-landing-loop.mp4', poster: '/video/majstr-landing-poster.jpg' },
};

/** The same edge as the frame's `md:aspect-video`, so the file always matches the box it plays in. */
const PHONE_QUERY = '(max-width: 767px)';

function matches(query: string): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
}

/** Reduced motion or «save data»: the poster stays, the loop is never fetched. */
function prefersStill(): boolean {
  // `connection` (Network Information API) is not in lib.dom; Chromium has it, Safari does not.
  const connection: unknown = 'connection' in navigator ? navigator.connection : undefined;
  const saveData =
    typeof connection === 'object' && connection !== null && 'saveData' in connection && connection.saveData === true;
  return matches('(prefers-reduced-motion: reduce)') || saveData;
}

/**
 * The «Як це працює» loop. Nothing is fetched before the visitor scrolls near it: `src` and
 * `poster` are set by an observer, ONE version chosen by width, so the browser never loads both
 * (`<source media>` for video is honoured unreliably by Safari and Chrome). It plays only while on
 * screen. The frame's size is CSS (4:5 on a phone, 16:9 from 768 px), so nothing shifts when it loads.
 */
export function HowItWorksVideo() {
  const { t } = useTranslation();
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video || typeof IntersectionObserver === 'undefined') return;
    const still = prefersStill();
    let loaded = false;
    const load = () => {
      if (loaded) return;
      loaded = true;
      const version = matches(PHONE_QUERY) ? HOW_VIDEO.phone : HOW_VIDEO.wide;
      video.poster = version.poster;
      if (!still) {
        video.muted = true; // the property, not only the attribute — what lets a phone play it unasked
        video.src = version.src;
      }
    };
    // A screen early, so the poster is already there when the frame scrolls in.
    const near = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          load();
          near.disconnect();
        }
      },
      { rootMargin: '300px 0px' },
    );
    const onScreen = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          load();
          // A refused autoplay (iOS Low Power Mode) just leaves the poster — nothing to report.
          if (!still) void video.play().catch(() => undefined);
        } else if (!video.paused) {
          video.pause();
        }
      },
      { threshold: 0.25 },
    );
    near.observe(video);
    onScreen.observe(video);
    return () => {
      near.disconnect();
      onScreen.disconnect();
      video.pause();
    };
  }, []);

  return (
    <div className="aspect-[4/5] overflow-hidden rounded-2xl border border-landing-line/60 bg-white shadow-[0_6px_20px_-14px_rgba(58,37,25,0.35)] md:aspect-video">
      <video
        ref={ref}
        className="block h-full w-full object-cover"
        muted
        loop
        playsInline
        preload="none"
        aria-label={t('landing.stepsVideoLabel')}
      />
    </div>
  );
}

/** `photos={false}` on the new landing (owner, 2026-12-17): the stock-looking shots go until real masters' photos
 *  (with their consent) exist — open-questions. The old landing keeps them. */
export function Audience({ photos = true }: { photos?: boolean }) {
  const { t } = useTranslation();
  // The nine trades the default catalogue ships (Trade enum minus GENERAL/OTHER) — they are search
  // queries too («кошторис електрика»), so they stay on the page as visible text.
  const trades = [
    t('landing.tradeTile'), t('landing.tradeElectric'), t('landing.tradePlumb'),
    t('landing.tradePaint'), t('landing.tradeBuilder'), t('landing.tradeDrywall'),
    t('landing.tradeFloor'), t('landing.tradeDemo'), t('landing.tradeMetal'),
  ];
  const cards = [
    {
      title: t('landing.forMasterTitle'),
      points: [t('landing.forMaster1'), t('landing.forMaster2'), t('landing.forMaster3')],
      photo: { name: 'card-master', widths: [640, 960], position: 'object-[50%_55%]' },
      photoAlt: t('landing.forMasterPhotoAlt'),
    },
    {
      title: t('landing.forForemanTitle'),
      points: [t('landing.forForeman1'), t('landing.forForeman2'), t('landing.forForeman3')],
      photo: { name: 'card-brigadir', widths: [640, 960, 1280], position: 'object-[50%_40%]' },
      photoAlt: t('landing.forForemanPhotoAlt'),
    },
    {
      title: t('landing.forClientTitle'),
      points: [t('landing.forClient1'), t('landing.forClient2'), t('landing.forClient3')],
      photo: { name: 'card-client', widths: [640], position: 'object-[50%_30%]' },
      photoAlt: t('landing.forClientPhotoAlt'),
    },
  ];
  return (
    <section className="px-4 py-16 sm:px-6 lg:py-20">
      <div className="mx-auto max-w-[1160px]">
        <SectionTitle sub={t('landing.audienceSubtitle')}>{t('landing.audienceTitle')}</SectionTitle>
        <div className="grid gap-5 md:grid-cols-3">
          {cards.map((c) => (
            <article
              key={c.title}
              className="overflow-hidden rounded-2xl border border-landing-line/60 bg-white shadow-[0_6px_20px_-14px_rgba(58,37,25,0.35)]"
            >
              {/* The owner's photo (design/landing → `npm run landing:photos`): 16:10 in one column — a
                  240 px strip across a tablet cut the phone out of the shot — and a level 240 px in the
                  three-card row. `widths` are what the script could make (it never upscales; the
                  originals run 694-1536 px), `position` keeps each face and phone in the crop. */}
              {photos && <img
                src={`/landing/${c.photo.name}-640.webp`}
                srcSet={c.photo.widths.map((w) => `/landing/${c.photo.name}-${w}.webp ${w}w`).join(', ')}
                sizes="(min-width: 768px) 360px, calc(100vw - 32px)"
                width={640}
                height={427}
                loading="lazy"
                decoding="async"
                alt={c.photoAlt}
                className={`aspect-[16/10] w-full object-cover ${c.photo.position} md:aspect-auto md:h-[240px]`}
              />}
              <div className="p-5">
                <h3 className="text-lg font-bold">{c.title}</h3>
                <ul className="mt-3 space-y-2">
                  {c.points.map((p) => (
                    <li key={p} className="flex items-start gap-2 text-sm leading-snug text-landing-muted">
                      <Check />
                      {p}
                    </li>
                  ))}
                </ul>
              </div>
            </article>
          ))}
        </div>
        <p className="mt-8 text-sm font-semibold text-landing-ink">{t('landing.tradesNote')}</p>
        <ul className="mt-3 flex flex-wrap gap-2">
          {trades.map((tr) => (
            <li key={tr} className="rounded-full border border-landing-line px-3 py-1 text-sm text-landing-ink">{tr}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/**
 * «Що кажуть майстри» (V218) — masters' ratings of Majstr they agreed to show and the admin
 * published: stars, the words if he wrote any, his name and how long he has been in Majstr. Owner,
 * 2026-11-24: a stars-only review shows too; no trades and no estimate counts (too much room).
 * 2026-12-16: «★ 4,8 з 5» over the cards from `/summary` — EVERY published rating, not the cards the list
 * returns; reviews with words first; three cards, the rest behind «Ще відгуки» (a phone scrolls the page,
 * never the block sideways). No reviews, or the backend away — the section is simply not there.
 */
export function Reviews() {
  const { t, i18n } = useTranslation();
  const [reviews, setReviews] = useState<PublicAppReview[]>([]);
  const [summary, setSummary] = useState<PublicAppReviewSummary | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch(`${config.apiBaseUrl}/api/public/app-reviews`)
      .then((r) => (r.ok ? (r.json() as Promise<PublicAppReview[]>) : []))
      .then((rows) => { if (alive) setReviews(withWordsFirst(rows)); })
      .catch(() => { /* no section without the backend */ });
    fetch(`${config.apiBaseUrl}/api/public/app-reviews/summary`)
      .then((r) => (r.ok ? (r.json() as Promise<PublicAppReviewSummary>) : null))
      .then((s) => { if (alive) setSummary(s); })
      .catch(() => { /* the cards stand without the line */ });
    return () => { alive = false; };
  }, []);
  if (reviews.length === 0) return null;
  const shown = all ? reviews : reviews.slice(0, REVIEWS_FIRST);
  return (
    <section id="reviews" className="scroll-mt-20 px-4 py-16 sm:px-6 lg:py-20">
      <div className="mx-auto max-w-[1160px]">
        <SectionTitle sub={t('appReview.landingSub')}>{t('appReview.landingTitle')}</SectionTitle>
        {summary && summary.count > 0 && summary.average != null && (
          <p className="-mt-4 mb-6 text-base font-semibold">
            <span className="text-landing-amber-deep">
              {t('landing.v2.reviews.summary', {
                average: summary.average.toLocaleString(i18n.language === 'en' ? 'en-US' : 'uk-UA', {
                  minimumFractionDigits: 1, maximumFractionDigits: 1,
                }),
              })}
            </span>
            <span className="text-landing-muted"> · {t('landing.v2.reviews.count', { count: summary.count })}</span>
          </p>
        )}
        <div className="grid gap-5 md:grid-cols-3">
          {shown.map((r) => (
            <figure
              key={`${r.authorName}-${r.publishedAt}`}
              className="flex flex-col rounded-2xl border border-landing-line/60 bg-white p-5 shadow-[0_6px_20px_-14px_rgba(58,37,25,0.35)]"
            >
              <div className="text-lg leading-none text-landing-amber" aria-label={t('appReview.star', { count: r.rating })}>
                {'★'.repeat(r.rating)}
              </div>
              {r.text && <blockquote className="mt-3 text-[15px] leading-relaxed">«{r.text}»</blockquote>}
              <figcaption className="mt-auto pt-4">
                <div className={r.text ? 'border-t border-landing-line/50 pt-3' : ''}>
                  <div className="font-bold">{r.authorName}</div>
                  <div className="mt-0.5 text-xs text-landing-muted">
                    {t('appReview.landingMonths', { count: r.monthsInMajstr })}
                  </div>
                </div>
              </figcaption>
            </figure>
          ))}
        </div>
        {!all && reviews.length > REVIEWS_FIRST && (
          <button
            type="button"
            data-track="reviews:more"
            onClick={() => setAll(true)}
            className="mt-5 flex min-h-[48px] w-full items-center justify-center rounded-xl border-2 border-landing-line px-6 text-base font-semibold text-landing-ink sm:w-auto"
          >
            {t('landing.v2.reviews.more')}
          </button>
        )}
      </div>
    </section>
  );
}

const REVIEWS_FIRST = 3;

/** Reviews with words before stars-only ones, each group newest first as the server sent it. */
export function withWordsFirst(rows: PublicAppReview[]): PublicAppReview[] {
  return [...rows.filter((r) => r.text), ...rows.filter((r) => !r.text)];
}

/**
 * Visible FAQ — an accordion of the questions a master actually asks. The text here is mirrored
 * WORD-FOR-WORD by the FAQPage JSON-LD in index.html (same eight Q/A, in Ukrainian, the default
 * render language): structured data that describes content not visible on the page is a policy
 * violation, so change one and change the other in the same commit. Accordions are an allowed FAQ
 * pattern — the answers are in the DOM even while collapsed, so crawlers still read them.
 */
/** Ліга майстрів України — the community block and the footer link (owner, 2026-12-17). */
export const LIGA_URL = 'https://ligamaistriv.com.ua/';

export const FAQ_COUNT = 9;

export function Faq() {
  const { t } = useTranslation();
  const items = Array.from({ length: FAQ_COUNT }, (_, i) => ({
    q: t(`landing.faqQ${i + 1}`),
    a: t(`landing.faqA${i + 1}`),
  }));
  return (
    <section id="faq" className="scroll-mt-20 px-4 pb-16 sm:px-6 lg:pb-20">
      <div className="mx-auto max-w-[1160px]">
        <SectionTitle>{t('landing.faqTitle')}</SectionTitle>
        <div className="max-w-[760px] divide-y divide-landing-line/60 overflow-hidden rounded-2xl border border-landing-line/60 bg-white">
          {items.map((item, i) => (
            <details
              key={item.q}
              className="group px-5 py-1 transition open:bg-landing-paper/40"
            >
              <summary
                data-track={`faq:${i + 1}`}
                className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-base font-bold marker:hidden"
              >
                {item.q}
                <span
                  aria-hidden
                  className="grid h-6 w-6 flex-shrink-0 place-items-center rounded-md bg-landing-amber/10 text-landing-amber-deep transition group-open:rotate-45"
                >
                  +
                </span>
              </summary>
              <p className="pb-4 pr-8 text-[15px] leading-relaxed text-landing-muted">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

/**
 * The footer in groups (owner, 2026-12-17: one heap of links «як робив першокласник»): Majstr and how to reach
 * us · the calculators · the sample documents · partners; the legal line apart, at the very bottom. Calculator
 * and sample pages are separate documents, not app routes — plain <a>, a <Link> would land in the SPA's
 * catch-all (seoPages.test.ts reads the hrefs here).
 */
export function LandingFooter() {
  const { t } = useTranslation();
  const link = 'inline-flex min-h-[36px] items-center text-landing-ink hover:text-landing-amber-deep';
  const heading = 'mb-1 text-sm font-bold text-landing-ink';
  return (
    <footer className="border-t border-landing-line/60 bg-landing-paper/40 px-4 pt-10 sm:px-6">
      <div className="mx-auto grid max-w-[1160px] gap-8 text-sm sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_1fr]">
        <div className="sm:col-span-2 lg:col-span-1">
          <Wordmark />
          {/* How people search for it in Cyrillic («майстер про») — said once, here, not in the copy above. */}
          <p className="mt-3 max-w-[26em] text-[13px] leading-relaxed text-landing-muted">{t('landing.footerAlsoKnown')}</p>
          <p className="mt-4 text-landing-muted">{t('landing.footerSupport')}</p>
          <div>
            <a href={`mailto:${config.supportEmail}`} className={link}>
              {config.supportEmail}
            </a>
          </div>
          <div>
            <a href={`tel:${config.supportPhone.replace(/[^+\d]/g, '')}`} className={link}>
              {config.supportPhone}
            </a>
          </div>
          {/* -ml: the 44 px tap target is wider than the icon, so the icon lines up with the text above. */}
          <div className="-ml-2.5 mt-2 flex items-center gap-1">
            <a
              href={config.youtubeUrl}
              target="_blank"
              rel="noopener"
              aria-label={t('landing.footerYoutube')}
              title={t('landing.footerYoutube')}
              className="flex h-11 w-11 items-center justify-center rounded-full text-landing-ink hover:text-landing-amber-deep"
            >
              <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="currentColor">
                <path d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8ZM9.8 15.1V8.9l5.8 3.1-5.8 3.1Z" />
              </svg>
            </a>
            <a
              href={config.instagramUrl}
              target="_blank"
              rel="noopener"
              aria-label={t('landing.footerInstagram')}
              title={t('landing.footerInstagram')}
              className="flex h-11 w-11 items-center justify-center rounded-full text-landing-ink hover:text-landing-amber-deep"
            >
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2}>
                <rect x="3" y="3" width="18" height="18" rx="5" />
                <circle cx="12" cy="12" r="4" />
                <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
              </svg>
            </a>
            <a
              href={config.facebookUrl}
              target="_blank"
              rel="noopener"
              aria-label={t('landing.footerFacebook')}
              title={t('landing.footerFacebook')}
              className="flex h-11 w-11 items-center justify-center rounded-full text-landing-ink hover:text-landing-amber-deep"
            >
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor">
                <path d="M22 12a10 10 0 1 0-11.56 9.88v-6.99H7.9V12h2.54V9.8c0-2.5 1.49-3.89 3.78-3.89 1.09 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.77-1.63 1.56V12h2.78l-.44 2.89h-2.34v6.99A10 10 0 0 0 22 12Z" />
              </svg>
            </a>
            <a
              href={config.telegramUrl}
              target="_blank"
              rel="noopener"
              aria-label={t('landing.footerTelegram')}
              title={t('landing.footerTelegram')}
              className="flex h-11 w-11 items-center justify-center rounded-full text-landing-ink hover:text-landing-amber-deep"
            >
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor">
                <path d="M21.9 4.3 18.6 20c-.2 1.1-.9 1.4-1.8.9l-5-3.7-2.4 2.3c-.3.3-.5.5-1 .5l.4-5.1 9.3-8.4c.4-.4-.1-.6-.6-.2L6 13.5 1 12c-1.1-.3-1.1-1.1.2-1.6L20.5 3c.9-.3 1.7.2 1.4 1.3Z" />
              </svg>
            </a>
          </div>
        </div>

        <nav aria-label={t('landing.footerCalcs')}>
          <p className={heading}>{t('landing.footerCalcs')}</p>
          <ul>
            <li><a href="/kalkulyator-plytky" className={link}>{t('landing.footerCalcTile')}</a></li>
            <li><a href="/kalkulyator-gipsokartonu" className={link}>{t('landing.footerCalcDrywall')}</a></li>
            <li><a href="/kalkulyator-shtukaturky" className={link}>{t('landing.footerCalcPlaster')}</a></li>
            <li><a href="/kalkulyator-styazhky" className={link}>{t('landing.footerCalcScreed')}</a></li>
            <li><a href="/kalkulyator-betonu" className={link}>{t('landing.footerCalcConcrete')}</a></li>
            <li><a href="/kalkulyator-gazobloku" className={link}>{t('landing.footerCalcGasBlock')}</a></li>
            <li><a href="/kalkulyator-ploshchi-stin" className={link}>{t('landing.footerCalcWallArea')}</a></li>
          </ul>
        </nav>

        {/* The program page and the trade pages are Ukrainian static pages (iteration-seo-pages) — their
            names come from the same list that generates them, in either language of the landing. */}
        <nav aria-label={t('landing.footerTrades')}>
          <p className={heading}>{t('landing.footerTrades')}</p>
          <ul>
            <li><a href="/programa-dlya-koshtorysu" className={link}>{t('landing.footerProgram')}</a></li>
            {TRADE_PAGES.map((p) => (
              <li key={p.slug}><a href={`/koshtorys/${p.slug}`} className={link}>{p.label}</a></li>
            ))}
          </ul>
        </nav>

        <nav aria-label={t('landing.footerSamples')}>
          <p className={heading}>{t('landing.footerSamples')}</p>
          <ul>
            <li><a href="/zrazok-koshtorysu" className={link}>{t('landing.footerSampleEstimate')}</a></li>
            <li><a href="/zrazok-akta" className={link}>{t('landing.footerSampleAct')}</a></li>
          </ul>
        </nav>

        <nav aria-label={t('landing.footerPartners')}>
          <p className={heading}>{t('landing.footerPartners')}</p>
          <ul>
            <li>
              <a href={LIGA_URL} target="_blank" rel="noopener noreferrer" className={link}>
                {t('landing.footerLiga')}
              </a>
            </li>
          </ul>
        </nav>
      </div>

      <div className="mx-auto mt-8 flex max-w-[1160px] flex-col gap-1 border-t border-landing-line/60 py-5 text-xs text-landing-muted sm:flex-row sm:items-center sm:justify-between">
        <span>{t('landing.footerCopyright')}</span>
        <span className="flex flex-wrap gap-x-5">
          <Link to={routes.offer} className="inline-flex min-h-[36px] items-center hover:text-landing-ink">
            {t('offer.footerLink')}
          </Link>
          <Link to={routes.privacy} className="inline-flex min-h-[36px] items-center hover:text-landing-ink">
            {t('privacy.footerLink')}
          </Link>
        </span>
      </div>
    </footer>
  );
}

export function Check() {
  return (
    <span
      aria-hidden
      className="mt-px grid h-5 w-5 flex-shrink-0 place-items-center rounded-full bg-landing-amber text-[11px] font-extrabold text-white"
    >
      ✓
    </span>
  );
}

export type IconName = 'estimate' | 'ruler' | 'link' | 'box' | 'act' | 'wallet' | 'sign' | 'menu' | 'close' | 'offline' | 'pdf';

/** Line icons drawn inline — the landing ships no icon library. */
export function Icon({ name, small = false }: { name: IconName; small?: boolean }) {
  const paths: Record<IconName, ReactNode> = {
    estimate: (
      <>
        <rect x="5" y="3" width="14" height="18" rx="2" />
        <path d="M9 8h6M9 12h6M9 16h4" />
      </>
    ),
    ruler: (
      <>
        <path d="M3 17 17 3l4 4L7 21z" />
        <path d="m7 13 2 2M10 10l2 2M13 7l2 2" />
      </>
    ),
    link: (
      <>
        <path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" />
        <path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" />
      </>
    ),
    box: (
      <>
        <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z" />
        <path d="m4 7.5 8 4.5 8-4.5M12 12v9" />
      </>
    ),
    act: (
      <>
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <path d="M14 3v5h5M9 14l2 2 4-4" />
      </>
    ),
    wallet: (
      <>
        <rect x="3" y="6" width="18" height="14" rx="2" />
        <path d="M3 10h18M16 15h2M6 6l9-3 1 3" />
      </>
    ),
    sign: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),
    offline: (
      <>
        <path d="M7 18a4 4 0 0 1-.6-7.96A6 6 0 0 1 18 9a4.5 4.5 0 0 1 .5 9z" />
        <path d="m10 14 2 2 3-3" />
      </>
    ),
    pdf: (
      <>
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <path d="M14 3v5h5M9 13h6M9 17h4" />
      </>
    ),
    menu: <path d="M4 7h16M4 12h16M4 17h16" />,
    close: <path d="M6 6l12 12M18 6 6 18" />,
  };
  const size = small ? 18 : 22;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {paths[name]}
    </svg>
  );
}
