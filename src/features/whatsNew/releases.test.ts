import { describe, it, expect } from 'vitest';
import pkg from '../../../package.json';
import uk from '@/locales/uk.json';
import en from '@/locales/en.json';
import { RELEASES } from './releases.ts';
import { MAX_ITEMS, compareVersions, decide, hasMinor, unseenItems } from './whatsNew.ts';

const DAY = 24 * 60 * 60 * 1000;
const items = (lang: unknown) => (lang as { whatsNew: { items: Record<string, string> } }).whatsNew.items;

describe('RELEASES — the rule in CLAUDE.md', () => {
  it("has an entry for package.json's version: every bump says what changed, or that it is fixes only", () => {
    expect(RELEASES.map((r) => r.version)).toContain(pkg.version);
  });

  it('is newest first, one entry per version', () => {
    const versions = RELEASES.map((r) => r.version);
    expect(new Set(versions).size).toBe(versions.length);
    for (let i = 1; i < versions.length; i++) {
      expect(compareVersions(versions[i - 1], versions[i])).toBeGreaterThan(0);
    }
  });

  it('says at most three things, and every one in Ukrainian and English', () => {
    for (const r of RELEASES) {
      expect(r.technical === true || (r.items?.length ?? 0) > 0, r.version).toBe(true);
      expect(r.items?.length ?? 0, r.version).toBeLessThanOrEqual(MAX_ITEMS);
      for (const item of r.items ?? []) {
        expect(items(uk)[item.id], `uk ${item.id}`).toBeTruthy();
        expect(items(en)[item.id], `en ${item.id}`).toBeTruthy();
      }
    }
  });
});

describe('decide — when the sheet opens', () => {
  const now = Date.parse('2026-12-20T10:00:00Z');
  const old = new Date(now - 30 * DAY).toISOString();

  it('tells nothing to a master who registered today — he saw no older version', () => {
    expect(decide('1.111.0', null, new Date(now - DAY / 2).toISOString(), now)).toEqual({ kind: 'remember' });
  });

  it('tells a master who had the app before about the current release only', () => {
    const d = decide('1.111.0', null, old, now);
    expect(d).toEqual({ kind: 'show', items: [{ id: 'whatsNew', to: '/profile' }, { id: 'samplePdf' }], minor: true });
  });

  it('says nothing twice', () => {
    expect(decide('1.111.0', '1.111.0', old, now)).toEqual({ kind: 'nothing' });
  });

  it('a fixes-only update is remembered silently', () => {
    expect(unseenItems('1.110.0', '1.109.0')).toEqual([]);
    expect(decide('1.110.0', '1.109.0', old, now)).toEqual({ kind: 'remember' });
  });

  it('several skipped releases: newest first, never more than three points', () => {
    const many = [
      { version: '2.2.0', items: [{ id: 'a' }, { id: 'b' }] },
      { version: '2.1.0', technical: true as const },
      { version: '2.0.0', items: [{ id: 'c' }, { id: 'd' }] },
    ];
    expect(unseenItems('2.2.0', '1.0.0', many).map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });

  it('small things are one grey line, never items — also when a fixes-only release was skipped', () => {
    const rs = [
      { version: '3.1.0', items: [{ id: 'a' }] },
      { version: '3.0.1', technical: true as const },
      { version: '3.0.0', items: [{ id: 'b' }], minor: true as const },
    ];
    expect(hasMinor('3.1.0', '3.0.1', rs)).toBe(false);
    expect(hasMinor('3.1.0', '3.0.0', rs)).toBe(true);
    expect(hasMinor('3.0.0', '2.9.0', rs)).toBe(true);
  });

  it('compares versions as numbers, not text', () => {
    expect(compareVersions('1.110.0', '1.99.0')).toBeGreaterThan(0);
    expect(compareVersions('1.2', '1.2.0')).toBe(0);
  });
});
