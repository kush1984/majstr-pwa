import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * Would the policy in public/_headers break the app if it were enforced? Cloudflare applies that file and
 * `vite preview` does not, so here the production build is served under it, ENFORCED, and any violation
 * fails. Needs no backend. Local builds talk to localhost:8080, which stands in for the API origin.
 */

test.use({ serviceWorkers: 'block' });

const headers = readFileSync(resolve(process.cwd(), 'public/_headers'), 'utf-8');
const policy = (/Content-Security-Policy(?:-Report-Only)?: (.+)/.exec(headers)?.[1] ?? '')
  .replace(/https:\/\/api\.majstr\.pro/g, 'http://localhost:8080')
  .replace(/;\s*report-uri [^;]+/, '');

for (const path of ['/', '/login', '/register', '/privacy']) {
  test(`${path} works under the enforced policy`, async ({ page }) => {
    expect(policy).toContain('default-src');
    const violations: string[] = [];
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) => {
        (window as unknown as { __csp: string[] }).__csp ??= [];
        (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`);
      });
    });
    page.on('console', (message) => {
      if (message.text().includes('Content Security Policy')) violations.push(message.text());
    });
    await page.route('**/*', async (route) => {
      if (route.request().resourceType() !== 'document') {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), 'content-security-policy': policy },
      });
    });

    await page.goto(path);
    await page.waitForLoadState('networkidle');

    await expect(page.locator('#root')).not.toBeEmpty();
    const recorded = await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []);
    expect([...violations, ...recorded]).toEqual([]);
  });
}

/**
 * A designer's .7z is unpacked in the browser by 7z-wasm — WebAssembly, which a script-src without
 * 'wasm-unsafe-eval' refuses to compile (2026-12-24: the enforced policy broke it). The production bundle
 * keeps extract7z inside a page chunk without exporting it, so the REAL src/lib/projectDocs.ts is built here
 * by the same Vite (the wasm as its own file, as in production), served from the app's own origin, and run
 * on a page under the policy against a real archive.
 */
test('extract7z unpacks a .7z under the enforced policy', async ({ page }) => {
  // The archive: made here with the same 7z-wasm (node has no CSP).
  const { default: SevenZip } = await import('7z-wasm');
  const sz = await SevenZip({ print: () => {}, printErr: () => {} });
  sz.FS.mkdir('/in');
  sz.FS.writeFile('/in/plan.pdf', new TextEncoder().encode('%PDF-1.4 plan'));
  sz.callMain(['a', '/a.7z', '/in/plan.pdf']);
  const archive = Array.from(sz.FS.readFile('/a.7z'));

  const out = mkdtempSync(join(tmpdir(), 'majstr-7z-'));
  const { build } = await import('vite');
  await build({
    configFile: false,
    logLevel: 'silent',
    base: '/__7z/',
    resolve: { alias: { '@': resolve(process.cwd(), 'src') } },
    build: {
      outDir: out,
      emptyOutDir: true,
      assetsInlineLimit: 0,
      rollupOptions: {
        input: resolve(process.cwd(), 'src/lib/projectDocs.ts'),
        preserveEntrySignatures: 'exports-only',
        output: { entryFileNames: 'entry.js' },
      },
    },
  });

  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text());
  });
  await page.route('**/__7z/**', async (route) => {
    const file = join(out, new URL(route.request().url()).pathname.replace(/^\/__7z\//, ''));
    const type = file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript';
    await route.fulfill({ status: 200, contentType: type, body: readFileSync(file) });
  });
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } });
  });
  await page.goto('/');
  await page.waitForLoadState('networkidle');

  const names = await page.evaluate(async (bytes) => {
    const entry = '/__7z/entry.js'; // a variable: the module exists only in the browser, not for tsc
    const mod = (await import(/* @vite-ignore */ entry)) as {
      extract7z: (b: Uint8Array) => Promise<Record<string, Uint8Array>>;
    };
    return Object.keys(await mod.extract7z(new Uint8Array(bytes)));
  }, archive);

  expect(names.some((n) => n.endsWith('plan.pdf'))).toBe(true);
  expect(violations).toEqual([]);
});

/**
 * «Помічник», «Клієнту» → PDF under the enforced policy (2026-12-24): the share sheet's File used to be made by
 * fetch(blob:…), which connect-src refuses (blob: is deliberately not in it) — the PDF tab fell back to text.
 * The API is mocked; the app is the production build.
 */
test('the assistant «Клієнту» → PDF works under the enforced policy', async ({ page }) => {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const uid = '00000000-0000-0000-0000-000000000001';
  const jwt = `${b64({ alg: 'HS256' })}.${b64({ sub: uid, exp: 4102444800 })}.x`;
  const me = {
    id: uid, email: 'm@test.ua', fullName: 'Андрій', phone: '+380', plan: 'PRO', role: 'USER', trades: ['TILING'],
    customTrades: [], region: 'LVIV', emailVerified: true, onboardingCompleted: true, createdAt: '2026-01-01T00:00:00Z',
    consentedToPrivacyAt: '2026-01-01T00:00:00Z', acknowledgedClientDataAt: '2026-01-01T00:00:00Z',
    tradesOnboardedAt: '2026-01-01T00:00:00Z',
  };
  const run = {
    id: 's1', step: 'SEND', waitingEmail: false, heardNothing: false, projectId: 'p1', projectName: 'Ванна, Садова 14',
    estimateId: 'e1', worksTotal: 23000, materialsTotal: 0, positions: 2, sections: [], approximate: [], questions: [],
    startedAt: '2026-12-24T10:00:00Z',
  };
  await page.addInitScript(([token, user]) => {
    localStorage.setItem('majstr.accessToken', token);
    localStorage.setItem('majstr.refreshToken', 'r');
    localStorage.setItem(`majstr.whatsNew.seen.${user}`, '9.9.9');
  }, [jwt, uid]);
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text());
  });
  await page.route(/^http:\/\/localhost:8080\/api\//, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/api/auth/me') return json(me);
    if (path === '/api/assistant/sessions/s1') return json(run);
    if (path === '/api/assistant/sessions/s1/client-text') return json({ text: 'Добрий день!' });
    if (path === '/api/estimates/e1/pdf') {
      return route.fulfill({ status: 200, contentType: 'application/pdf', body: Buffer.from('%PDF-1.4 %%EOF') });
    }
    if (path === '/api/assistant/sessions/open' || path === '/api/profile/help-offer') return route.fulfill({ status: 204 });
    return json([]);
  });
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } });
  });

  await page.goto('/projects/assistant/s1');
  await page.getByRole('button', { name: 'PDF' }).click();

  await expect(page.getByText('PDF кошторису')).toBeVisible();
  await expect(page.getByRole('button', { name: /Надіслати \(Viber/ })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'PDF' })).toHaveAttribute('aria-pressed', 'true');
  expect(violations).toEqual([]);
});
