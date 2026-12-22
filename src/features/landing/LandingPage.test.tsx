import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/lib/i18n.ts';
import { FAQ_COUNT, LandingPage, LandingV1 } from './LandingPage.tsx';
import { withWordsFirst } from './parts.tsx';
import { FREE_LIMITS, PLAN_PRICES, PRO_LIMITS, proExtras } from '@/features/plan/planPrices.ts';
import type { PublicAppReview } from '@/api/types.ts';
import uk from '@/locales/uk.json';

function renderLanding() {
  return render(
    <MemoryRouter>
      <LandingPage />
    </MemoryRouter>,
  );
}

const root = path.resolve(__dirname, '../../..');
const indexHtml = () => readFileSync(path.join(root, 'index.html'), 'utf8');
const llmsTxt = () => readFileSync(path.join(root, 'public', 'llms.txt'), 'utf8');

/**
 * The landing is a promise the app has to keep. These words have each been on a draft of it and
 * each describes something Majstr does not have: team accounts, companies, analytics. («відгук» left the
 * list on 2026-12-16: masters' reviews of Majstr are real since V218 and the page shows them.)
 */
const NOT_A_PROMISE_WE_KEEP = ['команд', 'компаній', 'аналітик'];

describe('LandingPage', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  /** Owner, 2026-11-24: a stars-only review shows too, with the name and time in Majstr — no trades,
   *  no estimate counts. */
  it('shows a published review without words, with only his name and months in Majstr', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([{
        authorName: 'Тарас К.', trades: ['Електрика', 'Сантехніка'], rating: 5, text: null,
        monthsInMajstr: 4, estimates: 31, signedEstimates: 14, publishedAt: '2026-11-24T00:46:09Z',
      }]),
    }));
    renderLanding();

    expect(await screen.findByText('Тарас К.')).toBeTruthy();
    expect(screen.getByText('4 місяці в Majstr')).toBeTruthy();
    expect(screen.queryByText(/Електрика, Сантехніка/)).toBeNull();
    expect(screen.queryByText(/31 кошторис/)).toBeNull();
    expect(screen.queryByText(/14 підписан/)).toBeNull();
  });

  it('keeps «Увійти» — masters open the landing to get into their account too', () => {
    renderLanding();

    expect(screen.getByRole('link', { name: 'Увійти' }).getAttribute('href')).toBe('/login');
  });

  it('sends every «Спробувати безкоштовно» to registration', () => {
    renderLanding();

    const ctas = screen.getAllByRole('link', { name: /Спробувати безкоштовно/ });
    expect(ctas.length).toBeGreaterThanOrEqual(3);
    for (const cta of ctas) expect(cta.getAttribute('href')).toBe('/register');
  });

  /** The visit stats: nobody scrolled to the footer, the only place the sample was linked from. */
  it('links the sample estimate from the first screen, under the main button, and counts the tap', () => {
    renderLanding();

    const sample = screen.getByRole('link', { name: /Подивитися приклад кошторису/ });
    expect(sample.getAttribute('href')).toBe('/zrazok-koshtorysu');
    expect(sample.getAttribute('data-track')).toBe('hero:sample');
  });

  it('shows all nine questions', () => {
    renderLanding();

    expect(screen.getByText('Це застосунок з App Store чи Google Play?')).toBeTruthy();
    expect(screen.getByText('Як скласти кошторис на ремонт у Majstr?')).toBeTruthy();
    expect(document.querySelectorAll('details')).toHaveLength(9);
  });

  it('promises nothing the app does not have — on the page, in the static copy, in llms.txt', () => {
    renderLanding();
    const texts = {
      page: document.body.textContent ?? '',
      'index.html': indexHtml(),
      'llms.txt': llmsTxt(),
    };
    for (const [where, text] of Object.entries(texts)) {
      for (const word of NOT_A_PROMISE_WE_KEEP) {
        expect(text.toLowerCase(), `${where} says «${word}»`).not.toContain(word);
      }
    }
  });
});

/** Structured data must describe what is ON the page — the FAQ JSON-LD mirrors uk.json word for word. */
describe('the FAQ structured data', () => {
  it('carries exactly the visible questions and answers', () => {
    const blocks = [...indexHtml().matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map((m) => JSON.parse(m[1]) as { '@type': string; mainEntity?: Array<{ name: string; acceptedAnswer: { text: string } }> });
    const faq = blocks.find((b) => b['@type'] === 'FAQPage');
    const landing = uk.landing as unknown as Record<string, string>;

    expect(faq?.mainEntity?.map((q) => [q.name, q.acceptedAnswer.text])).toEqual(
      Array.from({ length: FAQ_COUNT }, (_, i) => [landing[`faqQ${i + 1}`], landing[`faqA${i + 1}`]]),
    );
  });
});

function review(over: Partial<PublicAppReview>): PublicAppReview {
  return {
    authorName: 'Олена К.', trades: [], rating: 5, text: null, monthsInMajstr: 3, estimates: 0,
    signedEstimates: 0, publishedAt: '2026-12-01T00:00:00Z', ...over,
  };
}

/** Both public review calls answered: the list, then the summary over every published rating. */
function stubReviews(rows: PublicAppReview[], summary: { count: number; average: number | null }) {
  vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve({
    ok: true,
    json: () => Promise.resolve(url.endsWith('/summary') ? summary : rows),
  })));
}

describe('LandingPage — the 2026-12-16 page (LANDING_V2)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('runs the blocks in the agreed order, «Повний контроль» gone, three nav links', () => {
    renderLanding();
    const ids = [...document.querySelectorAll('section[id]')].map((s) => s.id);
    expect(ids).toEqual(['how', 'liga', 'more', 'pricing', 'faq']);
    expect(screen.queryByText('Професійний вигляд і повний контроль')).toBeNull();
    for (const name of ['Як працює', 'Ціни', 'Питання']) {
      expect(screen.getAllByRole('link', { name }).some((a) => a.getAttribute('href')?.startsWith('#'))).toBe(true);
    }
  });

  it('prints every price and limit from planPrices.ts, never typed into the page', () => {
    renderLanding();
    const text = document.body.textContent ?? '';
    expect(text).toContain(`PRO — ${PLAN_PRICES.proMonth} ₴/міс.`);
    expect(text).toContain(`Безкоштовно — ${FREE_LIMITS.objects} об'єкти, без картки.`);
    expect(text).toContain(`${PLAN_PRICES.oneObject} ₴`);
    expect(text).toContain(`Пів року — ${PLAN_PRICES.proHalfYear} ₴ (249 ₴/міс)`);
    expect(text).toContain(`Рік — ${PLAN_PRICES.proYear} ₴ (229 ₴/міс)`);
    expect(text).toContain(`${PRO_LIMITS.photosPerObject} фото на об'єкт`);
    // The static first-paint copy in index.html and llms.txt are typed by hand — held to the same figures.
    for (const [where, copy] of [['index.html', indexHtml()], ['llms.txt', llmsTxt()]]) {
      for (const figure of [`${PLAN_PRICES.proMonth} ₴`, `${PLAN_PRICES.oneObject} ₴`, `${PRO_LIMITS.photosPerObject} фото`]) {
        expect(copy, `${where}: ${figure}`).toContain(figure);
      }
    }
    // The FAQ is static text mirrored in index.html — it has to name the same one-off price.
    expect((uk.landing as unknown as Record<string, string>).faqA1).toContain(`${PLAN_PRICES.oneObject} ₴`);
  });

  it('keeps the click labels, and adds pricing:<plan> and more:<n>', () => {
    renderLanding();
    const labels = [...document.querySelectorAll('[data-track]')].map((el) => el.getAttribute('data-track'));
    for (const l of ['hero:register', 'hero:sample', 'nav:register', 'nav:menu', 'faq:1', 'final:register',
      'pricing:free', 'pricing:object', 'pricing:pro', 'more:1', 'more:6']) {
      expect(labels, l).toContain(l);
    }
  });

  it('a PRO extra appears exactly when its temporary FREE unlock is switched off', () => {
    const on = { measurementsEconomy: true, estimateImport: true, receiptReading: true };
    expect(proExtras(on)).toEqual([]);
    expect(proExtras({ ...on, estimateImport: false })).toEqual(['estimateImport']);
    expect(proExtras({ measurementsEconomy: false, estimateImport: false, receiptReading: false }))
      .toEqual(['measurementsEconomy', 'estimateImport', 'receiptReading']);
    // Today every unlock is on: the PRO card names no extra, so it promises nothing FREE already has.
    renderLanding();
    expect(document.body.textContent).not.toContain('Також:');
    expect(screen.getAllByText(/^PRO$/).length).toBeGreaterThanOrEqual(1);
  });

  it('reviews: the summary from /summary, words first, three cards and «Ще відгуки»', async () => {
    stubReviews([
      review({ authorName: 'А. Б.' }),
      review({ authorName: 'В. Г.', text: 'Зручно' }),
      review({ authorName: 'Д. Е.' }),
      review({ authorName: 'Є. Ж.', text: 'Швидко' }),
    ], { count: 17, average: 4.8 });
    renderLanding();

    expect(await screen.findByText('★ 4,8 з 5 — оцінка майстрів')).toBeTruthy();
    expect(screen.getByText(/17 відгуків/)).toBeTruthy();
    const names = [...document.querySelectorAll('figure .font-bold')].map((n) => n.textContent);
    expect(names).toEqual(['В. Г.', 'Є. Ж.', 'А. Б.']);
    screen.getByRole('button', { name: 'Ще відгуки' }).click();
    expect(await screen.findByText('Д. Е.')).toBeTruthy();
  });

  it('Ліга майстрів: the agreed words, one link out in a new tab, counted; the footer links it too', () => {
    renderLanding();
    expect(screen.getByText('Majstr — партнер Ліги майстрів України')).toBeTruthy();
    expect(screen.getByText('НАШ ПАРТНЕР')).toBeTruthy();
    expect(screen.getByAltText('Ліга майстрів України').getAttribute('src')).toBe('/landing/liga-logo.png');
    const cta = screen.getByRole('link', { name: /Дізнатися про Лігу/ });
    expect(cta.getAttribute('href')).toBe('https://ligamaistriv.com.ua/');
    expect(cta.getAttribute('target')).toBe('_blank');
    expect(cta.getAttribute('rel')).toBe('noopener noreferrer');
    expect(cta.getAttribute('data-track')).toBe('liga:site');
    expect(screen.getByRole('link', { name: 'Ліга майстрів України' }).getAttribute('href')).toBe('https://ligamaistriv.com.ua/');
  });

  it('after the design review: no hand-drawn accent over the photo, no button under the steps, no stock photos', () => {
    renderLanding();
    expect(screen.queryByText('Кошторис за 5 хвилин')).toBeNull();
    expect(document.querySelector('[data-track="how:register"]')).toBeNull();
    expect(document.querySelector('img[src*="card-master"], img[src*="card-brigadir"], img[src*="card-client"]')).toBeNull();
    // The badge stays: it says what the product is, the H1 what it gives.
    expect(screen.getByText('Програма для кошторису ремонту — з телефона')).toBeTruthy();
  });

  it('the search phrases are verbatim: «програма для кошторису ремонту», «кошторис онлайн», «з телефона» (SEO 2026-12-22)', () => {
    renderLanding();
    const h1 = document.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim();
    expect(h1).toBe("Кошторис онлайн для клієнта за 5 хвилин — просто на об'єкті");
    const html = indexHtml();
    expect(html).toContain('<title>Програма для кошторису ремонту з телефона — кошторис онлайн | Majstr (Майстер Про)</title>');
    const description = /name="description"\s+content="([^"]+)"/.exec(html)?.[1] ?? '';
    expect(description).toContain('Програма для кошторису ремонту');
    expect(description).toContain('кошторис онлайн');
    expect(description.length).toBeLessThanOrEqual(160);
  });

  it('the Organization structured data names the same live profiles the footer links', () => {
    const blocks = [...indexHtml().matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map((m) => JSON.parse(m[1]) as { '@type': string; sameAs?: string[] });
    expect(blocks.find((b) => b['@type'] === 'Organization')?.sameAs).toEqual([
      'https://www.youtube.com/@majstrpro', 'https://t.me/majstr_pro',
      'https://www.instagram.com/majstr.pro/', 'https://www.facebook.com/profile.php?id=61595872487930',
    ]);
  });

  it('the footer links every live social page, in a new tab', () => {
    renderLanding();
    for (const [name, href] of [
      ['Majstr на YouTube', 'https://www.youtube.com/@majstrpro'],
      ['Majstr в Instagram', 'https://www.instagram.com/majstr.pro/'],
      ['Majstr у Facebook', 'https://www.facebook.com/profile.php?id=61595872487930'],
    ]) {
      const link = screen.getByRole('link', { name });
      expect(link.getAttribute('href')).toBe(href);
      expect(link.getAttribute('target')).toBe('_blank');
    }
  });

  it('the footer links the public offer beside the privacy policy (both landings share it)', () => {
    renderLanding();
    expect(screen.getByRole('link', { name: 'Публічна оферта' }).getAttribute('href')).toBe('/oferta');
    expect(screen.getByRole('link', { name: 'Політика конфіденційності' }).getAttribute('href')).toBe('/privacy');
  });

  it('no published review — no block and no empty space', async () => {
    stubReviews([], { count: 0, average: null });
    renderLanding();
    await Promise.resolve();
    expect(document.getElementById('reviews')).toBeNull();
  });

  it('withWordsFirst keeps the server order inside each group', () => {
    const rows = [review({ authorName: '1' }), review({ authorName: '2', text: 'x' }), review({ authorName: '3', text: 'y' })];
    expect(withWordsFirst(rows).map((r) => r.authorName)).toEqual(['2', '3', '1']);
  });

  it('the previous landing still renders — one line brings it back', () => {
    render(<MemoryRouter><LandingV1 /></MemoryRouter>);
    expect(screen.getByText('Професійний вигляд і повний контроль')).toBeTruthy();
  });
});
