import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import replayed from './contract/idempotent-paths.json';

/**
 * Every write sent through `sendOnce` is one the server replays (deep review B5, 2026-12-23): the backend's
 * `IdempotentWriteFilter.PATHS`, frozen in `contract/idempotent-paths.json` (copied from the backend). A path missing
 * there makes the `X-Entity-Uuid` a header nobody reads — and a retry after a lost answer makes the thing twice.
 */
const API = join(__dirname);

function sendOncePaths(): { file: string; path: string }[] {
  const out: { file: string; path: string }[] = [];
  for (const file of readdirSync(API).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))) {
    const text = readFileSync(join(API, file), 'utf8');
    let at = text.indexOf('sendOnce(');
    while (at >= 0) {
      if (!text.slice(Math.max(0, at - 30), at).includes('function ')) {
        // The post is inside the call (`sendOnce(key, (headers) => api.post(…))`), or a function made just
        // before it and passed by name (`sendOnce(fingerprint, post)`).
        const call = text.slice(at, text.indexOf(';', at));
        const from = call.includes('.post<') ? at : text.lastIndexOf('.post<', at);
        const post = /\.post<[^>]*>\(\s*([`'])([^`']+)\1/.exec(text.slice(from));
        if (post) out.push({ file, path: post[2].replace(/\$\{[^}]+\}/g, '*') });
      }
      at = text.indexOf('sendOnce(', at + 1);
    }
  }
  return out;
}

function matches(pattern: string, path: string): boolean {
  const re = new RegExp('^' + pattern.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\/]/g, '\\$&')).join('[^/]+') + '$');
  return re.test(path);
}

describe('sendOnce ↔ IdempotentWriteFilter.PATHS', () => {
  it('finds the sendOnce writes (the scan itself works)', () => {
    expect(sendOncePaths().length).toBeGreaterThanOrEqual(6);
  });

  it.each(sendOncePaths())('$file → $path is replayed by the server', ({ path }) => {
    expect(replayed.some((p) => matches(p, path))).toBe(true);
  });
});
