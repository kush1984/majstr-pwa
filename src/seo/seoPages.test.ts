import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { seoCalcTables, materialText, exampleText, profileText, areaFigures, escapeHtml, geometryItems } from '../../scripts/seo-pages-plugin.ts';
import { LAYOUT_CASES, layoutCase, layoutCaseById, layoutCaseText, layoutTableHtml } from './tileLayoutCases.ts';
import { PLAN_SHAPES, WALL_AREA_CASES, wallArea } from './wallArea.ts';
import { SHAPES } from '@/lib/shapes.ts';
import type { CalcSnapshot } from '../../scripts/seo-calc-cases.ts';

/**
 * The public calculator pages, read as TEXT — what a bot without JavaScript gets. They are
 * separate documents (not app routes), so no React test can see them.
 */
const root = path.resolve(__dirname, '../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const PAGES = [
  { file: 'kalkulyator-plytky.html', kind: 'TILE', h1: 'Калькулятор плитки онлайн — скільки плитки, клею й затирки купити', url: 'https://majstr.pro/kalkulyator-plytky' },
  { file: 'kalkulyator-gipsokartonu.html', kind: 'DRYWALL', h1: 'Калькулятор гіпсокартону — розрахунок профілю, листів і саморізів', url: 'https://majstr.pro/kalkulyator-gipsokartonu' },
  { file: 'kalkulyator-shtukaturky.html', kind: 'PLASTER', h1: 'Калькулятор штукатурки — скільки мішків купити на стіни', url: 'https://majstr.pro/kalkulyator-shtukaturky' },
  { file: 'kalkulyator-styazhky.html', kind: 'SCREED', h1: 'Калькулятор стяжки та наливної підлоги — скільки мішків суміші купити', url: 'https://majstr.pro/kalkulyator-styazhky' },
  { file: 'kalkulyator-betonu.html', kind: 'CONCRETE', h1: 'Калькулятор бетону — скільки кубів на фундамент: стрічка, плита, стовпчики', url: 'https://majstr.pro/kalkulyator-betonu' },
  { file: 'kalkulyator-gazobloku.html', kind: 'GAS_BLOCK', h1: 'Калькулятор газоблоку — скільки блоків, кубів і клею на стіни', url: 'https://majstr.pro/kalkulyator-gazobloku' },
] as const;
/** The wall-area page asks no server and prints no snapshot — geometry only, from src/seo/wallArea.ts. */
const WALL_AREA_PAGE = { file: 'kalkulyator-ploshchi-stin.html', h1: 'Калькулятор площі стін за розмірами кімнати — з вікнами й дверима', url: 'https://majstr.pro/kalkulyator-ploshchi-stin' };
const ALL_PAGES = [...PAGES, WALL_AREA_PAGE];

const snapshot = JSON.parse(read('src/seo/calc-snapshot.json')) as CalcSnapshot;

interface FaqBlock {
  '@type': string;
  mainEntity?: { name: string; acceptedAnswer: { text: string } }[];
}

/** The page as the build emits it: the snapshot table printed in. */
function built(file: string): string {
  const plugin = seoCalcTables(root);
  const hook = plugin.transformIndexHtml as { handler: (html: string) => string };
  return hook.handler(read(file));
}

describe.each(ALL_PAGES)('$file', (page) => {
  it('carries its H1, «Як ми рахуємо», the CTA and the note in the raw HTML', () => {
    const html = read(page.file);
    expect(html).toContain(`<h1>${page.h1}</h1>`);
    expect(html).toContain('<h2>Як ми рахуємо</h2>');
    expect(html).toContain('href="/register"');
    expect(html).toContain('Розрахунок орієнтовний');
    expect(html).toContain(`<link rel="canonical" href="${page.url}" />`);
  });

  it('its final sign-up button is named for the visit statistics (calc:final)', () => {
    expect(read(page.file)).toMatch(/<a href="\/register" class="seo-cta-button" data-track="calc:final">/);
  });

  it('describes itself as a WebPage with breadcrumbs, and claims no FAQ it does not show — word for word', () => {
    const html = read(page.file);
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map((m) => JSON.parse(m[1]) as FaqBlock);
    const faq = /<div class="seo-faq">([\s\S]*?)<\/div>/.exec(html)?.[1];
    expect(blocks.map((b) => b['@type'])).toEqual(
      faq ? ['WebPage', 'BreadcrumbList', 'FAQPage'] : ['WebPage', 'BreadcrumbList']);
    if (!faq) return;
    const shown = [...faq.matchAll(/<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>/g)].map((m) => [m[1], m[2]]);
    const claimed = (blocks[2].mainEntity ?? []).map((q) => [q.name, q.acceptedAnswer.text]);
    expect(claimed).toEqual(shown);
  });

  it('has its own 1200 × 630 link preview', () => {
    const html = read(page.file);
    expect(html).toMatch(/og:image" content="https:\/\/majstr\.pro\/og\/og-[a-z-]+\.png"/);
    expect(html).toContain('<meta property="og:image:width" content="1200" />');
    expect(html).toContain('summary_large_image');
  });

  it('links every OTHER calculator page from its footer, and not itself', () => {
    const footer = /<footer class="seo-footer">([\s\S]*?)<\/footer>/.exec(read(page.file))?.[1] ?? '';
    for (const other of ALL_PAGES) {
      const href = `href="${new URL(other.url).pathname}"`;
      if (other.file === page.file) expect(footer).not.toContain(href);
      else expect(footer, other.file).toContain(href);
    }
  });
});

describe.each(PAGES)('$file', (page) => {
  it('prints every typical case from the snapshot — no figure typed by hand', () => {
    const html = built(page.file);
    const rows = snapshot.rows.filter((r) => r.calculator === page.kind);
    expect(rows.length).toBeGreaterThanOrEqual(4);
    for (const row of rows) {
      expect(html).toContain(row.label);
      for (const g of geometryItems(row)) expect(html).toContain(escapeHtml(g.value));
      for (const m of row.materials) expect(html).toContain(materialText(m));
    }
    expect(html).not.toContain('<!--SEO_TABLE:');
    expect(html).not.toContain('<!--SEO_EXAMPLE:');
  });

  it("prints only OUR norms — no example carries a visitor's own norm", () => {
    for (const row of snapshot.rows) expect(row.inputs, row.label).not.toHaveProperty('ownNorm');
  });

  it('runs the calculator it names', () => {
    expect(read(page.file)).toContain(`<body data-calculator="${page.kind}" class="seo-page">`);
  });

  it('invites keeping his own norms next to the CTA', () => {
    expect(read(page.file)).toContain("Збережи свої норми — і застосунок рахуватиме під тебе на кожному об'єкті.");
  });

  it('promises nothing the app does not have', () => {
    const text = read(page.file).toLowerCase();
    for (const word of ['команд', 'компаній', 'аналітик', 'відгук']) {
      expect(text, `«${word}»`).not.toContain(word);
    }
  });
});

describe('kalkulyator-plytky.html', () => {
  it('answers «скільки плитки» in its first paragraph, from the snapshot — the bathroom example', () => {
    const lede = /<p class="seo-lede">([\s\S]*?)<\/p>/.exec(built('kalkulyator-plytky.html'))?.[1] ?? '';
    const bath = snapshot.rows.find((r) => r.id === 'bath');
    if (!bath) throw new Error('calc-snapshot.json has no «bath» case');
    expect(bath.materials[0]?.name).toMatch(/^Плитка 300×600/);
    expect(lede).toContain('2×1,7 м');
    expect(lede).toContain(exampleText(bath));
  });

  it('prints the layout examples the engine itself counts — in the first paragraph and the table', () => {
    const html = built('kalkulyator-plytky.html');
    const lede = /<p class="seo-lede">([\s\S]*?)<\/p>/.exec(html)?.[1] ?? '';
    expect(lede).toContain(escapeHtml(layoutCaseText(layoutCaseById('bath'))));
    expect(html).toContain(layoutTableHtml(LAYOUT_CASES, escapeHtml));
    expect(html).not.toContain('<!--SEO_LAYOUT_');
    // The bath by area here is the very figure the snapshot table prints for it.
    const bath = snapshot.rows.find((r) => r.id === 'bath');
    expect(layoutCase(layoutCaseById('bath')).byArea).toBe(bath?.materials[0].packages);
    // …because both count the same walls: the area the paragraph names is the layout case's own.
    expect(layoutCase(layoutCaseById('bath')).area).toBe(bath?.inputs.area);
    expect(lede).toContain('17,1 м²');
  });

  it("lays the tile out wall by wall in the browser, inside the one form — the app's own engine, its own script", () => {
    const html = read('kalkulyator-plytky.html');
    const form = /<form id="calc"[\s\S]*?<\/form>/.exec(html)?.[0] ?? '';
    expect(form).toContain('<input type="radio" name="mode" value="AREA" /> За площею + запас');
    expect(form).toContain('<input type="radio" name="mode" value="LAYOUT" checked /> По розкладці на стінах');
    expect(form).toContain('<div id="layout-section" data-show="mode:LAYOUT">');
    expect(form).toContain('<div id="layout" class="seo-tl"></div>');
    expect(html).toContain('<script type="module" src="/src/seo/tileLayoutPage.ts"></script>');
    const script = read('src/seo/tileLayoutPage.ts');
    expect(script).toContain("from '@/lib/tileLayout.ts'");
    expect(script).toContain("from '@/features/materials/tileLayoutModel.ts'");
  });

  it('asks straight or diagonal, says what diagonal adds, and takes an optional box size', () => {
    const html = read('kalkulyator-plytky.html');
    expect(html).toContain('name="layout" value="DIAGONAL"');
    expect(html).toContain('По діагоналі більше підрізки — додаємо 5 % до вашого запасу.');
    expect(html).toMatch(/name="boxArea" inputmode="decimal"/);
  });
});

describe.each([
  { file: 'kalkulyator-shtukaturky.html', id: 'plaster-room', mix: /^Штукатурка гіпсова/ },
  { file: 'kalkulyator-styazhky.html', id: 'screed-room', mix: /^Стяжка цементна/ },
])('$file', ({ file, id, mix }) => {
  it('quotes its room example in the first paragraph, from the snapshot', () => {
    const lede = /<p class="seo-lede">([\s\S]*?)<\/p>/.exec(built(file))?.[1] ?? '';
    const row = snapshot.rows.find((r) => r.id === id);
    if (!row) throw new Error(`calc-snapshot.json has no «${id}» case`);
    expect(row.materials[0]?.name).toMatch(mix);
    expect(lede).toContain(exampleText(row));
  });

  it('says what it does NOT count — the beacons', () => {
    expect(read(file)).toContain('<b>Чого калькулятор не рахує</b>');
    expect(read(file)).toContain('<b>маяки</b>');
  });

  it("points to the visitor's own bag norm in «Як ми рахуємо», under the name the result uses", () => {
    expect(read(file)).toContain('«Своя норма з мішка»');
  });
});

describe('kalkulyator-ploshchi-stin.html', () => {
  const rect = (a: number, b: number) => ({ shape: 'rect' as const, values: { a, b } });

  it('nets the openings out of the walls, and the doorways out of the skirting', () => {
    expect(wallArea({
      plan: rect(4, 3), height: 2.7,
      windows: [{ width: 1.4, height: 1.5, count: 1 }],
      doors: [{ width: 0.8, height: 2, count: 1 }],
    })).toEqual({
      perimeter: 14, wallsGross: 37.8, windows: 2.1, doors: 1.6, wallsNet: 34.1, floor: 12, skirting: 13.2,
    });
  });

  it('counts N openings of one size N times, and never goes below zero', () => {
    const r = wallArea({ plan: rect(5, 4), height: 2.7, windows: [{ width: 1.4, height: 1.5, count: 2 }], doors: [] });
    expect(r?.windows).toBe(4.2);
    expect(r?.wallsNet).toBe(44.4);
    expect(r?.skirting).toBe(18);
    expect(wallArea({ plan: rect(1, 1), height: 1, windows: [{ width: 3, height: 3, count: 1 }], doors: [] })?.wallsNet).toBe(0);
  });

  it('an L-shaped room has the walls of its overall rectangle, and the floor minus the cut-out', () => {
    const r = wallArea({
      plan: { shape: 'lshape', values: { A: 5, B: 4, a: 2, b: 1.5 } }, height: 2.7,
      windows: [{ width: 1.4, height: 1.5, count: 2 }], doors: [{ width: 0.8, height: 2, count: 1 }],
    });
    expect(r).toEqual({
      perimeter: 18, wallsGross: 48.6, windows: 4.2, doors: 1.6, wallsNet: 42.8, floor: 17, skirting: 17.2,
    });
  });

  it('a cut corner adds its slanted wall — and reports it for the tape', () => {
    const r = wallArea({ plan: { shape: 'cut', values: { a: 4, b: 3, c: 3, d: 2 } }, height: 2.5, windows: [], doors: [] });
    expect(r?.slope).toBe(1.41);
    expect(r?.perimeter).toBe(13.41);
    expect(r?.floor).toBe(11.5);
  });

  it('refuses a plan that makes no room', () => {
    expect(wallArea({ plan: { shape: 'lshape', values: { A: 5, B: 4, a: 6, b: 1 } }, height: 2.7, windows: [], doors: [] })).toBeNull();
  });

  it("offers only the plans a ROOM has, each with the app's letters", () => {
    const html = read(WALL_AREA_PAGE.file);
    for (const shape of PLAN_SHAPES) {
      expect(html).toContain(`name="shape" value="${shape}"`);
      const group = new RegExp(`data-plan="${shape}"[^>]*>([\\s\\S]*?)</div>`).exec(html)?.[1] ?? '';
      const named = [...group.matchAll(/name="([a-z]+)-([A-Za-z])"/g)].map((m) => m[2]);
      const tags = [...group.matchAll(/<b class="seo-tag">([A-Za-z])<\/b>/g)].map((m) => m[1]);
      expect(named, shape).toEqual(SHAPES[shape].variants.d.fields.map((f) => f.key));
      expect(tags, shape).toEqual(SHAPES[shape].variants.d.fields.map((f) => f.tag));
    }
  });

  it('prints every typical room from the same function the form runs — no figure typed by hand', () => {
    const html = built(WALL_AREA_PAGE.file);
    expect(WALL_AREA_CASES.length).toBeGreaterThanOrEqual(4);
    for (const c of WALL_AREA_CASES) {
      expect(html).toContain(c.label);
      for (const f of areaFigures(c)) expect(html).toContain(f);
    }
    expect(html).not.toContain('<!--SEO_AREA_');
  });

  it('answers in its first paragraph — the 3×4 room the plaster page quotes as «близько 34 м²»', () => {
    const lede = /<p class="seo-lede">([\s\S]*?)<\/p>/.exec(built(WALL_AREA_PAGE.file))?.[1] ?? '';
    expect(lede).toContain('стіни без вікон і дверей — 34,1 м²');
    expect(read('kalkulyator-shtukaturky.html')).toContain('близько 34 м²');
  });

  it('runs in the browser — no server call, its own script', () => {
    const html = read(WALL_AREA_PAGE.file);
    expect(html).toContain('<script type="module" src="/src/seo/wallAreaPage.ts"></script>');
    expect(read('src/seo/wallAreaPage.ts')).not.toContain('fetch(');
  });

  it('says what it does NOT count — the reveals', () => {
    expect(read(WALL_AREA_PAGE.file)).toContain('<b>Чого калькулятор не рахує</b>: <b>укоси</b>');
  });

  it('the plaster page sends the visitor here for the area', () => {
    expect(read('kalkulyator-shtukaturky.html')).toContain('<a href="/kalkulyator-ploshchi-stin">');
  });
});

describe('the pages are reachable', () => {
  it('sitemap.xml lists every page, and llms.txt links every page', () => {
    for (const page of ALL_PAGES) {
      expect(read('public/sitemap.xml')).toContain(`<loc>${page.url}</loc>`);
      expect(read('public/llms.txt')).toContain(page.url);
    }
  });

  /**
   * The trap: the service worker answers EVERY navigation with the cached SPA shell, so a returning
   * visitor's /kalkulyator-plytky would open the landing page. Read as text, like swUpdate.test.ts.
   */
  it('the service worker does not swallow them — and still serves the app everywhere else', () => {
    const sw = read('src/sw.ts');
    const literal = /const NAVIGATION_DENYLIST = \[([^\]]*)\];/.exec(sw)?.[1] ?? '';
    const denylist = [...literal.matchAll(/\/((?:\\\/|[^/,])+)\//g)].map((m) => new RegExp(m[1]));
    expect(sw).toContain('denylist: NAVIGATION_DENYLIST');
    const swallowed = (url: string) => !denylist.some((re) => re.test(url));
    expect(swallowed('/kalkulyator-plytky')).toBe(false);
    for (const page of ALL_PAGES) {
      expect(swallowed(new URL(page.url).pathname), page.url).toBe(false);
    }
    expect(swallowed('/api/projects')).toBe(false);
    for (const appUrl of ['/', '/login', '/projects/123', '/estimates/abc', '/finance']) {
      expect(swallowed(appUrl), appUrl).toBe(true);
    }
  });

  it('vite builds every page as its own document', () => {
    const config = read('vite.config.ts');
    for (const page of ALL_PAGES) {
      const name = page.file.replace(/\.html$/, '');
      expect(config).toContain(`'${name}': path.resolve(__dirname, '${page.file}')`);
    }
  });

  it('the landing footer links every calculator page', () => {
    const landing = read('src/features/landing/parts.tsx');
    for (const page of ALL_PAGES) expect(landing).toContain(`href="${new URL(page.url).pathname}"`);
  });

  it('every page has its link-preview card on disk', () => {
    for (const page of ALL_PAGES) {
      const image = /og:image" content="https:\/\/majstr\.pro(\/og\/[a-z-]+\.png)"/.exec(read(page.file))?.[1];
      expect(image, page.file).toBeDefined();
      expect(existsSync(path.join(root, 'public', image ?? '')), image).toBe(true);
    }
  });
});

/** «розрахунок профілю для гіпсокартону» (Search Console, 43 impressions, 0 clicks) — the page answers it. */
describe('kalkulyator-gipsokartonu — розрахунок профілю', () => {
  const html = read('kalkulyator-gipsokartonu.html');

  it('says «розрахунок профілю» in its title, description and H1', () => {
    expect(/<title>([^<]*)<\/title>/.exec(html)?.[1]).toContain('розрахунок профілю');
    expect(/name="description" content="([^"]*)"/.exec(html)?.[1]).toContain('Розрахунок профілю');
    expect(html).toContain('<h2>Розрахунок профілю для гіпсокартону</h2>');
  });

  it('quotes the profile from the SAME snapshot the calculator answers with — no figure typed by hand', () => {
    const page = built('kalkulyator-gipsokartonu.html');
    for (const id of ['drywall-ceiling', 'drywall-wall']) {
      const row = snapshot.rows.find((r) => r.id === id);
      expect(row, id).toBeDefined();
      expect(page).toContain(profileText(row!));
    }
    expect(profileText(snapshot.rows.find((r) => r.id === 'drywall-ceiling')!)).toMatch(/^стеля .*профіль CD .* — \d+ м\.п\., профіль UD .* — \d+ м\.п\.$/);
    expect(page).not.toContain('<!--SEO_PROFILE:');
  });

  it('uses the word in its natural forms', () => {
    for (const form of ['профіль', 'профілю', 'профілів']) {
      expect(new RegExp(`(?<![а-яіїєґ])${form}(?![а-яіїєґ])`, 'i').test(html), form).toBe(true);
    }
  });
});

describe('kalkulyator-betonu.html and kalkulyator-gazobloku.html', () => {
  it('say plainly what they do not count, under the result and in the text (owner, 2026-12-21)', () => {
    expect(read('src/seo/calcPage.ts')).toContain('Арматура — за проєктом фундаменту, цей калькулятор її не рахує.');
    expect(read('src/seo/calcPage.ts')).toContain('Армування кладки — за проєктом або інструкцією виробника блоків; тут не рахується.');
    expect(read('kalkulyator-betonu.html')).toContain('<b>Чого калькулятор не рахує</b>: <b>арматуру</b>');
    expect(read('kalkulyator-gazobloku.html')).toContain('<b>Чого калькулятор не рахує</b>: <b>армування кладки</b>');
  });

  it('open with a case from the snapshot — the m³ of a strip, the blocks of a house', () => {
    const strip = snapshot.rows.find((r) => r.id === 'concrete-strip');
    const house = snapshot.rows.find((r) => r.id === 'block-house');
    if (!strip || !house) throw new Error('calc-snapshot.json lacks «concrete-strip» or «block-house»');
    expect(built('kalkulyator-betonu.html')).toContain(exampleText(strip));
    expect(built('kalkulyator-gazobloku.html')).toContain(exampleText(house));
    expect(house.geometry?.blocks).toBeGreaterThan(0);
  });

  it('offer the block thicknesses and sizes that are sold, and «інша» beside each', () => {
    const html = read('kalkulyator-gazobloku.html');
    for (const mm of [75, 100, 150, 200, 250, 300, 375, 400]) expect(html).toContain(`<option value="${mm}"`);
    for (const size of ['600x200', '625x200', '600x250', '625x250']) expect(html).toContain(`<option value="${size}"`);
    expect(html).toContain('<option value="OTHER">Інша</option>');
    expect(html).toContain('<option value="OTHER">Інший</option>');
  });
});
