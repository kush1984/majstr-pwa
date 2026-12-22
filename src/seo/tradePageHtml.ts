/**
 * Writes one «Кошторис … робіт з телефона» page (iteration-seo-pages, 4б) from `tradePages.ts` (what it says)
 * and `trade-snapshot.json` (what it lists). `scripts/seo-trade-pages.ts` stores the result as
 * `koshtorys/<slug>.html`; `tradePages.test.ts` renders again and fails when a stored page differs — so a page
 * is never edited by hand, and a library change reaches it only through `seo:snapshot` + `seo:trades`.
 *
 * Every claim is something the app does today: the client's link, signature and act, payment details, the
 * free plan's two objects, the one-off 149 ₴ object and PRO's 299 ₴ (`FREE_LIMITS`, `PLAN_PRICES`).
 */
import { FREE_LIMITS, PLAN_PRICES } from '../features/plan/planPrices.ts';
import { TRADE_PAGES, unitLabel, type TradePage } from './tradePages.ts';

export interface TradeSnapshotEntry {
  trade: string;
  total: number;
  rows: { category: string | null; name: string; unit: string }[];
  bundle: { name: string; steps: { name: string; unit: string }[] } | null;
  /** The page's `example` positions, resolved against the library (null where the page has none). */
  example: { name: string; unit: string }[] | null;
}

/** Ukrainian plural forms by the same CLDR rules i18next uses (`Intl.PluralRules`): 1, 21 · 2–4, 22 · 5–20. */
const UK_PLURAL = new Intl.PluralRules('uk');

/** «1 робота», «22 роботи», «182 роботи», «241 робота», «30 робіт». */
export function worksCount(n: number): string {
  const form = UK_PLURAL.select(n);
  return `${n} ${form === 'one' ? 'робота' : form === 'few' ? 'роботи' : 'робіт'}`;
}

const SITE = 'https://majstr.pro';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** JSON for a <script type="application/ld+json">: «</» can never close the script. */
function ld(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export function tradeUrl(page: TradePage): string {
  return `${SITE}/koshtorys/${page.slug}`;
}

export function tradeTitle(page: TradePage): string {
  return `Кошторис ${page.works} з телефона — Majstr`;
}

export function tradeH1(page: TradePage): string {
  return `Кошторис ${page.works} з телефона`;
}

/** The questions a page answers — plain text, so the FAQPage JSON-LD carries the very same words. */
export function tradeFaq(page: TradePage, entry: TradeSnapshotEntry): { q: string; a: string }[] {
  const faq = [
    {
      q: 'Чи можна змінити ціни й назви робіт?',
      a: `Так. Каталог — ваш: у ньому ${worksCount(entry.total)} для цього ремесла, і ціну, назву чи одиницю кожної можна змінити, `
        + 'а свою роботу чи цілий шаблон — додати.',
    },
    {
      q: 'Чи потрібна клієнту реєстрація?',
      a: 'Ні. Клієнт відкриває посилання з телефона, бачить кошторис по позиціях і підписує онлайн — без реєстрації й без застосунку.',
    },
    {
      q: 'Скільки це коштує?',
      a: `${FREE_LIMITS.objects} обʼєкти — безкоштовно, без картки. Потрібен ще один — разово ${PLAN_PRICES.oneObject} ₴ за обʼєкт, `
        + `або PRO за ${PLAN_PRICES.proMonth} ₴ на місяць без ліміту обʼєктів.`,
    },
  ];
  if (page.calculators.length > 0) {
    faq.push({
      q: 'Чи порахує Majstr матеріали?',
      a: `Так. ${page.calculators.map((c, i) => (i === 0 ? c.label : c.label.toLowerCase())).join(' і ')} на сайті рахують, скільки купити, без реєстрації, `
        + 'а в застосунку калькулятор бере обсяги з робіт кошторису й складає список покупок.',
    });
  }
  faq.push(...(page.faq ?? []));
  return faq;
}

export function renderTradePage(page: TradePage, entry: TradeSnapshotEntry): string {
  const url = tradeUrl(page);
  const title = tradeTitle(page);
  const h1 = tradeH1(page);
  // ≤ 155 characters for the longest trade name — tradePages.test.ts holds every page to it.
  const description = `Кошторис ${page.works} з телефона: ${worksCount(entry.total)} у каталозі, ваші ціни, `
    + `підпис клієнта онлайн, акт і оплата. ${FREE_LIMITS.objects} обʼєкти безкоштовно.`;
  const faq = tradeFaq(page, entry);
  const others = TRADE_PAGES.filter((p) => p.slug !== page.slug);

  const rows = entry.rows.map((r) => `<tr><th scope="row">${esc(r.name)}</th><td>${esc(unitLabel(r.unit))}</td></tr>`)
    .join('\n          ');

  const example = entry.example == null || page.example == null ? '' : `
    <section>
      <h2>Приклад: «${esc(page.example.title)}»</h2>
      <p>Готового шаблону для цього ремесла в бібліотеці немає — кошторис складається з позицій каталогу. Наприклад, так, у
        порядку виконання; кількості й ціни ставите свої, а свій шаблон з потрібних позицій можна створити в каталозі.</p>
      <ol class="seo-checklist">
        ${entry.example.map((s) => `<li>${esc(s.name)} <span class="seo-small">(${esc(unitLabel(s.unit))})</span></li>`).join('\n        ')}
      </ol>
    </section>
`;

  const sequence = entry.bundle == null ? '' : `
    <section>
      <h2>Послідовність робіт: «${esc(entry.bundle.name)}»</h2>
      <p>Так виглядає готовий шаблон з бібліотеки — роботи в тому порядку, в якому їх виконують. Його можна взяти цілим
        або відмітити лише потрібні позиції, а кількості й ціни поставити свої.</p>
      <ol class="seo-checklist">
        ${entry.bundle.steps.map((s) => `<li>${esc(s.name)} <span class="seo-small">(${esc(unitLabel(s.unit))})</span></li>`).join('\n        ')}
      </ol>
    </section>
`;

  const calculators = page.calculators.length === 0 ? '' : `
    <p>Скільки матеріалу купити: ${page.calculators.map((c) => `<a href="${c.href}">${esc(c.label.toLowerCase())}</a>`).join(', ')} — безкоштовно, без реєстрації.</p>`;

  const breadcrumb = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Majstr', item: `${SITE}/` },
      { '@type': 'ListItem', position: 2, name: 'Програма для кошторису', item: `${SITE}/programa-dlya-koshtorysu` },
      { '@type': 'ListItem', position: 3, name: page.label, item: url },
    ],
  };
  const webPage = {
    '@context': 'https://schema.org', '@type': 'WebPage', name: h1, url, inLanguage: 'uk', description,
    isPartOf: { '@type': 'WebSite', name: 'Majstr', url: `${SITE}/` },
  };
  const faqPage = {
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  };

  return `<!DOCTYPE html>
<!-- GENERATED by scripts/seo-trade-pages.ts from src/seo/tradePages.ts + src/seo/trade-snapshot.json — do not edit. -->
<html lang="uk">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <!-- Google Tag Manager — production only, see public/gtm-init.js -->
    <script src="/gtm-init.js"></script>
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <link rel="canonical" href="${url}" />
    <meta property="og:title" content="${esc(h1)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${url}" />
    <meta property="og:site_name" content="Majstr" />
    <meta property="og:locale" content="uk_UA" />
    <meta property="og:image" content="${SITE}/og/og-default.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(h1)}" />
    <meta name="twitter:description" content="${esc(description)}" />
    <meta name="twitter:image" content="${SITE}/og/og-default.png" />
    <meta name="theme-color" content="#F26B1F" />
    <link rel="icon" type="image/svg+xml" href="/logo.svg" />
    <script type="application/ld+json">${ld(webPage)}</script>
    <script type="application/ld+json">${ld(breadcrumb)}</script>
    <script type="application/ld+json">${ld(faqPage)}</script>
</head>
<body class="seo-page">
  <header class="seo-header">
    <a href="/" class="seo-logo"><span aria-hidden="true">M</span>Majstr.pro</a>
    <a href="/login" class="seo-signin">Увійти</a>
  </header>

  <main class="seo-main">
    <nav class="seo-crumbs" aria-label="Навігація"><a href="/">Majstr</a> › <a href="/programa-dlya-koshtorysu">Програма для кошторису</a> › ${esc(page.label)}</nav>
    <h1>${esc(h1)}</h1>
    <p class="seo-lede">${esc(page.lede)}</p>

    <div class="seo-cta-top" data-cta>
      <a href="/register" class="seo-cta-button" data-track="cta:top">Скласти кошторис безкоштовно →</a>
    </div>

    <section>
      <h2>Роботи в каталозі</h2>
      <p>У каталозі Majstr для цього ремесла — ${worksCount(entry.total)}. Ось ${entry.rows.length} з них. Ціни ставите свої: вони
        зберігаються у вашому каталозі й підставляються в кожен новий кошторис.</p>
      <table class="seo-table seo-table-works">
        <thead><tr><th scope="col">Робота</th><th scope="col">Одиниця</th></tr></thead>
        <tbody>
          ${rows}
        </tbody>
      </table>${calculators}
    </section>
${sequence}${example}
    <section>
      <h2>Як скласти кошторис</h2>
      <ol class="seo-checklist">
        <li><b>Обʼєкт.</b> Адреса й клієнт — один раз, усе далі лежить у ньому.</li>
        <li><b>Кошторис.</b> Шаблон або роботи з каталогу, кількості — і сума рахується сама.</li>
        <li><b>Клієнту.</b> Посилання у Viber чи Telegram: клієнт дивиться кошторис з телефона й підписує онлайн. Або PDF.</li>
        <li><b>Акт.</b> Після робіт — акт приймання з тими самими позиціями, клієнт підтверджує його так само.</li>
      </ol>
    </section>

    <section>
      <h2>Що отримує клієнт</h2>
      <ul class="seo-checklist">
        <li>Посилання, яке відкривається на телефоні: роботи по позиціях, кількості, ціни й підсумок.</li>
        <li>Підпис кошторису онлайн — без реєстрації й без застосунку.</li>
        <li>Акт виконаних робіт, який він підтверджує так само за посиланням.</li>
        <li>Ваші реквізити для оплати — картка, IBAN з QR-кодом або посилання на оплату. Гроші йдуть напряму вам.</li>
      </ul>
    </section>

    <section>
      <h2>Питання</h2>
      <div class="seo-faq">
        ${faq.map((f) => `<h3>${esc(f.q)}</h3>\n        <p>${esc(f.a)}</p>`).join('\n        ')}
      </div>
    </section>

    <section class="seo-cta" data-cta>
      <h2>Складіть перший кошторис — безкоштовно</h2>
      <p>Каталог робіт, шаблони, ваші ціни, підпис клієнта онлайн і PDF. Перші ${FREE_LIMITS.objects} обʼєкти — безкоштовно, без картки.</p>
      <a href="/register" class="seo-cta-button" data-track="trade:final">Спробувати безкоштовно →</a>
    </section>
    <p>Подивитися, як це виглядає: <a href="/zrazok-koshtorysu">зразок кошторису</a> і <a href="/zrazok-akta">зразок акта</a>.</p>

    <nav aria-label="Кошторис для інших робіт">
      <h2>Кошторис для інших робіт</h2>
      <ul class="seo-links">
        ${others.map((o) => `<li><a href="/koshtorys/${o.slug}">${esc(o.label)}</a></li>`).join('\n        ')}
      </ul>
    </nav>
  </main>

  <!-- Phone only: after the first scroll, out of the way of every [data-cta] on screen (stickyCta.ts). -->
  <div class="seo-sticky-cta" data-sticky-cta hidden>
    <a href="/register" class="seo-cta-button" data-track="sticky">Скласти кошторис →</a>
  </div>

  <footer class="seo-footer">
    <span>© 2026 Majstr.pro</span>
    <a href="/programa-dlya-koshtorysu">Програма для кошторису</a>
    <a href="/zrazok-koshtorysu">Зразок кошторису</a>
    <a href="/zrazok-akta">Зразок акта</a>
    <a href="/kalkulyator-plytky">Калькулятор плитки</a>
    <a href="/kalkulyator-betonu">Калькулятор бетону</a>
    <a href="/privacy">Політика конфіденційності</a>
    <a href="https://t.me/majstr_pro" rel="noopener" target="_blank">Telegram</a>
  </footer>

  <script type="module" src="/src/seo/samplePage.ts"></script>
</body>
</html>
`;
}
