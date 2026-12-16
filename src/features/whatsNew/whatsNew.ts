import { RELEASES, type Release, type WhatsNewItem } from './releases.ts';

/** At most this many points in one sheet (owner, 2026-12-15). */
export const MAX_ITEMS = 3;
/** An account younger than this has never seen an older version — nothing «new» to tell it. */
const NEW_ACCOUNT_MS = 24 * 60 * 60 * 1000;

const SEEN_KEY = (userId: string) => `majstr.whatsNew.seen.${userId}`;

/** Compares «1.110.2»-style versions numerically; anything unparsable sorts as 0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Releases with something to tell, newest first — the profile's history. */
export function releasesWithItems(releases: Release[] = RELEASES): Release[] {
  return releases.filter((r) => !r.technical && (r.items?.length ?? 0) > 0);
}

/**
 * What to tell a master who last saw {@code seen} and now runs {@code current}: the points of every
 * release in between (newest first), at most {@link MAX_ITEMS}. Fixes-only releases add nothing.
 */
export function unseenItems(current: string, seen: string, releases: Release[] = RELEASES): WhatsNewItem[] {
  return releasesWithItems(releases)
    .filter((r) => compareVersions(r.version, seen) > 0 && compareVersions(r.version, current) <= 0)
    .flatMap((r) => r.items ?? [])
    .slice(0, MAX_ITEMS);
}

export type Decision =
  | { kind: 'show'; items: WhatsNewItem[]; minor: boolean }
  /** Nothing to show, but remember this version so the next update compares against it. */
  | { kind: 'remember' }
  | { kind: 'nothing' };

/**
 * Whether the sheet opens now. A brand-new account saw no older version: its version is remembered
 * silently. A master who never had this sheet before (it ships in 1.111.0) is told about the current
 * release only — not every release since he joined.
 */
export function decide(current: string, seen: string | null, createdAt: string | undefined, now: number): Decision {
  if (seen !== null && compareVersions(current, seen) <= 0) return { kind: 'nothing' };
  if (seen === null) {
    const created = createdAt ? Date.parse(createdAt) : NaN;
    if (!Number.isFinite(created) || now - created < NEW_ACCOUNT_MS) return { kind: 'remember' };
  }
  const since = seen ?? previousRelease(current);
  const items = unseenItems(current, since);
  return items.length > 0 ? { kind: 'show', items, minor: hasMinor(current, since) } : { kind: 'remember' };
}

/** Any release in (seen, current] also carried small things — a skipped fixes-only one counts too. */
export function hasMinor(current: string, seen: string, releases: Release[] = RELEASES): boolean {
  return releases.some((r) => (r.minor === true || r.technical === true)
    && compareVersions(r.version, seen) > 0 && compareVersions(r.version, current) <= 0);
}

/** The release just before {@code current} in the list — so «seen nothing yet» tells this one only. */
function previousRelease(current: string): string {
  const older = RELEASES.map((r) => r.version).filter((v) => compareVersions(v, current) < 0);
  return older.sort((a, b) => compareVersions(b, a))[0] ?? '0.0.0';
}

export function readSeen(userId: string): string | null {
  try {
    return localStorage.getItem(SEEN_KEY(userId));
  } catch {
    return null;
  }
}

export function rememberSeen(userId: string, version: string): void {
  try {
    localStorage.setItem(SEEN_KEY(userId), version);
  } catch {
    // Blocked storage: the sheet may come back once more — that is all a lost answer costs.
  }
}
