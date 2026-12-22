import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * majstr.pro used to answer EVERY path with the landing (`/* /index.html 200`), so /api/, //feed/
 * and any typo were indexed as copies of it (SEO audit 2026-10). The app's routes are now LISTED in
 * `public/_redirects` and anything else is a real 404. The cost is that a new route must be listed
 * too — or a refresh, an email/push link or the monobank return lands on 404 — so this reads the
 * router and the rules as text and fails on a route nothing serves.
 */
const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
const redirects = read('public/_redirects');
const rules = redirects.split('\n')
  .map((l) => l.trim())
  .filter((l) => l !== '' && !l.startsWith('#'))
  .map((l) => l.split(/\s+/)[0]);

const served = (path: string) => rules.some((r) =>
  r.endsWith('/*') ? path.startsWith(r.slice(0, -1)) : r === path);

function appPaths(): string[] {
  const routerPaths = [...read('src/routes/routes.tsx').matchAll(/path: '([^']+)'/g)].map((m) => m[1]);
  const named = [...read('src/lib/config.ts').matchAll(/^\s+\w+: '(\/[^']*)'/gm)].map((m) => m[1]);
  const built = [...read('src/lib/config.ts').matchAll(/\(\w+: string\) => `(\/[^`$?]+)/g)].map((m) => m[1]);
  return [...routerPaths, ...named, ...built]
    .map((p) => p.replace(/:[A-Za-z]+/g, 'x'))
    .filter((p) => p !== '/' && p !== '*');
}

describe('public/_redirects — the app routes are served, nothing else is', () => {
  it('has no catch-all that hands the landing to any path', () => {
    expect(rules).not.toContain('/*');
  });

  it('serves every route the router knows', () => {
    const missing = appPaths().filter((p) => !served(p));
    expect(missing, `add to public/_redirects: ${missing.join(', ')}`).toEqual([]);
  });

  it('sends the partner alias to the landing with its ref and a UTM the visit counter reads, permanently', () => {
    expect(redirects).toMatch(/^\/liga\s+\/\?ref=liga&utm_source=liga\s+301$/m);
    expect(redirects).toMatch(/^\/liga\/\s+\/\?ref=liga&utm_source=liga\s+301$/m);
  });

  it('sends the addresses bots ask for to what exists, permanently', () => {
    const text = redirects.replace(/\r\n/g, '\n');
    expect(text).toMatch(/^\/about\s+\/\s+301$/m);
    expect(text).toMatch(/^\/sitemaps\.xml\s+\/sitemap\.xml\s+301$/m);
    expect(text).toMatch(/^\/sitemap\.txt\s+\/sitemap\.xml\s+301$/m);
  });

  it('ships a real not-found page that is never indexed', () => {
    expect(read('public/404.html')).toContain('<meta name="robots" content="noindex" />');
  });
});

describe('public/sitemap.xml', () => {
  it('lists only pages whose own canonical is their own URL', () => {
    const locs = [...read('public/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual([
      'https://majstr.pro/',
      'https://majstr.pro/kalkulyator-plytky',
      'https://majstr.pro/kalkulyator-gipsokartonu',
      'https://majstr.pro/kalkulyator-shtukaturky',
      'https://majstr.pro/kalkulyator-styazhky',
      'https://majstr.pro/kalkulyator-betonu',
      'https://majstr.pro/kalkulyator-gazobloku',
      'https://majstr.pro/kalkulyator-ploshchi-stin',
      'https://majstr.pro/zrazok-koshtorysu',
      'https://majstr.pro/zrazok-akta',
      'https://majstr.pro/programa-dlya-koshtorysu',
      'https://majstr.pro/koshtorys/plytka',
      'https://majstr.pro/koshtorys/elektryka',
      'https://majstr.pro/koshtorys/santekhnika',
      'https://majstr.pro/koshtorys/malyarni-roboty',
      'https://majstr.pro/koshtorys/gipsokarton',
      'https://majstr.pro/koshtorys/pidlogy',
      'https://majstr.pro/koshtorys/demontazh',
      'https://majstr.pro/koshtorys/budivelni-roboty',
      'https://majstr.pro/koshtorys/dveri-vikna',
      'https://majstr.pro/koshtorys/klimat',
      'https://majstr.pro/koshtorys/metalokonstruktsii',
    ]);
    expect(read('index.html')).toContain('<link rel="canonical" href="https://majstr.pro/" />');
    expect(read('kalkulyator-plytky.html')).toContain('href="https://majstr.pro/kalkulyator-plytky"');
    expect(read('kalkulyator-gipsokartonu.html')).toContain('href="https://majstr.pro/kalkulyator-gipsokartonu"');
    expect(read('kalkulyator-shtukaturky.html')).toContain('<link rel="canonical" href="https://majstr.pro/kalkulyator-shtukaturky" />');
    expect(read('kalkulyator-styazhky.html')).toContain('<link rel="canonical" href="https://majstr.pro/kalkulyator-styazhky" />');
    expect(read('kalkulyator-ploshchi-stin.html')).toContain('<link rel="canonical" href="https://majstr.pro/kalkulyator-ploshchi-stin" />');
    expect(read('kalkulyator-betonu.html')).toContain('<link rel="canonical" href="https://majstr.pro/kalkulyator-betonu" />');
    expect(read('kalkulyator-gazobloku.html')).toContain('<link rel="canonical" href="https://majstr.pro/kalkulyator-gazobloku" />');
    expect(read('kalkulyator-shtukaturky.html')).toContain('href="https://majstr.pro/kalkulyator-shtukaturky"');
    expect(read('kalkulyator-styazhky.html')).toContain('href="https://majstr.pro/kalkulyator-styazhky"');
  });
});

describe('the legal pages stay out of the search index', () => {
  it('/privacy and /oferta answer X-Robots-Tag: noindex — they are the landing document with its canonical', () => {
    const headers = read('public/_headers').replace(/\r\n/g, '\n');
    for (const path of ['/privacy', '/oferta']) {
      expect(headers, path).toMatch(new RegExp(`^${path}\n  X-Robots-Tag: noindex$`, 'm'));
    }
    expect(read('public/sitemap.xml')).not.toMatch(/privacy|oferta/);
  });

  it('the sign-in returns under /auth/ are closed in robots.txt and answer noindex', () => {
    const headers = read('public/_headers').replace(/\r\n/g, '\n');
    expect(headers).toMatch(/^\/auth\/\*\n {2}X-Robots-Tag: noindex$/m);
    expect(read('public/robots.txt')).toMatch(/^Disallow: \/auth\/$/m);
    expect(read('public/sitemap.xml')).not.toContain('/auth/');
  });
});
