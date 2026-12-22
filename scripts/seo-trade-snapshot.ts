// The trade pages' library rows, taken from the public endpoint — never typed by hand (iteration-seo-pages).
//
//   npm run seo:snapshot            also writes src/seo/trade-snapshot.json from the live endpoint
//   npm run seo:check               compares the file with the live endpoint; exit 1 on any drift
//
// SEO_API_BASE picks the backend (default http://localhost:8080). Take the snapshot from a backend whose
// database was built by the migrations alone (a fresh one, or prod) — a dev database drifts from the library.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TRADE_PAGES, pickPositions, type TradePosition } from '../src/seo/tradePages.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'src', 'seo', 'trade-snapshot.json');
const api = (process.env.SEO_API_BASE ?? 'http://localhost:8080').replace(/\/$/, '');
const check = process.argv.includes('--check');

interface Catalog {
  positions: TradePosition[];
  bundles: { name: string; description: string | null; steps: TradePosition[] }[];
}

const out = [];
for (const page of TRADE_PAGES) {
  const res = await fetch(`${api}/api/public/trade-catalog/${page.trade}`);
  if (!res.ok) throw new Error(`${page.trade}: HTTP ${res.status} ${await res.text()}`);
  const catalog = (await res.json()) as Catalog;
  const bundle = page.bundle == null ? null : catalog.bundles.find((b) => b.name === page.bundle);
  if (page.bundle != null && !bundle) throw new Error(`${page.trade}: the library has no bundle «${page.bundle}»`);
  const example = page.example?.names.map((name) => {
    const hit = catalog.positions.find((p) => p.name === name);
    if (!hit) throw new Error(`${page.trade}: the library has no position «${name}» (example)`);
    return { name: hit.name, unit: hit.unit };
  }) ?? null;
  out.push({
    trade: page.trade,
    total: catalog.positions.length,
    rows: pickPositions(catalog.positions).map((p) => ({ category: p.category, name: p.name, unit: p.unit })),
    bundle: bundle ? { name: bundle.name, steps: bundle.steps.map((s) => ({ name: s.name, unit: s.unit })) } : null,
    example,
  });
}

const text = `${JSON.stringify({ trades: out }, null, 2)}\n`;
if (check) {
  const stored = readFileSync(file, 'utf8');
  if (stored.replace(/\r\n/g, '\n') !== text) {
    console.error(`✗ ${path.relative(root, file)} differs from ${api} — run npm run seo:snapshot and npm run seo:trades.`);
    process.exit(1);
  }
  console.log(`✓ the trade pages match ${api}`);
} else {
  writeFileSync(file, text);
  console.log(`✓ wrote ${path.relative(root, file)} from ${api} (${out.length} trades)`);
}
