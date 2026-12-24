/**
 * All env-driven values live here so the rest of the app never reads
 * `import.meta.env` directly. Cheap to mock in tests, easy to grep.
 */

/**
 * Replay sample rate from the env, 0..1. Missing, blank or unparseable falls back to 1 —
 * recording everything is the deliberate default (see lib/posthog.ts).
 *
 * The BLANK case is the one that bites, which is why it is checked before `Number` and not left
 * to the range test: `Number("")` is **0**, a perfectly valid rate that silently records nothing.
 * An empty-string variable is not a hypothetical — a hosting dashboard is exactly where one gets
 * created by hand, and the failure it causes (SDK loads, session never recorded) looks nothing
 * like its cause. An unset var and a var set to nothing both mean "nobody chose", so both take
 * the default; only a real number turns replay down.
 *
 * Exported for tests.
 */
export function replaySampleRate(raw: string | undefined): number {
  if (!raw?.trim()) return 1;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : 1;
}

export const config = {
  // `??` (not `||`) so an *explicitly empty* VITE_API_BASE_URL stays "" — that
  // makes axios use relative `/api/...` URLs, which the Vite dev proxy forwards
  // to the backend. Used for phone testing through a single HTTPS tunnel (one
  // origin → no mixed-content, no extra CORS origin). Unset → localhost default.
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8080',
  // Note: the VAPID public key is no longer an env var — it's fetched at
  // runtime from GET /api/push/vapid-public-key (single source of truth).

  // Support contacts shown on the Profile screen. `||` (not `??`) on purpose:
  // an unset OR explicitly-empty env var falls back to the real defaults —
  // empty contacts are never useful.
  supportEmail: import.meta.env.VITE_SUPPORT_EMAIL || 'support@majstr.pro',
  supportPhone: import.meta.env.VITE_SUPPORT_PHONE || '+380978938990',
  // Telegram channel — release news + open discussion. Same `||` rule as the contacts above.
  telegramUrl: import.meta.env.VITE_TELEGRAM_URL || 'https://t.me/majstr_pro',
  // «Надішліть — перенесемо за вас» (FREE, estimate import): the owner's OWN Telegram chat, where a
  // master sends the paper or the Excel and a person types it in. Not `telegramUrl` — that is the
  // public channel, where nobody answers a file. Same `||` rule.
  conciergeUrl: import.meta.env.VITE_CONCIERGE_URL || 'https://t.me/andriykushka',
  // YouTube channel — the landing footer links it beside Telegram. Same `||` rule.
  youtubeUrl: import.meta.env.VITE_YOUTUBE_URL || 'https://www.youtube.com/@majstrpro',
  // «Увійти через Google»: the OAuth Web client ID (the backend's GOOGLE_CLIENT_ID). Empty = no button.
  googleClientId: import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '',
  /** «Увійти через Telegram» is offered (V244) — on once the bot's Login Widget is set up in @BotFather. */
  telegramLogin: import.meta.env.VITE_TELEGRAM_LOGIN === '1',
  // The other social pages, shown on the Profile screen beside Telegram and YouTube.
  instagramUrl: 'https://www.instagram.com/majstr.pro/',
  facebookUrl: 'https://www.facebook.com/profile.php?id=61595872487930',
  tiktokUrl: 'https://www.tiktok.com/@majstr.pro',

  // Sentry error reporting. Empty DSN → Sentry stays disabled (the local/dev
  // default), so it never gets in the way until prod sets a real DSN.
  sentryDsn: import.meta.env.VITE_SENTRY_DSN ?? '',
  // Environment tag sent with every event (dev/prod). Falls back to Vite's
  // build mode so we don't need an extra env var for the common case.
  sentryEnvironment:
    import.meta.env.VITE_SENTRY_ENVIRONMENT ?? import.meta.env.MODE,

  // PostHog product analytics + session replay. Empty key → the SDK is never even imported
  // (lib/posthog.ts), so nothing is collected locally. EU region on purpose — the data is
  // Ukrainian masters' and stays in Frankfurt, not the US.
  posthogKey: import.meta.env.VITE_POSTHOG_KEY ?? '',
  posthogHost: import.meta.env.VITE_POSTHOG_HOST || 'https://eu.i.posthog.com',
  posthogReplaySampleRate: replaySampleRate(import.meta.env.VITE_POSTHOG_REPLAY_SAMPLE_RATE),
} as const;

export const routes = {
  login: '/login',
  register: '/register',
  verifyEmail: '/verify-email',
  telegramCallback: '/auth/telegram/callback',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  privacy: '/privacy',
  offer: '/oferta',
  liga: '/liga',
  home: '/',
  projects: '/projects',
  catalog: '/catalog',
  catalogImport: '/catalog/import',
  regionalPrices: '/catalog/regions',
  // «Перенести в Majstr» — existing estimates and price lists, many files at once (V201).
  transfer: '/transfer',
  priceList: '/price-list',
  templates: '/templates',
  profile: '/profile',
  /** «Я → Підказки» (iteration-assistant-4). */
  nudgeSettings: '/profile/nudges',
  /** «Я → Помічник запам'ятав» (iteration-assistant-6). */
  assistantMemory: '/profile/assistant-memory',
  newEstimate: '/new',
  newObject: '/projects/new',
  /** «Помічник» (iteration-assistant-2a): a new run; `?project=` for his object, `?mode=text` to type. */
  assistant: '/projects/assistant',
  assistantRun: (id: string) => `/projects/assistant/${id}`,
  /** «Скласти кошторис» from an object's measurements (iteration-assistant-3). */
  assistantSketch: (projectId: string) => `/projects/assistant/sketch?project=${projectId}`,
  estimateImport: '/estimates/import',
  billingReturn: '/billing/return',
  // «Чим займаєтесь?» — the first screen after registration (V190), and where the empty template
  // picker sends him back to.
  welcome: '/welcome',
  // «Мої гроші» (V135) — his OWN cash movement, not any object's. Full-screen and reached from a
  // one-line strip on the home screen, deliberately NOT a sixth item in the bottom nav: five
  // icons already share a 375px phone.
  cash: '/finance',
  // «Вхідні» (majster-bot) — quick notes and what the Telegram bot could not file by itself.
  // The bot links here, so the path is part of its replies.
  inbox: '/inbox',
  project: (id: string) => `/projects/${id}`,
  estimate: (id: string) => `/estimates/${id}`,
  act: (id: string) => `/acts/${id}`,
  // The object's material shopping list — a full-screen surface, used in a shop with no signal.
  shopping: (projectId: string) => `/shopping/${projectId}`,
  // «Чеки обʼєкта» (V129) — the paper photographed at the till. Object-scoped like the shopping
  // list it follows on from, and full-screen for the same reason: it is one job, done in one go.
  receipts: (projectId: string) => `/receipts/${projectId}`,
  // «Скільки матеріалу купити» — the estimate's works read as a buying list (V127). It hangs off
  // the ESTIMATE, not the object: the works it reads are that one estimate's.
  materials: (estimateId: string) => `/estimates/${estimateId}/materials`,
  // A new act exists only on the phone until «Зберегти» (master feedback: opening the editor and
  // going back used to leave a real act behind). The defaults it opens with ride the query string,
  // since there is no server row yet to read them from.
  newAct: (projectId: string) => `/acts/new?project=${projectId}`,
  manualClose: (estimateId: string) => `/estimates/${estimateId}/close`,
  // Import a ready estimate onto an existing object (Excel/photo → LLM).
  importEstimate: (projectId: string) => `/estimates/import?projectId=${projectId}`,
} as const;
