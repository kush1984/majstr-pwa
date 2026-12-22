import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { TRADE_PAGES, isTradeWork, pickPositions } from './tradePages.ts';
import { renderTradePage, tradeTitle, tradeUrl, worksCount, type TradeSnapshotEntry } from './tradePageHtml.ts';

// The «Кошторис … робіт» pages and /programa-dlya-koshtorysu (iteration-seo-pages): generated, never edited by
// hand; every question shown is the FAQPage's word for word; each page is wired into the build, the service
// worker's denylist and the sitemap, and the pages link each other.

const root = path.resolve(__dirname, '..', '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const snapshot = JSON.parse(read('src/seo/trade-snapshot.json')) as { trades: TradeSnapshotEntry[] };
const PROGRAM = 'programa-dlya-koshtorysu.html';

interface LdBlock {
  '@type': string;
  mainEntity?: { name: string; acceptedAnswer: { text: string } }[];
}

function faqParity(html: string) {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)]
    .map((m) => JSON.parse(m[1]) as LdBlock);
  expect(blocks.map((b) => b['@type'])).toEqual(['WebPage', 'BreadcrumbList', 'FAQPage']);
  const faq = /<div class="seo-faq">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '';
  const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const shown = [...faq.matchAll(/<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>/g)].map((m) => [unescape(m[1]), unescape(m[2])]);
  const claimed = (blocks[2].mainEntity ?? []).map((q) => [q.name, q.acceptedAnswer.text]);
  expect(shown.length).toBeGreaterThanOrEqual(3);
  expect(claimed).toEqual(shown);
}

describe.each(TRADE_PAGES)('koshtorys/$slug.html', (page) => {
  const file = `koshtorys/${page.slug}.html`;
  const entry = snapshot.trades.find((t) => t.trade === page.trade);

  it('is exactly what the generator writes from the snapshot — run npm run seo:trades after any change', () => {
    expect(entry, `${page.trade} missing from trade-snapshot.json`).toBeDefined();
    expect(read(file)).toBe(renderTradePage(page, entry!));
  });

  it('follows the title pattern, has its own canonical and the FAQ the JSON-LD claims', () => {
    const html = read(file);
    expect(tradeTitle(page)).toMatch(/^Кошторис .+ з телефона — Majstr$/);
    expect(html).toContain(`<title>${tradeTitle(page)}</title>`);
    expect(html).toContain(`<link rel="canonical" href="${tradeUrl(page)}" />`);
    faqParity(html);
  });

  it('lists 15–25 library works, none of them a price, and the bundle only where the library ships one', () => {
    expect(entry!.rows.length).toBeGreaterThanOrEqual(15);
    expect(entry!.rows.length).toBeLessThanOrEqual(25);
    expect(entry!.rows.every(isTradeWork)).toBe(true);
    const table = /<table class="seo-table">([\s\S]*?)<\/table>/.exec(read(file))?.[1] ?? '';
    expect(table).not.toMatch(/₴|грн/);
    expect(entry!.bundle == null).toBe(page.bundle == null);
  });

  it('a trade without a bundle shows its typical job from the library instead, and its own questions', () => {
    if (page.bundle != null) return;
    expect(page.example, `${page.trade} needs an example`).toBeDefined();
    expect(entry!.example?.map((e) => e.name)).toEqual(page.example!.names);
    expect(page.faq?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(read(file)).toContain(`<h2>Приклад: «${page.example!.title}»</h2>`);
  });

  it('links every other trade page and the program page', () => {
    const html = read(file);
    for (const other of TRADE_PAGES) {
      if (other.slug !== page.slug) expect(html).toContain(`href="/koshtorys/${other.slug}"`);
    }
    expect(html).toContain('href="/programa-dlya-koshtorysu"');
    for (const c of page.calculators) expect(existsSync(path.join(root, `${c.href.slice(1)}.html`)), c.href).toBe(true);
  });
});

describe(PROGRAM, () => {
  it('carries the query in its title and H1, and the FAQ the JSON-LD claims', () => {
    const html = read(PROGRAM);
    expect(html).toContain('<title>Програма для кошторису ремонту — онлайн, з телефона | Majstr</title>');
    expect(html).toContain('<h1>Програма для кошторису ремонту — онлайн, з телефона</h1>');
    expect(html).toContain('<link rel="canonical" href="https://majstr.pro/programa-dlya-koshtorysu" />');
    faqParity(html);
  });

  it('shows real app screens that exist, and links every trade page, both samples and the calculators', () => {
    const html = read(PROGRAM);
    const shots = [...html.matchAll(/<img class="seo-shot" src="([^"]+)"/g)].map((m) => m[1]);
    expect(shots.length).toBeGreaterThanOrEqual(4);
    for (const src of shots) expect(existsSync(path.join(root, 'public', src)), src).toBe(true);
    for (const page of TRADE_PAGES) expect(html).toContain(`href="/koshtorys/${page.slug}"`);
    for (const href of ['/zrazok-koshtorysu', '/zrazok-akta', '/kalkulyator-plytky', '/kalkulyator-betonu']) {
      expect(html).toContain(`href="${href}"`);
    }
  });
});

describe('meta descriptions fit a search result (≤ 155 characters)', () => {
  const pages = [
    ...TRADE_PAGES.map((p) => `koshtorys/${p.slug}.html`), PROGRAM, 'index.html', 'zrazok-koshtorysu.html', 'zrazok-akta.html',
    'kalkulyator-plytky.html', 'kalkulyator-gipsokartonu.html', 'kalkulyator-shtukaturky.html', 'kalkulyator-styazhky.html',
    'kalkulyator-betonu.html', 'kalkulyator-gazobloku.html', 'kalkulyator-ploshchi-stin.html',
  ];
  it.each(pages)('%s', (file) => {
    const description = /name="description"\s+content="([^"]+)"/.exec(read(file))?.[1] ?? '';
    expect(description.length).toBeGreaterThan(50);
    expect(description.length).toBeLessThanOrEqual(155);
  });
});

describe('worksCount — the count reads in Ukrainian', () => {
  it.each([
    [1, '1 робота'], [2, '2 роботи'], [5, '5 робіт'], [11, '11 робіт'], [21, '21 робота'],
    [22, '22 роботи'], [182, '182 роботи'], [241, '241 робота'],
  ])('%i → %s', (n, text) => {
    expect(worksCount(n)).toBe(text);
  });

  it('no page prints a count in the wrong form', () => {
    for (const page of TRADE_PAGES) {
      const html = read(`koshtorys/${page.slug}.html`);
      for (const m of html.matchAll(/(\d+) (робота|роботи|робіт)(?![а-яіїєґ])/g)) {
        expect(`${m[1]} ${m[2]}`, page.slug).toBe(worksCount(Number(m[1])));
      }
    }
  });
});

describe('wiring', () => {
  it('every page is a build input, outside the app shell, and in the sitemap', () => {
    const vite = read('vite.config.ts');
    const sw = read('src/sw.ts');
    const sitemap = read('public/sitemap.xml');
    expect(vite).toContain("'programa-dlya-koshtorysu': path.resolve(__dirname, 'programa-dlya-koshtorysu.html')");
    expect(vite).toContain('TRADE_PAGES.map');
    expect(sw).toContain('/^\\/programa-dlya-koshtorysu/,');
    expect(sw).toContain('/^\\/koshtorys\\//,');
    expect(sitemap).toContain('<loc>https://majstr.pro/programa-dlya-koshtorysu</loc>');
    for (const page of TRADE_PAGES) expect(sitemap).toContain(`<loc>${tradeUrl(page)}</loc>`);
  });

  it('the home page links the program page and every trade page in its static copy too — read without JavaScript', () => {
    const shell = /<div id="root">([\s\S]*?)<\/div>\s*<script type="module"/.exec(read('index.html'))?.[1] ?? '';
    expect(shell).toContain('href="/programa-dlya-koshtorysu"');
    for (const page of TRADE_PAGES) expect(shell, page.slug).toContain(`href="/koshtorys/${page.slug}"`);
    expect(shell).toContain("Кошторис онлайн для клієнта за 5 хвилин — просто на об'єкті</h1>");
  });

  it('pickPositions takes the categories in turn, skips the shared rows and stops at the size', () => {
    const rows = [
      { category: 'A', name: 'a1', unit: 'M2' }, { category: 'A', name: 'a2', unit: 'M2' },
      { category: 'B', name: 'b1', unit: 'M2' }, { category: 'Організаційні послуги', name: 'x', unit: 'M3' },
      { category: 'B', name: 'Фасування сміття в мішки', unit: 'M3' }, { category: 'C', name: 'c1', unit: 'PERCENT' },
    ];
    expect(pickPositions(rows, 3).map((r) => r.name)).toEqual(['a1', 'b1', 'a2']);
  });
});
