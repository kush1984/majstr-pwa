import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

const source = readFileSync(resolve(__dirname, '../../public/gtm-init.js'), 'utf-8');

type FakeWindow = { dataLayer?: unknown[]; _fbq_param_builder_status?: string };

/** Runs public/gtm-init.js as if served on `hostname`; records the window as gtm.js is appended. */
function runOn(hostname: string) {
  const win: FakeWindow = {};
  const appended: { src: string; statusThen: string | undefined }[] = [];
  const doc = {
    createElement: () => ({}) as { async?: boolean; src?: string },
    head: {
      appendChild: (s: { src?: string }) => {
        appended.push({ src: s.src ?? '', statusThen: win._fbq_param_builder_status });
      },
    },
  };
  const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  runInNewContext(source, { window: win, document: doc, location: { hostname, search: '' }, localStorage: storage });
  return { win, appended };
}

/**
 * The Meta Pixel's GTM template fetches clientParamBuilder from cdn.jsdelivr.net / unpkg.com unless
 * `_fbq_param_builder_status` is already 'complete'. The CSP blocks both on purpose, so without the flag every
 * page view sent two reports to Sentry (JAVASCRIPT-REACT-1E, 1F). The flag only works if it is there first.
 */
describe('public/gtm-init.js', () => {
  it('marks the Meta param builder complete before gtm.js loads, on majstr.pro', () => {
    for (const host of ['majstr.pro', 'www.majstr.pro']) {
      const { appended } = runOn(host);
      expect(appended).toHaveLength(1);
      expect(appended[0].src).toContain('googletagmanager.com/gtm.js');
      expect(appended[0].statusThen).toBe('complete');
    }
  });

  it('sets the flag above the gtm.js line in the file itself', () => {
    const flag = source.indexOf("window._fbq_param_builder_status = 'complete'");
    expect(flag).toBeGreaterThan(-1);
    expect(flag).toBeLessThan(source.indexOf('gtm.js?id='));
    expect(flag).toBeLessThan(source.indexOf("event: 'gtm.js'"));
  });

  it('does nothing off majstr.pro', () => {
    const { win, appended } = runOn('localhost');
    expect(appended).toHaveLength(0);
    expect(win._fbq_param_builder_status).toBeUndefined();
  });
});
