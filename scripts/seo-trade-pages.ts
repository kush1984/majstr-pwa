// Writes koshtorys/<slug>.html for every trade page from src/seo/tradePages.ts + src/seo/trade-snapshot.json
// (iteration-seo-pages). Run after `npm run seo:snapshot`; src/seo/tradePages.test.ts fails while a stored page
// differs from what this would write.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TRADE_PAGES } from '../src/seo/tradePages.ts';
import { renderTradePage, type TradeSnapshotEntry } from '../src/seo/tradePageHtml.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const snapshot = JSON.parse(readFileSync(path.join(root, 'src', 'seo', 'trade-snapshot.json'), 'utf8')) as {
  trades: TradeSnapshotEntry[];
};

mkdirSync(path.join(root, 'koshtorys'), { recursive: true });
for (const page of TRADE_PAGES) {
  const entry = snapshot.trades.find((t) => t.trade === page.trade);
  if (!entry) throw new Error(`${page.trade}: not in the snapshot — run npm run seo:snapshot`);
  writeFileSync(path.join(root, 'koshtorys', `${page.slug}.html`), renderTradePage(page, entry));
}
console.log(`✓ wrote ${TRADE_PAGES.length} pages to koshtorys/`);
