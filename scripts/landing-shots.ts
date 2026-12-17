/// <reference lib="dom" />
// Real screens for the landing page, re-shot whenever the interface changes:
//
//   npm run landing:shots
//
// Starts its own Vite dev server, opens the app at 390 × 844 (deviceScaleFactor 3) and answers
// EVERY API call from the fixtures below via `page.route` — no backend, no real data, the same
// pixels every run. The client portal is the backend's own static page, read from the sibling
// repo (MAJSTR_BACKEND_DIR, default ../majstr-backend) and fed the same demo estimate.
//
// The new landing's «Як це працює» (LandingV2, 2026-12-16) is four more screens of ONE demo object —
// «Ванна, вул. Садова 14», client Олег Петренко, master Андрій Майстренко, ≈ 56 000 ₴, one signed act, the
// client owes 15 000 ₴ — at 390 × 844 and deviceScaleFactor 2, WebP plus a JPEG fallback. Their API answers are
// RECORDED from a local backend once (scripts/landing-fixtures/how.json, `--record`, see recordHow) and replayed
// here, so the screens carry the server's real shapes and the run still needs no backend.
//
// Output: public/landing/*.webp. Playwright only writes PNG/JPEG, so each PNG is re-encoded to
// WebP by the same Chromium through a canvas — no image dependency.
//
// A request no fixture answers is LOGGED (and answered 404), so a screen that changes what it
// loads says so here instead of silently rendering an error state into the landing.

import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page, type Route } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public', 'landing');
const backendDir = path.resolve(root, process.env.MAJSTR_BACKEND_DIR ?? '../majstr-backend');
const PORT = 5181;
const APP = `http://localhost:${PORT}`;
const API = 'http://api.majstr.test';
const PORTAL = 'http://portal.majstr.test';
const NOW = new Date('2026-10-14T10:00:00+03:00');

// ---- demo data: one object, one estimate, 48 750 ₴ everywhere ----------------------------------

const PROJECT_ID = 'p-zubrivska';
const DRAFT_ID = 'e-draft';
const MARKUP_ID = 'e-markup';
const CLIENT = 'Марія Іваненко';

const LINES = [
  { name: 'Демонтажні роботи', quantity: 40, unitPrice: 250, crew: 215 },
  { name: 'Підготовка поверхонь', quantity: 50, unitPrice: 250, crew: 210 },
  { name: 'Штукатурні роботи', quantity: 60, unitPrice: 250, crew: 215 },
  { name: 'Фарбування', quantity: 75, unitPrice: 150, crew: 130 },
] as const;
const TOTAL = LINES.reduce((s, l) => s + l.quantity * l.unitPrice, 0); // 48 750

const me = {
  id: 'u-demo', email: 'oleksandr@majstr.pro', fullName: 'Олександр Коваль', trades: ['PAINTER'],
  customTrades: [], phone: '+380 97 123 45 67', companyName: 'Олександр Коваль', logoUrl: null,
  plan: 'FREE', role: 'USER', emailVerified: true, createdAt: '2026-09-01T09:00:00Z',
  consentedToPrivacyAt: '2026-09-01T09:00:00Z', acknowledgedClientDataAt: '2026-09-01T09:00:00Z',
  planExpiresAt: null, autoRenew: false, cardMask: null, trialStartedAt: null, referralCode: 'demo01',
  legalName: null, taxId: null, legalAddress: null, iban: null, bankName: null, vatPayer: false,
  vatId: null, taxGroup: null, taxRate: null, docCity: 'Львів', actNumberFormat: 'PLAIN',
};

const project = {
  id: PROJECT_ID, name: 'Квартира на Зубрівській', address: 'вул. Зубрівська, 12, Львів',
  status: 'ACTIVE', stage: 'ESTIMATE', description: null, clientId: 'c-1', clientFullName: CLIENT,
  latestEstimateTotal: TOTAL, estimateStatus: 'DRAFT', unreadQuestions: 0, completedAt: null,
  createdAt: '2026-10-10T09:00:00Z', updatedAt: '2026-10-14T07:00:00Z',
};

function items(withCrew: boolean) {
  return LINES.map((l, i) => ({
    id: `it-${i + 1}`, type: 'WORK', name: l.name, category: 'Ремонт стін', trade: 'PAINTER', description: null,
    unit: 'M2', quantity: l.quantity, unitPrice: l.unitPrice, lineTotal: l.quantity * l.unitPrice,
    sortOrder: i, measurementRefs: [], quantityManual: true, percentBaseKind: null,
    percentBaseItemId: null, baseDetached: false, baseOriginLabel: null, closedByActs: null,
    sourceUnitPrice: withCrew ? l.crew : null,
  }));
}

function estimate(id: string, status: string, withCrew: boolean) {
  const crewTotal = LINES.reduce((s, l) => s + l.quantity * l.crew, 0);
  return {
    id, projectId: PROJECT_ID, name: null, status, validUntil: null, notes: null, qualityNote: null,
    createdAt: '2026-10-14T07:00:00Z', updatedAt: '2026-10-14T07:00:00Z', signedAt: null,
    items: items(withCrew), worksSubtotal: TOTAL, materialsSubtotal: 0, total: TOTAL,
    depositAmount: null, balance: TOTAL, sourceEstimateIds: [],
    crewMargin: withCrew
      ? { crewTotal, margin: TOTAL - crewTotal, marginAccepted: 0, unpricedCount: 0, unpricedTotal: 0 }
      : null,
  };
}

const summaries = [
  {
    id: DRAFT_ID, projectId: PROJECT_ID, name: null, status: 'DRAFT', validUntil: null,
    createdAt: '2026-10-14T07:00:00Z', updatedAt: '2026-10-14T07:00:00Z', countInEconomy: true,
    markupPercent: null, duplicatedFromId: null, supersededByEstimateId: null,
  },
];

const portalLink = 'https://majstr.pro/portal/?t=k7Qm2xVn';

const client = {
  id: 'c-1', fullName: CLIENT, phone: '+380 67 555 12 34', address: project.address, email: null,
  clientType: 'INDIVIDUAL', taxId: null, legalName: null, legalAddress: null, signatoryTitle: null,
  signatoryName: null, createdAt: '2026-10-10T09:00:00Z',
};

const cash = {
  from: '2026-10-12', to: '2026-10-18', income: 30000, expense: 13350, earned: 16650, refunds: 0,
  truncated: false, months: [],
  entries: [
    { id: 'c1', kind: 'OBJECT_PAYMENT', direction: 'INCOME', amount: 20000, category: null,
      note: 'Аванс', happenedOn: '2026-10-13', projectId: PROJECT_ID, projectName: project.name,
      materialRefund: false, noteLocked: false, readOnly: false },
    { id: 'c2', kind: 'OBJECT_EXPENSE', direction: 'EXPENSE', amount: 8350, category: 'MATERIALS',
      note: 'Штукатурка, ґрунт', happenedOn: '2026-10-13', projectId: PROJECT_ID,
      projectName: project.name, materialRefund: false, noteLocked: false, readOnly: false },
    { id: 'c3', kind: 'OBJECT_PAYMENT', direction: 'INCOME', amount: 10000, category: null,
      note: 'Етап 2', happenedOn: '2026-10-14', projectId: 'p-2', projectName: 'Будинок у Винниках',
      materialRefund: false, noteLocked: false, readOnly: false },
    { id: 'c4', kind: 'PERSONAL', direction: 'EXPENSE', amount: 5000, category: 'CREW',
      note: 'Помічнику за тиждень', happenedOn: '2026-10-14', projectId: null, projectName: null,
      materialRefund: false, noteLocked: false, readOnly: false },
  ],
};

/** What the backend's portal page reads off `/api/public/portal/{token}`. */
const portalView = {
  contractor: { companyName: me.companyName, phone: me.phone, logoUrl: null },
  project: { name: project.name, address: project.address, clientName: CLIENT },
  sharedPhotos: [],
  payments: null,
  estimates: [{
    id: DRAFT_ID, name: null, status: 'SENT', validUntil: null, notes: null,
    createdAt: '2026-10-14T07:00:00Z', signature: null, version: 3,
    items: LINES.map((l) => ({
      name: l.name, unit: 'M2', type: 'WORK', trade: null, category: null, quantity: l.quantity,
      unitPrice: l.unitPrice, lineTotal: l.quantity * l.unitPrice, percentBaseKind: null,
      baseOriginLabel: null,
    })),
    worksSubtotal: TOTAL, materialsSubtotal: 0, total: TOTAL, markupPercent: null,
    markupAmount: null, discountPercent: null, discountAmount: null,
  }],
};

// ---- the fixture table ---------------------------------------------------------------------------

type Fixture = (url: URL, method: string) => unknown;

let markupMode = false;

const FIXTURES: Array<[string, RegExp, Fixture]> = [
  ['GET', /^\/api\/auth\/me$/, () => me],
  ['GET', /^\/api\/plan\/limits$/, () => ({
    plan: 'FREE', maxProjects: 2, projectsUsed: 1, maxEstimatesPerProject: 3,
    maxPhotosPerObject: 10, maxReceiptPhotosPerObject: 10,
  })],
  ['GET', /^\/api\/projects$/, () => [project]],
  ['GET', /^\/api\/projects\/[^/]+$/, () => project],
  ['GET', /^\/api\/projects\/[^/]+\/estimates$/, () => summaries],
  ['GET', /^\/api\/estimates\/e-draft$/, () =>
    markupMode ? estimate(MARKUP_ID, 'DRAFT', true) : estimate(DRAFT_ID, 'DRAFT', false)],
  ['GET', /^\/api\/estimates\/e-markup$/, () => estimate(MARKUP_ID, 'DRAFT', true)],
  ['GET', /^\/api\/projects\/[^/]+\/portal$/, () => ({
    url: portalLink, paymentsVisible: false,
    estimates: [{ estimateId: DRAFT_ID, visible: true, status: 'DRAFT', name: null, total: TOTAL }],
  })],
  ['POST', /^\/api\/projects\/[^/]+\/portal$/, () => ({
    url: portalLink, paymentsVisible: false,
    estimates: [{ estimateId: DRAFT_ID, visible: true, status: 'SENT', name: null, total: TOTAL }],
  })],
  ['GET', /^\/api\/cash$/, () => cash],
  ['GET', /^\/api\/cash\/summary$/, () => ({ income: cash.income, expense: cash.expense, earned: cash.earned })],
  ['GET', /^\/api\/notifications/, () => []],
  ['GET', /^\/api\/estimates\/[^/]+\/materials\/availability$/, () => ({ available: true })],
  ['GET', /^\/api\/projects\/[^/]+\/photos$/, () => []],
  ['GET', /^\/api\/clients\/[^/]+$/, () => client],
  ['POST', /^\/api\/estimates\/[^/]+\/share$/, () => ({
    id: 'sl-1', token: 'k7Qm2xVn', url: portalLink, createdAt: '2026-10-14T07:00:00Z',
    expiresAt: null, revoked: false,
  })],
  ['GET', /^\/api\/catalog\/update-notices$/, () => []],
];

const unanswered = new Set<string>();

async function answer(route: Route): Promise<void> {
  const req = route.request();
  const url = new URL(req.url());
  const method = req.method();
  if (method === 'OPTIONS') {
    await route.fulfill({ status: 204, headers: cors() });
    return;
  }
  const hit = FIXTURES.find(([m, re]) => m === method && re.test(url.pathname));
  if (!hit) {
    unanswered.add(`${method} ${url.pathname}`);
    await route.fulfill({ status: 404, headers: cors(), contentType: 'application/json', body: '{}' });
    return;
  }
  await route.fulfill({
    status: 200, headers: cors(), contentType: 'application/json', body: JSON.stringify(hit[2](url, method)),
  });
}

function cors(): Record<string, string> {
  return {
    'access-control-allow-origin': APP,
    'access-control-allow-credentials': 'true',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  };
}

// ---- running it ----------------------------------------------------------------------------------

async function startVite(): Promise<ChildProcess> {
  const vite = spawn(`npx vite --port ${PORT} --strictPort`, {
    cwd: root,
    env: { ...process.env, VITE_API_BASE_URL: API },
    shell: true,
    stdio: 'ignore',
  });
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(APP)).ok) return vite;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  vite.kill();
  throw new Error(`Vite did not start on ${APP}`);
}

async function newPage(browser: Browser, scale = 3): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: scale,
    isMobile: true,
    hasTouch: true,
    locale: 'uk-UA',
    timezoneId: 'Europe/Kyiv',
    serviceWorkers: 'block',
  });
  await context.addInitScript(() => {
    localStorage.setItem('majstr.accessToken', 'demo-access');
    localStorage.setItem('majstr.refreshToken', 'demo-refresh');
  });
  // Nothing leaves the machine: fonts fall back to the system face, analytics never loads.
  await context.route(/^https?:\/\/(?!localhost|api\.majstr\.test|portal\.majstr\.test)/, (r) => r.abort());
  await context.route(`${API}/**`, answer);
  const portalHtml = readFileSync(
    path.join(backendDir, 'src', 'main', 'resources', 'static', 'portal', 'index.html'),
    'utf8',
  );
  await context.route(`${PORTAL}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/public/portal/')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(portalView) });
    } else if (url.pathname.startsWith('/portal')) {
      await route.fulfill({ status: 200, contentType: 'text/html', body: portalHtml });
    } else {
      await route.fulfill({ status: 404, body: '' });
    }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(90_000); // the first visit waits for Vite to compile the app
  await page.clock.setFixedTime(NOW);
  return page;
}

/** PNG from Playwright → WebP by the same Chromium, through a canvas. */
async function saveWebp(page: Page, name: string, jpegToo = false): Promise<void> {
  // Let fonts, transitions and the last fetch settle; a half-faded sheet is not a screenshot.
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  const png = await page.screenshot({ type: 'png' });
  const encoder = await page.context().newPage();
  const dataUrl = await encoder.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext('2d')!.drawImage(img, 0, 0);
    return [canvas.toDataURL('image/webp', 0.86), canvas.toDataURL('image/jpeg', 0.78)];
  }, png.toString('base64'));
  await encoder.close();
  const [webp, jpeg] = dataUrl;
  writeFileSync(path.join(outDir, `${name}.webp`), Buffer.from(webp.split(',')[1], 'base64'));
  if (jpegToo) writeFileSync(path.join(outDir, `${name}.jpg`), Buffer.from(jpeg.split(',')[1], 'base64'));
  console.log(`  ✓ ${name}.webp${jpegToo ? ' + .jpg' : ''}`);
}

// ---- «Як це працює» (LandingV2): recorded answers of the demo object --------------------------------

const HOW_FILE = path.join(root, 'scripts', 'landing-fixtures', 'how.json');

interface HowFixtures {
  projectId: string;
  estimateId: string;
  /** "GET /api/projects/…" → the body the local backend answered. */
  api: Record<string, unknown>;
  /** What the client's page read off `/api/public/estimates/{token}` (the estimate's own link, `?t=`). */
  portal: Record<string, unknown>;
}

/** The estimate as it looked BEFORE the signature — step 2 is «Склади кошторис», not a signed one. */
function asDraft(body: unknown): unknown {
  const e = body as Record<string, unknown>;
  const items = (e.items as Array<Record<string, unknown>>).map((i) => ({ ...i, closedByActs: null }));
  return { ...e, status: 'DRAFT', signedAt: null, reopenBlock: null, items };
}

/** The client's page before he signed: the «Підписати» button is the one thing that frame has to show. */
function asUnsigned(view: Record<string, unknown>): Record<string, unknown> {
  return { ...view, status: 'SENT', signature: null };
}

/**
 * The client's page cut to a few lines (owner, 2026-12-17): the frame runs from a section heading to «Разом» and
 * «Підписати» — the whole 18-line estimate does not fit one phone screen, and a frame opening mid-table read as a
 * glitch. The totals are recomputed from the lines kept, so the page still adds up.
 */
const PORTAL_LINES = [
  'Укладання плитки кабанчик, «цегла»',
  'Укладання плитки 600х600',
  'Монтаж інсталяції для унітазу',
  'Установка унітазу на готову інсталяцію',
];
function asShortPortal(view: Record<string, unknown>): Record<string, unknown> {
  const items = (view.items as Array<{ name: string; lineTotal: number }>).filter((i) => PORTAL_LINES.includes(i.name));
  const total = Math.round(items.reduce((sum, i) => sum + i.lineTotal, 0) * 100) / 100;
  return { ...asUnsigned(view), items, worksSubtotal: total, materialsSubtotal: 0, total, balance: total };
}

async function newHowPage(browser: Browser, how: HowFixtures): Promise<Page> {
  const page = await newPage(browser, 2);
  const draftPath = `/api/estimates/${how.estimateId}`;
  await page.context().route(`${API}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors() });
      return;
    }
    const key = `${req.method()} ${url.pathname}`;
    if (!(key in how.api)) {
      unanswered.add(key);
      await route.fulfill({ status: 404, headers: cors(), contentType: 'application/json', body: '{}' });
      return;
    }
    const body = url.pathname === draftPath ? asDraft(how.api[key]) : how.api[key];
    await route.fulfill({ status: 200, headers: cors(), contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.context().route(`${PORTAL}/api/public/estimates/**`, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(asShortPortal(how.portal)) }));
  return page;
}

async function shootHow(browser: Browser): Promise<void> {
  const how = JSON.parse(readFileSync(HOW_FILE, 'utf8')) as HowFixtures;
  const object = `${APP}/projects/${how.projectId}`;

  // 1. Заміри: the room with its walls (minus the door), floor and perimeter.
  let page = await newHowPage(browser, how);
  await page.goto(`${object}?tab=measurements`, { waitUntil: 'commit' });
  await page.getByText('Підлога', { exact: true }).first().waitFor();
  await page.getByText(/Кімнати/i).first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -12));
  await saveWebp(page, 'how-1-measure', true);
  await page.context().close();

  // 2. The estimate: sections, lines, the total.
  page = await newHowPage(browser, how);
  await page.goto(`${APP}/estimates/${how.estimateId}`, { waitUntil: 'commit' });
  await page.getByText('Демонтаж плитки').first().waitFor();
  await saveWebp(page, 'how-2-estimate', true);
  await page.context().close();

  // 3. The client's page with «Підписати» — the backend's own portal.
  page = await newHowPage(browser, how);
  await page.goto(`${PORTAL}/portal/?t=demo`);
  const sign = page.getByRole('button', { name: 'Підписати' }).first();
  await sign.waitFor();
  // From the first section heading down: «Разом» and «Підписати» have to be in the same frame.
  await page.locator('tr.section').first().evaluate((el) => {
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 1);
  });
  const box = await sign.boundingBox();
  if (!box || box.y + box.height > 844) console.warn('  ! how-3-portal: «Підписати» is below the frame — fewer PORTAL_LINES');
  await saveWebp(page, 'how-3-portal', true);
  await page.context().close();

  // 4. The object's money: accepted by the act, paid, «Заборгованість замовника» 15 000 ₴.
  page = await newHowPage(browser, how);
  await page.goto(`${object}?tab=economy`, { waitUntil: 'commit' });
  await page.getByText('За договором').first().waitFor();
  await page.getByText('За договором').first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await saveWebp(page, 'how-4-money', true);
  await page.context().close();
}

/**
 * `npm run landing:shots -- --record`: walks the same four screens against a REAL local backend and writes
 * what it answered to scripts/landing-fixtures/how.json. Needs the demo object on that backend
 * (scripts/landing-demo-seed.mjs prints the env below) — nothing else ever reads a backend.
 *
 *   MAJSTR_DEMO_EMAIL, MAJSTR_DEMO_PASSWORD, MAJSTR_DEMO_PROJECT, MAJSTR_DEMO_ESTIMATE, MAJSTR_DEMO_SHARE
 *   MAJSTR_BACKEND_URL (default http://localhost:8080)
 */
async function recordHow(browser: Browser): Promise<void> {
  const backend = process.env.MAJSTR_BACKEND_URL ?? 'http://localhost:8080';
  const env = (k: string) => {
    const v = process.env[k];
    if (!v) throw new Error(`--record needs ${k}`);
    return v;
  };
  const projectId = env('MAJSTR_DEMO_PROJECT');
  const estimateId = env('MAJSTR_DEMO_ESTIMATE');
  const login = await fetch(`${backend}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: env('MAJSTR_DEMO_EMAIL'), password: env('MAJSTR_DEMO_PASSWORD') }),
  });
  const tokens = (await login.json()) as { accessToken: string; refreshToken: string };
  const auth = { Authorization: `Bearer ${tokens.accessToken}` };
  const portal = (await (await fetch(`${backend}/api/public/estimates/${env('MAJSTR_DEMO_SHARE')}`)).json()) as Record<string, unknown>;

  const api: Record<string, unknown> = {};
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await context.addInitScript((t) => {
    localStorage.setItem('majstr.accessToken', t.accessToken);
    localStorage.setItem('majstr.refreshToken', t.refreshToken);
  }, tokens);
  await context.route(/^https?:\/\/(?!localhost|api\.majstr\.test)/, (r) => r.abort());
  await context.route(`${API}/**`, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors() });
      return;
    }
    const url = new URL(req.url());
    // The backend allows its own app origin only; a request with no Origin is not a CORS request at all.
    const { origin: _origin, ...headers } = req.headers();
    const response = await route.fetch({ url: backend + url.pathname + url.search, headers: { ...headers, ...auth } });
    const text = await response.text();
    if (req.method() === 'GET' && response.ok() && text) api[`GET ${url.pathname}`] = JSON.parse(text);
    await route.fulfill({ status: response.status(), headers: cors(), contentType: 'application/json', body: text });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(90_000);
  for (const target of [`/projects/${projectId}?tab=measurements`, `/estimates/${estimateId}`, `/projects/${projectId}?tab=economy`]) {
    await page.goto(APP + target);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1500);
  }
  await context.close();
  // No real address in a committed file: the demo master's login becomes a placeholder.
  const scrub = (v: unknown) => JSON.parse(JSON.stringify(v).replaceAll(env('MAJSTR_DEMO_EMAIL'), 'andrii@majstr.pro')) as unknown;
  mkdirSync(path.dirname(HOW_FILE), { recursive: true });
  writeFileSync(HOW_FILE, JSON.stringify({ projectId, estimateId, api: scrub(api), portal: scrub(portal) }, null, 2) + '\n');
  console.log(`  ✓ ${path.relative(root, HOW_FILE)} (${Object.keys(api).length} answers)`);
}

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  const vite = await startVite();
  const browser = await chromium.launch();
  if (process.argv.includes('--record')) {
    try {
      await recordHow(browser);
    } finally {
      await browser.close();
      vite.kill();
    }
    return;
  }
  // `-- --how`: only the four «Як це працює» screens, leaving the older five untouched.
  if (process.argv.includes('--how')) {
    try {
      await shootHow(browser);
    } finally {
      await browser.close();
      vite.kill();
    }
    return;
  }
  try {
    // 1. The estimate editor: a draft, the next-step block offering «Надіслати клієнту».
    let page = await newPage(browser);
    await page.goto(`${APP}/estimates/${DRAFT_ID}`, { waitUntil: 'commit' });
    await page.getByText('Кошторис готовий?').waitFor();
    await page.getByText('Кошторис готовий?').scrollIntoViewIfNeeded();
    await saveWebp(page, 'shot-editor');

    // 2. The share sheet, link in hand.
    await page.getByRole('button', { name: /Надіслати клієнту/ }).first().click();
    await page.getByRole('button', { name: /Копіювати посилання/ }).waitFor();
    await saveWebp(page, 'shot-share');
    await page.context().close();

    // 3. The portal as the client sees it — the backend's own page.
    page = await newPage(browser);
    await page.goto(`${PORTAL}/portal/?p=demo`);
    const sign = page.getByRole('button', { name: 'Підписати' }).first();
    await sign.waitFor();
    // The lines and the button together: the button is the one thing this frame has to show.
    await sign.evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await page.evaluate(() => window.scrollBy(0, 40));
    await saveWebp(page, 'shot-portal');
    await page.context().close();

    // 4. A copy with markup: what the crew gets and what is his.
    markupMode = true;
    page = await newPage(browser);
    await page.goto(`${APP}/estimates/${MARKUP_ID}`, { waitUntil: 'commit' });
    // The phone keeps «Бригаді / Твоя націнка» in the summary sheet — open it.
    await page.getByRole('button', { name: /До сплати/, expanded: false }).click();
    await page.getByTestId('crew-margin-line').last().waitFor();
    await saveWebp(page, 'shot-margin');
    await page.context().close();
    markupMode = false;

    // 5. «Мої гроші», this week.
    page = await newPage(browser);
    await page.goto(`${APP}/finance`, { waitUntil: 'commit' });
    await page.getByText('Аванс').first().waitFor();
    await saveWebp(page, 'shot-money');
    await page.context().close();

    // 6-9. The new landing's «Як це працює».
    await shootHow(browser);
  } finally {
    await browser.close();
    vite.kill();
    if (unanswered.size > 0) {
      console.log('\nRequests no fixture answered (404):');
      for (const r of unanswered) console.log(`  ${r}`);
    }
  }
}

await main();
