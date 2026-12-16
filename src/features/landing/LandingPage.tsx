import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { routes } from '@/lib/config.ts';
import { TEMP_FREE_GETS_MEASUREMENTS_AND_ECONOMY } from '@/features/plan/tempFreeUnlocks.ts';
import { LANDING_V2 } from '@/lib/featureFlags.ts';
import { LandingStickyCta } from './LandingStickyCta.tsx';
import { LandingV2 } from './LandingV2.tsx';
import {
  Audience, CTA_CLASS, Check, FAQ_COUNT, Faq, HERO_WIDTHS, HeroAccent, HowItWorksVideo, Icon, LandingFooter,
  LandingNav, Phone, Reviews, SectionTitle, type IconName,
} from './parts.tsx';

export { FAQ_COUNT };

/**
 * Public marketing landing — what a logged-OUT visitor sees at "/". Pure presentation that paints
 * instantly without the backend; the ONE call, masters' reviews (V218), lands after the paint and
 * draws nothing until there is something to show. Its own `landing-*` palette (warm ink, paper,
 * the brand orange) keeps it apart from the in-app theme.
 *
 * <p>Every phone on the page is a REAL screen of the app (`public/landing/shot-*.webp`, re-shot by
 * `npm run landing:shots` against fixtures), in a CSS frame. The page is a promise the app has to
 * keep, so it shows the app, not an illustration of one.</p>
 */
export function LandingPage() {
  return LANDING_V2 ? <LandingV2 /> : <LandingV1 />;
}

/** The landing before 2026-12-16 — kept for a month after LANDING_V2 shipped (open-questions), then removed. */
export function LandingV1() {
  const { t } = useTranslation();
  const links = [
    { href: '#features', label: t('landing.navFeatures') },
    { href: '#how', label: t('landing.navHow') },
    { href: '#faq', label: t('landing.navFaq') },
  ];
  return (
    <div className="min-h-dvh overflow-x-hidden bg-white font-sans text-landing-ink antialiased">
      <LandingNav links={links} />
      <Hero />
      <Features />
      <HowItWorks />
      <Audience />
      <Reviews />
      <Control />
      <Faq />
      <FinalCTA />
      <LandingFooter />
      <LandingStickyCta />
    </div>
  );
}

function Hero() {
  const { t } = useTranslation();
  const checks = [t('landing.heroCheck1'), t('landing.heroCheck2'), t('landing.heroCheck3'), t('landing.heroCheck4')];
  return (
    // `relative` here and NOT on the inner column at lg: the photo is absolute against the whole
    // header, so it runs to the screen's right edge instead of stopping at the content width.
    <header className="relative overflow-hidden">
      <div className="relative mx-auto max-w-[1160px] px-4 pb-14 pt-8 sm:px-6 lg:static lg:min-h-[620px] lg:pb-20 lg:pt-16">
        <div className="relative z-[1] lg:max-w-[48%]">
          <span className="inline-block rounded-full bg-landing-amber/10 px-3 py-1 text-xs font-semibold text-landing-amber-deep">
            {t('landing.heroBadge')}
          </span>
          <h1 className="mb-4 mt-4 text-[34px] font-extrabold leading-[1.08] tracking-[-0.025em] sm:text-[44px] lg:text-[52px]">
            {t('landing.heroLine1')}
            <br />
            <span className="text-landing-amber">{t('landing.heroLine2')}</span>
            <br />
            {t('landing.heroLine3')}
          </h1>
          <p className="max-w-[32em] text-[17px] text-landing-muted sm:text-lg">{t('landing.heroLede')}</p>
          <ul className="mt-6 grid grid-cols-2 gap-x-4 gap-y-3 sm:max-w-[30em]">
            {checks.map((c) => (
              <li key={c} className="flex items-start gap-2 text-sm font-medium leading-snug">
                <Check />
                {c}
              </li>
            ))}
          </ul>
          <div className="mt-8" data-cta>
            <Link to={routes.register} data-track="hero:register" className={CTA_CLASS + ' w-full sm:w-auto'}>
              {t('landing.ctaTry')} <span aria-hidden>→</span>
            </Link>
            {/* The plan and its price right under the button, so a phone shows them on the first screen. */}
            <p className="mt-2 text-sm font-medium text-landing-ink">{t('landing.heroNote')}</p>
            {/* A look before the door: the visit stats showed nobody scrolling to the footer, where
                this link was the only way to see what the app makes. */}
            <a
              href="/zrazok-koshtorysu"
              data-track="hero:sample"
              className="mt-3 flex min-h-[44px] w-full items-center justify-center text-[15px] font-semibold text-landing-ink underline decoration-landing-amber underline-offset-4 sm:w-auto sm:justify-start"
            >
              {t('landing.heroSample')} <span aria-hidden className="ml-1">→</span>
            </a>
          </div>
        </div>

        {/* ONE image for every width (a hidden <img> is still downloaded): under the CTA with rounded
            corners on a phone, so the button is on screen without scrolling; the right half of the
            header, edge to edge, on a wide screen. */}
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
            // Face and phone sit in the right two-thirds of the frame, so the crop keeps that side.
            className="h-full w-full object-cover object-[72%_45%]"
          />
          {/* The photo's left edge melts into the page, so the text beside it never sits on a busy
              background. */}
          <div
            className="pointer-events-none absolute inset-y-0 left-0 hidden w-2/5 bg-gradient-to-r from-white via-white/70 to-transparent lg:block"
            aria-hidden
          />
          <HeroAccent />
        </div>
      </div>
    </header>
  );
}

function Features() {
  const { t } = useTranslation();
  // `pro` marks what a FREE plan genuinely can't reach, so a master who signs up doesn't hit an
  // unannounced paywall. Заміри are PRO in the permanent plan but currently opened to FREE
  // (TEMP_FREE_GETS_MEASUREMENTS_AND_ECONOMY), so the badge follows that flag and snaps back when
  // the unlock is reverted — keep this consumer in sync with the others (see tempFreeUnlocks.ts).
  // The other five cards are FREE on every plan.
  const measurementsPro = !TEMP_FREE_GETS_MEASUREMENTS_AND_ECONOMY;
  const feats: Array<{ icon: IconName; title: string; text: string; pro: boolean }> = [
    { icon: 'estimate', title: t('landing.feat1Title'), text: t('landing.feat1Text'), pro: false },
    { icon: 'ruler', title: t('landing.feat2Title'), text: t('landing.feat2Text'), pro: measurementsPro },
    { icon: 'link', title: t('landing.feat3Title'), text: t('landing.feat3Text'), pro: false },
    { icon: 'box', title: t('landing.feat4Title'), text: t('landing.feat4Text'), pro: false },
    { icon: 'act', title: t('landing.feat5Title'), text: t('landing.feat5Text'), pro: false },
    { icon: 'wallet', title: t('landing.feat6Title'), text: t('landing.feat6Text'), pro: false },
  ];
  return (
    <section id="features" className="scroll-mt-20 px-4 pb-16 sm:px-6 lg:pb-20">
      <div className="mx-auto max-w-[1160px]">
        <SectionTitle>{t('landing.featuresTitle')}</SectionTitle>
        {/* A phone gets a list: icon, title, one line — a grid of six would lose the descriptions. */}
        <ul className="divide-y divide-landing-line/60 overflow-hidden rounded-2xl border border-landing-line/60 sm:grid sm:grid-cols-2 sm:gap-4 sm:divide-y-0 sm:overflow-visible sm:rounded-none sm:border-0 lg:grid-cols-3 xl:grid-cols-6">
          {feats.map((f) => (
            <li
              key={f.title}
              className="flex items-start gap-3 bg-white p-4 sm:flex-col sm:rounded-2xl sm:border sm:border-landing-line/60 sm:p-5 sm:shadow-[0_6px_20px_-14px_rgba(58,37,25,0.35)]"
            >
              <span className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-xl bg-landing-amber/10 text-landing-amber-deep sm:h-12 sm:w-12">
                <Icon name={f.icon} />
              </span>
              <div>
                <h3 className="flex items-center gap-2 text-base font-bold">
                  {f.title}
                  {f.pro && (
                    <span className="rounded-full border border-landing-line px-1.5 py-px text-[10px] font-bold tracking-wider text-landing-muted">
                      {t('landing.proBadge')}
                    </span>
                  )}
                </h3>
                <p className="mt-1 text-sm leading-snug text-landing-muted">{f.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function HowItWorks() {
  const { t } = useTranslation();
  const steps: Array<{ icon: IconName; title: string; text: string }> = [
    { icon: 'box', title: t('landing.step1Title'), text: t('landing.step1Text') },
    { icon: 'estimate', title: t('landing.step2Title'), text: t('landing.step2Text') },
    { icon: 'link', title: t('landing.step3Title'), text: t('landing.step3Text') },
    { icon: 'sign', title: t('landing.step4Title'), text: t('landing.step4Text') },
  ];
  return (
    <section id="how" className="scroll-mt-20 bg-landing-paper/50 px-4 py-16 sm:px-6 lg:py-20">
      <div className="mx-auto max-w-[1160px]">
        <SectionTitle sub={t('landing.stepsSubtitle')}>{t('landing.stepsTitle')}</SectionTitle>
        {/* Phone: the loop under the title, then the steps. Desktop: steps left, loop right. */}
        <div className="grid gap-8 lg:grid-cols-12 lg:items-center lg:gap-12">
          <div className="lg:order-2 lg:col-span-7">
            <HowItWorksVideo />
          </div>
          <ol className="grid gap-6 md:grid-cols-2 lg:order-1 lg:col-span-5 lg:grid-cols-1">
            {steps.map((s, i) => (
              <li key={s.title} className="flex gap-4">
                <div className="flex flex-shrink-0 items-center gap-2">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-landing-amber text-sm font-extrabold text-white">
                    {i + 1}
                  </span>
                  <span className="hidden h-9 w-9 place-items-center rounded-full bg-white text-landing-amber-deep lg:grid">
                    <Icon name={s.icon} small />
                  </span>
                </div>
                <div>
                  <h3 className="text-lg font-bold">{s.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-landing-muted">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function Control() {
  const { t } = useTranslation();
  const points = [t('landing.control1'), t('landing.control2'), t('landing.control3')];
  return (
    <section className="px-4 pb-16 sm:px-6 lg:pb-20">
      <div className="mx-auto grid max-w-[1160px] items-center gap-10 overflow-hidden rounded-3xl bg-landing-paper/60 px-5 py-10 sm:px-10 lg:grid-cols-2 lg:py-12">
        {/* The owner's blurred site photo (pro-bg) behind the two real screens — decorative, so alt="". */}
        <div className="relative flex justify-center gap-4 overflow-hidden rounded-2xl px-4 py-8">
          <img
            src="/landing/pro-bg-640.webp"
            srcSet="/landing/pro-bg-640.webp 640w, /landing/pro-bg-960.webp 960w"
            sizes="(min-width: 1024px) 540px, calc(100vw - 72px)"
            width={640}
            height={636}
            loading="lazy"
            decoding="async"
            alt=""
            className="absolute inset-0 -z-0 h-full w-full object-cover"
          />
          <Phone src="/landing/shot-share.webp" alt={t('landing.shotShareAlt')} className="relative w-[44%] max-w-[210px]" />
          <Phone
            src="/landing/shot-money.webp"
            alt={t('landing.shotMoneyAlt')}
            className="relative mt-10 w-[44%] max-w-[210px]"
          />
        </div>
        <div>
          <h2 className="text-[26px] font-extrabold leading-tight tracking-[-0.02em] sm:text-[32px]">
            {t('landing.controlTitle')}
          </h2>
          <ul className="mt-6 space-y-3">
            {points.map((p) => (
              <li key={p} className="flex items-start gap-2 text-base">
                <Check />
                {p}
              </li>
            ))}
          </ul>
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
          <h2 className="text-2xl font-extrabold tracking-[-0.02em] sm:text-3xl">{t('landing.finalTitle')}</h2>
          <p className="mt-1 text-white/90">{t('landing.finalText')}</p>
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
