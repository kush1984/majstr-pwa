import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { routes } from '@/lib/config.ts';
import { TEMP_FREE_GETS_MEASUREMENTS_AND_ECONOMY } from '@/features/plan/tempFreeUnlocks.ts';
import { FREE_LIMITS, PLAN_PRICES, PRO_LIMITS, perMonth, proExtras } from '@/features/plan/planPrices.ts';
import { LandingStickyCta } from './LandingStickyCta.tsx';
import { LIGA_URL } from './parts.tsx';
import {
  Audience, CTA_CLASS, Check, Faq, HERO_WIDTHS, HowItWorksVideo, Icon, LandingFooter, LandingNav,
  Reviews, SectionTitle, type IconName,
} from './parts.tsx';

/**
 * The landing of 2026-12-16 (iteration-landing-v2, behind `LANDING_V2`): first screen → how it works, each step
 * a real screen → reviews → what else → for whom → prices → FAQ → the last offer. Every price and limit comes
 * from planPrices.ts (a mirrored pair with the backend), every PRO mark from the same TEMP_FREE_* flags the app
 * reads — the page is a promise the app keeps, and it changes by itself when a flag does.
 */
export function LandingV2() {
  const { t } = useTranslation();
  const links = [
    { href: '#how', label: t('landing.v2.nav.how') },
    { href: '#pricing', label: t('landing.v2.nav.pricing') },
    { href: '#faq', label: t('landing.v2.nav.faq') },
  ];
  return (
    <div className="min-h-dvh overflow-x-hidden bg-white font-sans text-landing-ink antialiased">
      <LandingNav links={links} />
      <Hero />
      <HowItWorks />
      <Reviews />
      <Liga />
      <More />
      <Audience photos={false} />
      <Pricing />
      <Faq />
      <FinalCTA />
      <LandingFooter />
      <LandingStickyCta />
    </div>
  );
}

const SECONDARY_CLASS =
  'inline-flex min-h-[48px] items-center justify-center rounded-xl border-2 border-landing-ink/80 bg-white px-6 text-base font-semibold text-landing-ink transition hover:border-landing-amber-deep hover:text-landing-amber-deep';

function Hero() {
  const { t } = useTranslation();
  const checks = [1, 2, 3, 4].map((n) => t(`landing.v2.hero.check${n}`));
  return (
    // `relative` here and NOT on the inner column at lg: the photo is absolute against the whole header.
    <header className="relative overflow-hidden">
      <div className="relative mx-auto max-w-[1160px] px-4 pb-14 pt-8 sm:px-6 lg:static lg:min-h-[620px] lg:pb-20 lg:pt-16">
        <div className="relative z-[1] lg:max-w-[48%]">
          <span className="inline-block rounded-full bg-landing-amber/10 px-3 py-1 text-xs font-semibold text-landing-amber-deep">
            {t('landing.v2.hero.badge')}
          </span>
          <h1 className="mb-4 mt-4 text-[32px] font-extrabold leading-[1.1] tracking-[-0.025em] sm:text-[44px] lg:text-[50px]">
            {t('landing.v2.hero.titleBefore')}
            {/* amber-ink, not amber: ≥ 3:1 against the paper for large text (amber is 2.3, amber-deep 2.96). */}
            <span className="text-landing-amber-ink">{t('landing.v2.hero.titleAccent')}</span>
            {t('landing.v2.hero.titleAfter')}
          </h1>
          <p className="max-w-[32em] text-[17px] text-landing-muted sm:text-lg">{t('landing.v2.hero.lede')}</p>
          <ul className="mt-6 grid grid-cols-2 gap-x-4 gap-y-3 sm:max-w-[32em]">
            {checks.map((c) => (
              <li key={c} className="flex items-start gap-2 text-sm font-medium leading-snug">
                <Check />
                {c}
              </li>
            ))}
          </ul>
          <div className="mt-8 flex flex-col gap-3 sm:max-w-[30em]" data-cta>
            <Link to={routes.register} data-track="hero:register" className={CTA_CLASS + ' w-full'}>
              {t('landing.ctaTry')} <span aria-hidden>→</span>
            </Link>
            {/* A look before the door: the sample is what the app makes. */}
            <a href="/zrazok-koshtorysu" data-track="hero:sample" className={SECONDARY_CLASS + ' w-full'}>
              {t('landing.heroSample')}
            </a>
            <p className="mt-1 text-center text-sm text-landing-muted">
              {t('landing.v2.hero.free', { count: FREE_LIMITS.objects })}
              <br />
              <strong className="text-landing-ink">{t('landing.v2.hero.pro', { price: PLAN_PRICES.proMonth })}</strong>
            </p>
          </div>
        </div>

        {/* The photo exactly as on the previous landing: under the buttons on a phone, the right half on a wide screen. */}
        <div className="relative mt-8 aspect-[4/3] overflow-hidden rounded-3xl lg:absolute lg:inset-y-0 lg:right-0 lg:mt-0 lg:aspect-auto lg:w-[54%] lg:rounded-none">
          <img
            src="/landing/hero-960.webp"
            srcSet={HERO_WIDTHS.map((w) => `/landing/hero-${w}.webp ${w}w`).join(', ')}
            sizes="(min-width: 1024px) 54vw, calc(100vw - 32px)"
            alt={t('landing.heroPhotoAlt')}
            width={1536}
            height={1024}
            fetchPriority="high"
            decoding="async"
            className="h-full w-full object-cover object-[72%_45%]"
          />
          <div
            className="pointer-events-none absolute inset-y-0 left-0 hidden w-2/5 bg-gradient-to-r from-white via-white/70 to-transparent lg:block"
            aria-hidden
          />
        </div>
      </div>
    </header>
  );
}

/** `npm run landing:shots` writes each as WebP plus a JPEG for a browser without WebP. 390 × 844 at 2×. */
const STEP_SHOT = { w: 780, h: 1688 };

function StepShot({ name, alt }: { name: string; alt: string }) {
  return (
    <div className="mx-auto w-[52%] max-w-[190px] rounded-[2rem] bg-landing-ink p-[6px] shadow-[0_24px_48px_-24px_rgba(58,37,25,0.55)] md:w-full">
      <picture>
        <source srcSet={`/landing/${name}.webp`} type="image/webp" />
        <img
          src={`/landing/${name}.jpg`}
          alt={alt}
          width={STEP_SHOT.w}
          height={STEP_SHOT.h}
          loading="lazy"
          decoding="async"
          className="block h-auto w-full rounded-[1.65rem] bg-white"
        />
      </picture>
    </div>
  );
}

/** Заміри and the object's money are PRO in the permanent plan — the step says so the day the unlock goes. */
const STEP_PRO = [!TEMP_FREE_GETS_MEASUREMENTS_AND_ECONOMY, false, false, !TEMP_FREE_GETS_MEASUREMENTS_AND_ECONOMY];
const STEP_SHOTS = ['how-1-measure', 'how-2-estimate', 'how-3-portal', 'how-4-money'];

function HowItWorks() {
  const { t } = useTranslation();
  return (
    <section id="how" className="scroll-mt-20 bg-landing-paper/50 px-4 py-16 sm:px-6 lg:py-20">
      <div className="mx-auto max-w-[1160px]">
        <SectionTitle sub={t('landing.v2.how.sub')}>{t('landing.v2.how.title')}</SectionTitle>
        <ol className="grid gap-12 md:grid-cols-2 md:gap-8 lg:grid-cols-4">
          {STEP_SHOTS.map((shot, i) => (
            <li key={shot} className="flex flex-col gap-5">
              <div className="flex gap-3">
                <span className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-full bg-landing-amber text-sm font-extrabold text-white">
                  {i + 1}
                </span>
                <div>
                  <h3 className="flex flex-wrap items-center gap-2 text-lg font-bold leading-snug">
                    {t(`landing.v2.how.step${i + 1}Title`)}
                    {STEP_PRO[i] && <ProBadge />}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-landing-muted">{t(`landing.v2.how.step${i + 1}Text`)}</p>
                </div>
              </div>
              {/* mt-auto: four texts of different length, four phones on one line on a wide screen. */}
              <div className="md:mt-auto">
                <StepShot name={shot} alt={t(`landing.v2.how.shot${i + 1}Alt`)} />
              </div>
            </li>
          ))}
        </ol>
        <div className="mx-auto mt-12 max-w-[860px]">
          <HowItWorksVideo />
        </div>
      </div>
    </section>
  );
}

function ProBadge() {
  const { t } = useTranslation();
  return (
    <span className="rounded-full border border-landing-line px-1.5 py-px text-[10px] font-bold tracking-wider text-landing-muted">
      {t('landing.proBadge')}
    </span>
  );
}

/**
 * «Majstr — партнер Ліги майстрів України» (owner, 2026-12-17: variant A, chosen by the League's founder — change
 * the words only with him). One link out to the League's site, nothing of ours behind it: no /liga page, no promo code.
 * The logo is the League's own file, only scaled (its colours and proportions are theirs).
 */
function Liga() {
  const { t } = useTranslation();
  return (
    // A white card with a border (owner, 2026-12-17 — his screenshot, not the slim band): logo, words, the button on
    // the right on a wide screen. Top space only: «Що ще вміє» below brings its own.
    <section id="liga" className="scroll-mt-20 px-4 pt-14 sm:px-6 lg:pt-16">
      <div className="mx-auto flex max-w-[1160px] flex-col gap-5 rounded-3xl border border-landing-line/60 bg-white p-6 shadow-[0_6px_20px_-14px_rgba(58,37,25,0.35)] sm:p-8 md:flex-row md:items-center md:gap-8">
        <img
          src="/landing/liga-logo.png"
          alt={t('landing.v2.liga.logoAlt')}
          width={897}
          height={896}
          loading="lazy"
          decoding="async"
          className="h-auto w-20 flex-shrink-0 md:w-24"
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-landing-amber-ink">{t('landing.v2.liga.label')}</p>
          <h2 className="mt-1 text-[22px] font-extrabold leading-tight tracking-[-0.02em] sm:text-[26px]">
            {t('landing.v2.liga.title')}
          </h2>
          <p className="mt-2 max-w-[42em] text-[15px] leading-relaxed text-landing-muted">{t('landing.v2.liga.text')}</p>
        </div>
        <a
          href={LIGA_URL}
          target="_blank"
          rel="noopener noreferrer"
          data-track="liga:site"
          className={SECONDARY_CLASS + ' w-full flex-shrink-0 gap-2 md:w-auto'}
        >
          {t('landing.v2.liga.cta')}
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={2}
            strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
          </svg>
        </a>
      </div>
    </section>
  );
}

function More() {
  const { t } = useTranslation();
  const icons: IconName[] = ['box', 'wallet', 'offline', 'estimate', 'act', 'pdf'];
  return (
    <section id="more" className="scroll-mt-20 px-4 pt-16 sm:px-6 lg:pt-20">
      <div className="mx-auto max-w-[1160px]">
        <SectionTitle>{t('landing.v2.more.title')}</SectionTitle>
        <ul className="divide-y divide-landing-line/60 overflow-hidden rounded-2xl border border-landing-line/60 sm:grid sm:grid-cols-2 sm:gap-4 sm:divide-y-0 sm:overflow-visible sm:rounded-none sm:border-0 lg:grid-cols-3">
          {icons.map((icon, i) => (
            <li
              key={icon}
              data-track={`more:${i + 1}`}
              className="flex items-start gap-3 bg-white p-4 sm:rounded-2xl sm:border sm:border-landing-line/60 sm:p-5 sm:shadow-[0_6px_20px_-14px_rgba(58,37,25,0.35)]"
            >
              <span className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-xl bg-landing-amber/10 text-landing-amber-deep">
                <Icon name={icon} />
              </span>
              <div>
                <h3 className="text-base font-bold">{t(`landing.v2.more.item${i + 1}Title`)}</h3>
                <p className="mt-1 text-sm leading-snug text-landing-muted">{t(`landing.v2.more.item${i + 1}Text`)}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Pricing() {
  const { t } = useTranslation();
  const extras = proExtras().map((k) => t(`landing.v2.pricing.proExtra.${k}`));
  const cards = [
    {
      plan: 'free',
      title: t('landing.v2.pricing.freeTitle'),
      price: t('landing.v2.pricing.freePrice'),
      text: t('landing.v2.pricing.freeText', { count: FREE_LIMITS.objects }),
      cta: t('landing.v2.pricing.ctaFree'),
      main: true,
    },
    {
      plan: 'object',
      title: t('landing.v2.pricing.objectTitle'),
      price: t('landing.v2.pricing.objectPrice', { price: PLAN_PRICES.oneObject }),
      text: t('landing.v2.pricing.objectText'),
      cta: t('landing.v2.pricing.ctaStart'),
      main: false,
    },
    {
      plan: 'pro',
      title: t('landing.v2.pricing.proTitle'),
      price: t('landing.v2.pricing.proPrice', { price: PLAN_PRICES.proMonth }),
      periods: t('landing.v2.pricing.proPeriods', {
        half: PLAN_PRICES.proHalfYear,
        halfMonth: perMonth(PLAN_PRICES.proHalfYear, 6),
        year: PLAN_PRICES.proYear,
        yearMonth: perMonth(PLAN_PRICES.proYear, 12),
      }),
      text: t('landing.v2.pricing.proText', { photos: PRO_LIMITS.photosPerObject }),
      also: extras.length > 0 ? t('landing.v2.pricing.proAlso', { list: extras.join(', ') }) : null,
      cta: t('landing.v2.pricing.ctaStart'),
      main: false,
    },
  ];
  return (
    <section id="pricing" className="scroll-mt-20 px-4 pb-16 sm:px-6 lg:pb-20">
      <div className="mx-auto max-w-[1160px]">
        <SectionTitle>{t('landing.v2.pricing.title')}</SectionTitle>
        <div className="grid gap-5 md:grid-cols-3">
          {cards.map((c) => (
            <article
              key={c.plan}
              className={
                'flex flex-col rounded-2xl border bg-white p-5 shadow-[0_6px_20px_-14px_rgba(58,37,25,0.35)] ' +
                (c.main ? 'border-landing-amber' : 'border-landing-line/60')
              }
            >
              <h3 className="text-lg font-bold">{c.title}</h3>
              <p className="mt-2 text-[28px] font-extrabold leading-none tracking-[-0.02em]">{c.price}</p>
              {'periods' in c && c.periods && (
                <p className="mt-2 flex flex-wrap gap-x-3 text-[13px] leading-snug text-landing-muted">
                  {c.periods.split(' · ').map((part) => <span key={part} className="whitespace-nowrap">{part}</span>)}
                </p>
              )}
              <p className="mt-3 text-sm leading-relaxed text-landing-muted">{c.text}</p>
              {'also' in c && c.also && <p className="mt-2 text-sm leading-relaxed text-landing-muted">{c.also}</p>}
              <div aria-hidden className="min-h-5 flex-1" />
              <Link
                to={routes.register}
                data-track={`pricing:${c.plan}`}
                className={(c.main ? CTA_CLASS : SECONDARY_CLASS) + ' w-full'}
              >
                {c.cta}
              </Link>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function FinalCTA() {
  const { t } = useTranslation();
  return (
    <section className="px-4 pb-12 sm:px-6">
      <div data-cta className="mx-auto flex max-w-[1160px] flex-col items-start gap-6 rounded-3xl bg-landing-amber px-6 py-8 text-white sm:px-10 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-2xl font-extrabold tracking-[-0.02em] sm:text-3xl">{t('landing.v2.final.title')}</h2>
          <p className="mt-1 text-white/90">{t('landing.v2.final.text', { count: FREE_LIMITS.objects })}</p>
        </div>
        <Link
          to={routes.register}
          data-track="final:register"
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white px-6 py-3.5 text-base font-semibold text-landing-amber-deep transition hover:-translate-y-px sm:w-auto"
        >
          {t('landing.ctaTry')} <span aria-hidden>→</span>
        </Link>
      </div>
    </section>
  );
}
