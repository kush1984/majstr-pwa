/**
 * «Що нового» — what changed in each version, in the master's words (masters asked for it, 2026-12-15:
 * «кожен раз бачимо "оновити", а що оновилось — не знаємо»).
 *
 * THE RULE (CLAUDE.md): every version bump adds its release here, newest first — either up to three
 * items a master will notice (`whatsNew.items.<id>` in uk.json AND en.json), or `technical: true` when it
 * is small things only. Small things (a reworded text, a renamed button, fixes) are never items; beside
 * real items, `minor: true` adds one grey line «та дрібні покращення й виправлення».
 * `releases.test.ts` fails the gate when package.json's version has no entry.
 * `to` is where «Подивитися» leads; leave it out when there is nowhere to go.
 */
export interface WhatsNewItem {
  id: string;
  to?: string;
}

export interface Release {
  version: string;
  items?: WhatsNewItem[];
  technical?: true;
  /** Beside the items, small things too — one grey line says so instead of listing them. */
  minor?: true;
}

export const RELEASES: Release[] = [
  // «←» = the system «Назад» on every full-screen page (useGoBack, 2026-12-25): a fix, so a technical release.
  { version: '1.117.1', technical: true },
  { version: '1.117.0', items: [{ id: 'assistantTell', to: '/projects/assistant' }, { id: 'assistantSend' }, { id: 'assistantSketch' }] },

  // CSP lets WebAssembly compile ('wasm-unsafe-eval'): a designer's .7z unpacks again. Nothing else changes.
  { version: '1.116.10', technical: true },

  // GTM's Meta Pixel no longer asks the CSP-blocked CDNs for clientParamBuilder: nothing a master sees changes.
  { version: '1.116.9', technical: true },
  // Content-Security-Policy lets the Meta Pixel through; the privacy policy names Meta: nothing a master sees changes.
  { version: '1.116.8', technical: true },
  // Content-Security-Policy enforced (deep review B6): nothing a master sees changes.
  { version: '1.116.7', technical: true },

  // Deep review, block B: unlinking Telegram unlinks the bot too (its chat would sign the same Telegram back in).
  { version: '1.116.6', technical: true },

  { version: '1.116.5', technical: true },

  { version: '1.116.4', technical: true },

  { version: '1.116.3', technical: true },

  { version: '1.116.2', technical: true },

  { version: '1.116.1', technical: true },

  { version: '1.116.0', items: [{ id: 'telegramLogin', to: '/profile' }] },

  { version: '1.115.1', technical: true },

  { version: '1.115.0', items: [{ id: 'objectAtEstimateLimit' }, { id: 'payEmailFirst' }, { id: 'blankAct' }] },
  { version: '1.114.0', technical: true },
  { version: '1.113.1', technical: true },
  { version: '1.113.0', items: [{ id: 'installApp', to: '/profile' }] },
  { version: '1.112.4', technical: true },
  { version: '1.112.3', technical: true },
  { version: '1.112.2', items: [{ id: 'markupMm' }, { id: 'markupRouteFinish' }, { id: 'markupRouteScale' }] },
  { version: '1.112.1', items: [{ id: 'actKepHint' }] },
  { version: '1.112.0', items: [{ id: 'newLanding' }] },
  { version: '1.111.1', technical: true },
  { version: '1.111.0', items: [{ id: 'whatsNew', to: '/profile' }, { id: 'samplePdf' }], minor: true },
  { version: '1.110.0', technical: true },
  { version: '1.109.0', items: [{ id: 'objectProgress', to: '/projects' }] },
];
