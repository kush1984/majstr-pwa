import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * A key written twice in one object is silently the LAST one for JSON.parse — 1.103.0 shipped two
 * `economy.overpaid`, and the economy showed «Переплата: {{amount}}» instead of its label. Scanned as
 * text, object by object.
 */
function duplicates(text: string): string[] {
  const out: string[] = [];
  const stack: Set<string>[] = [];
  const path0: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"\s*:|[{}]/g;
  let m: RegExpExecArray | null;
  let lastKey = '';
  while ((m = re.exec(text))) {
    if (m[0] === '{') { stack.push(new Set()); path0.push(lastKey); continue; }
    if (m[0] === '}') { stack.pop(); path0.pop(); continue; }
    const key = m[1];
    const seen = stack[stack.length - 1];
    if (seen.has(key)) out.push([...path0.slice(1), key].join('.'));
    seen.add(key);
    lastKey = key;
  }
  return out;
}

describe('locale files', () => {
  for (const f of ['uk.json', 'en.json']) {
    it(`${f} has no key written twice in one object`, () => {
      const text = fs.readFileSync(path.resolve(__dirname, f), 'utf8');
      expect(duplicates(text)).toEqual([]);
    });
  }
});
