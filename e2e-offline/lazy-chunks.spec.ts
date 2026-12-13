import { readdirSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

/**
 * Every screen but the landing is its own chunk (src/routes/lazyPage.ts). An installed app must
 * still open a screen the master has NEVER opened with no network — the shopping list in a
 * builders' merchant is the case that matters. That holds only because the service worker precaches
 * every chunk at install, so this checks both halves: the cache holds every built script, and a
 * never-opened lazy screen renders offline. No backend, no login — like shell.spec.
 */
test('офлайн: екран, який ще не відкривали, відкривається з кешу', async ({ page, context }) => {
  await page.goto('/');
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, {
    timeout: 30_000,
  });

  const built = readdirSync(path.resolve('dist/assets')).filter((f) => f.endsWith('.js'));
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) urls.push(new URL(request.url).pathname);
    }
    return urls;
  });
  const missing = built.filter((file) => !cached.includes(`/assets/${file}`));
  expect(missing).toEqual([]);

  await context.setOffline(true);
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Політика конфіденційності Majstr' })).toBeVisible({
    timeout: 20_000,
  });
});

test.describe('a tab left on the previous deploy', () => {
  // No service worker: the case is a tab whose worker no longer holds the old chunk (or never had
  // one), so the request reaches the server, and the new deploy answers 404.
  test.use({ serviceWorkers: 'block' });

  test('a screen whose chunk is gone reloads once onto the new build', async ({ page }) => {
    let refused = 0;
    await page.route(/\/assets\/PrivacyPage-[^/]+\.js$/, async (route) => {
      if (refused++ === 0) return route.fulfill({ status: 404, body: 'Not found' });
      return route.continue();
    });
    const loads: string[] = [];
    page.on('load', () => loads.push(page.url()));

    await page.goto('/');
    await page.locator('a[href="/privacy"]').first().click();

    await expect(page.getByRole('heading', { name: 'Політика конфіденційності Majstr' })).toBeVisible({
      timeout: 20_000,
    });
    expect(refused).toBe(2);
    expect(loads).toHaveLength(2);
  });
});
