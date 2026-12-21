import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { SAMPLE_ACT_META, SAMPLE_CLIENT, SAMPLE_CONTRACTOR, SAMPLE_ESTIMATE_META, SAMPLE_PDF, sampleDocsJson } from './sampleDocs.ts';

/**
 * The sample PDFs are the app's own estimate and act PDFs, rendered by the backend from src/seo/sample-docs.json
 * (SamplePdfsIntegrationTest) and served as static files (iteration-public-pages). This is the drift check:
 * page data → JSON → PDF, each link compared, so a page and its PDF cannot say different things.
 */
const root = path.resolve(__dirname, '../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const lf = (text: string) => text.replace(/\r\n/g, '\n');

describe('the sample PDFs say what the pages say', () => {
  it('sample-docs.json is the pages\' data — run `npm run samples:json` when a page changes', () => {
    expect(lf(read('src/seo/sample-docs.json'))).toBe(sampleDocsJson());
  });

  it.each([['estimate', SAMPLE_PDF.estimate], ['act', SAMPLE_PDF.act]])(
    'the %s PDF was rendered from exactly that JSON (its hash in the keywords) — else re-render it',
    async (_kind, url) => {
      const file = path.join(root, 'public', url);
      expect(existsSync(file), `${url} is missing — render it with SamplePdfsIntegrationTest`).toBe(true);
      // Base64, not a Buffer: jsdom's realm does not see Node's Uint8Array as its own.
      const pdf = await PDFDocument.load(readFileSync(file).toString('base64'), { updateMetadata: false });
      const hash = createHash('sha256').update(lf(read('src/seo/sample-docs.json')), 'utf8').digest('hex');
      expect(pdf.getKeywords()).toBe(`sample-docs:${hash}`);
    },
  );

  it('the pages print the same header facts the PDFs are rendered with', () => {
    const act = read('zrazok-akta.html');
    const [y, m, d] = SAMPLE_ACT_META.date.split('-');
    expect(act).toContain(`<dd>${d}.${m}.${y}</dd>`);
    const from = SAMPLE_ACT_META.from.split('-').reverse().join('.');
    const to = SAMPLE_ACT_META.to.split('-').reverse().join('.');
    expect(act).toContain(`з ${from} по ${to}`);
    expect(act).toContain(`<dd>${SAMPLE_ACT_META.place}</dd>`);
    expect(act).toContain(`<dd>${SAMPLE_ACT_META.object}</dd>`);
    expect(act).toContain(SAMPLE_CONTRACTOR.legalName);
    expect(act).toContain(SAMPLE_CLIENT);
    const estimate = read('zrazok-koshtorysu.html');
    expect(estimate).toContain(`<dd>${SAMPLE_ESTIMATE_META.object}</dd>`);
    expect(estimate).toContain(SAMPLE_ESTIMATE_META.terms);
  });

  it('each sample offers its PDF and sign-up right under the intro — no sign-up, no email for the PDF', () => {
    for (const [file, url] of [['zrazok-koshtorysu.html', SAMPLE_PDF.estimate], ['zrazok-akta.html', SAMPLE_PDF.act]]) {
      const html = read(file);
      const lede = html.indexOf('class="seo-lede"');
      const top = html.indexOf('class="seo-cta-top" data-cta');
      expect(top, file).toBeGreaterThan(lede);
      expect(top, file).toBeLessThan(html.indexOf('class="seo-doc"'));
      // The act page names its filled sample «Заповнений зразок» beside the blank (iteration-seo-gsc-2026-12).
      const label = file === 'zrazok-akta.html' ? '⬇ Заповнений зразок (PDF)' : '⬇ Завантажити зразок (PDF)';
      expect(html).toContain(`<a href="${url}" download class="seo-pdf-button" data-track="pdf">${label}</a>`);
      expect(html).toContain('<a href="/register" class="seo-cta-button" data-track="cta:top">Скласти свій онлайн →</a>');
    }
  });

  it('the act now has its sign-up right after the table, as the estimate does', () => {
    const html = read('zrazok-akta.html');
    const afterDoc = html.slice(html.indexOf('</section>', html.indexOf('class="seo-doc"')));
    expect(afterDoc.indexOf('data-track="act:after-table"')).toBeGreaterThan(-1);
    expect(afterDoc.indexOf('data-track="act:after-table"')).toBeLessThan(afterDoc.indexOf('<section'));
  });

  it('the PDFs stay out of the sitemap', () => {
    expect(read('public/sitemap.xml')).not.toMatch(/\.pdf/);
  });
});

describe('every public page has the phone sticky button, and the static pages carry the touch block', () => {
  const pages = ['zrazok-koshtorysu.html', 'zrazok-akta.html', 'kalkulyator-plytky.html', 'kalkulyator-gipsokartonu.html',
    'kalkulyator-shtukaturky.html', 'kalkulyator-styazhky.html', 'kalkulyator-ploshchi-stin.html'];

  it.each(pages)('%s: one bar, hidden until the script shows it, its inline offers marked', (file) => {
    const html = read(file);
    expect(html.match(/data-sticky-cta hidden/g)).toHaveLength(1);
    expect(html).toMatch(/<div class="seo-sticky-cta" data-sticky-cta hidden>\s*<a href="\/register" class="seo-cta-button" data-track="sticky"/);
    expect(html).toContain('<section class="seo-cta" data-cta>');
  });

  it('the calculators\' bar carries the calculation into sign-up', () => {
    for (const file of pages.filter((p) => p.startsWith('kalkulyator-') && p !== 'kalkulyator-ploshchi-stin.html')) {
      expect(read(file), file).toMatch(/data-track="sticky" data-carry>Зробити кошторис для клієнта →/);
    }
  });

  it('seo.css: a press never starts a selection, a field still takes a caret, the bar pads the page', () => {
    const css = read('src/seo/seo.css');
    expect(css).toContain('touch-action: manipulation');
    expect(css).toContain('-webkit-touch-callout: none');
    expect(css).toMatch(/\.seo-cta-button, \.seo-pdf-button, \.seo-share-button \{\s*-webkit-touch-callout: none; -webkit-user-select: none; user-select: none;/);
    expect(css).toMatch(/textarea \{\s*-webkit-user-select: text; user-select: text;/);
    expect(css).toMatch(/@media \(max-width: 640px\) \{\s*\/\*[^*]*\*\/\s*\.seo-page\.seo-with-sticky \{ padding-bottom: calc\(76px \+ env\(safe-area-inset-bottom\)\); \}/);
  });
});
