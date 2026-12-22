/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL: string;
  readonly VITE_SENTRY_DSN: string;
  readonly VITE_SENTRY_ENVIRONMENT: string;
  readonly VITE_SUPPORT_EMAIL: string;
  readonly VITE_SUPPORT_PHONE: string;
  readonly VITE_TELEGRAM_URL: string;
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  /** '1' = «Увійти через Telegram» is offered (the bot's Login Widget is set up). */
  readonly VITE_TELEGRAM_LOGIN?: string;
  readonly VITE_CONCIERGE_URL: string;
  readonly VITE_POSTHOG_KEY: string;
  readonly VITE_POSTHOG_HOST: string;
  readonly VITE_POSTHOG_REPLAY_SAMPLE_RATE: string;
}

/** App version injected at build time from package.json (vite.config `define`). */
declare const __APP_VERSION__: string;

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
