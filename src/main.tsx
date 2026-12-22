import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { registerSW } from 'virtual:pwa-register';
import { markUpdateReady } from '@/lib/swUpdate.ts';
import { markRestoredStale, offlinePersister, shouldDehydrateQuery } from '@/lib/offlinePersist.ts';
import { initOutbox } from '@/lib/outbox/init.ts';
import { outboxBusy } from '@/lib/clientDrivenQuery.ts';
import { dropLegacyStorage } from '@/lib/legacyStorage.ts';
import { App } from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { initSentry } from './lib/sentry.ts';
import { initPostHog } from './lib/posthog.ts';
import { captureFirstTouch, captureRefFromUrl, captureUtmFromUrl } from './lib/referral.ts';
import { trackPublicVisits } from './lib/visit.ts';
import { router } from './routes/routes.tsx';
import { shouldRetryQuery, queryRetryDelay } from './lib/queryRetry.ts';
import { installOnlineTracking } from './lib/onlineStatus.ts';
import { captureInstallPrompt } from './features/install/installState.ts';
import './lib/i18n.ts';
import './styles/index.css';

// Start error reporting before anything else so even early crashes are caught.
// No-op unless VITE_SENTRY_DSN is set.
initSentry();

// Product analytics + session replay. No-op unless VITE_POSTHOG_KEY is set, and even then it
// starts OPTED OUT — nothing is captured until the master's privacy consent is stamped.
initPostHog();

// Seed the online/offline state from navigator.onLine BEFORE anything subscribes to it. TanStack's
// default only listens for TRANSITIONS, so an app opened in flight mode would otherwise believe it
// is online: no offline banner, and online-only actions firing doomed requests instead of saying a
// connection is needed. See onlineStatus.ts for why this is not the default.
installOnlineTracking();

// The browser offers its install dialog once, early — keep it for «Встановити застосунок» (one tap).
captureInstallPrompt();

// First-touch attribution from the entry URL, both dimensions, each stored once: ?ref= is the
// partner, utm_* is the channel — a master can arrive on a partner link from TikTok.
captureRefFromUrl(window.location.search);
captureUtmFromUrl(window.location.search);
// …and the referrer host + entry page (V178): search sets no UTM.
captureFirstTouch(document.referrer, window.location.pathname, window.location.hostname);
// Anonymous visit counting for a logged-out visitor's public pages, after the first touch above
// is stored so the very first view already carries its source.
trackPublicVisits(router);

// One shared QueryClient. Sensible defaults for this app:
//   - staleTime 30s: avoid hammering /me on every navigation
//   - retry: transient-only with backoff (the axios interceptor handles 401) —
//     policy lives in lib/queryRetry.ts so it can be unit-tested
//   - refetchOnWindowFocus: false — feels less twitchy on mobile
// gcTime is bumped to a week so inactive queries aren't evicted from memory before the
// persister snapshots them — that snapshot IS the offline read cache. Without a long gcTime the
// cache would be thin exactly when the master goes offline.
const WEEK_MS = 1000 * 60 * 60 * 24 * 7;
/** How often a running app re-asks the server whether a newer build has shipped. */
const UPDATE_CHECK_MS = 1000 * 60 * 60;
/** Offline-cache schema version — bump ONLY on an incompatible change to cached DTO shapes. */
const CACHE_SCHEMA = 'v1';
dropLegacyStorage();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: WEEK_MS,
      // 'offlineFirst' (not the default 'online'): serve the persisted cache and still FIRE the
      // request when the browser reports no network. The default PAUSES a query offline, leaving
      // it `pending` forever — that's what made the app hang on a spinner (and never render the
      // login page) with no connection. Paired with `shouldRetryQuery` refusing to retry offline,
      // a query now resolves fast: cached data, or a real error the UI can show.
      networkMode: 'offlineFirst',
      retry: shouldRetryQuery,
      retryDelay: queryRetryDelay,
      refetchOnWindowFocus: false,
      // Reconnect is the queue's own trigger (review P-65): the flush and this refetch race, and a
      // GET answering first wrote the server's state — without the queued ops — over the optimistic
      // cache, the same race P-42 closed for focus. The flush invalidates what it changed when it
      // finishes, so waiting for it loses nothing.
      refetchOnReconnect: () => !outboxBusy(),
    },
    mutations: {
      // NEVER let a mutation sit PAUSED offline. The default ('online') silently parks it until
      // reconnect, so the button spins forever and the master can't tell saving from hanging —
      // the same failure the offline spinner bug was. 'always' means a write either goes through
      // or fails honestly; the ones that must survive offline are queued by `offlineMutate`
      // (clients / objects / estimates / items), and the rest surface a real error.
      networkMode: 'always',
    },
  },
});

// Wire the offline outbox: register entity handlers + auto-flush queued writes on every reconnect.
initOutbox(queryClient);

// A Telegram sign-in that took a waiting service-worker update reloaded the page — carry on to Telegram
// (telegramLogin.ts). The module loads only when there is something to resume.
try {
  if (sessionStorage.getItem('majstr.telegramLogin.resume')) {
    void import('@/features/auth/telegramLogin.ts').then((m) => m.resumeTelegramLoginAfterUpdate());
  }
} catch {
  // No storage: nothing was marked.
}

// Service worker registration. A new build's SW installs and waits; instead of
// reloading silently (which would drop unsaved form input), we surface a banner
// («нова версія — оновити») and let the master reload when ready.
if ('serviceWorker' in navigator) {
  const updateSW = registerSW({
    immediate: true,
    onRegisteredSW(_url, registration) {
      // The browser only looks for a new worker when the page is (re)loaded — and an installed PWA
      // is never reloaded: the master keeps it open for weeks and switches away from it, he does
      // not cold-start it. So the ONE check at registration was the only one that ever ran, and a
      // shipped fix could wait for as long as he never force-quit the app. Ask again on a timer,
      // and every time he brings it back to the foreground — which is when he is about to use it.
      if (!registration) return;
      const check = () => {
        void registration.update().catch(() => {
          // No connection, or the server is down. The next check asks again; there is nothing to
          // tell the master, and an unhandled rejection here would reach Sentry as noise.
        });
      };
      window.setInterval(check, UPDATE_CHECK_MS);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
    },
    onNeedRefresh() {
      // A new version is waiting — tell the UI. Clicking «Оновити» activates it + reloads.
      // updateSW() resolves after the reload it triggers — nothing to await here.
      markUpdateReady(() => { void updateSW(true); });
    },
    onOfflineReady() {
      // PWA is cached and ready to work offline (app shell only — API
      // calls still need network). No prompt needed.
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      {/* Persist the query cache to IndexedDB so the app has data offline. `buster` must be a
          CACHE-SCHEMA version, NOT the app version: tying it to __APP_VERSION__ meant every single
          release wiped the master's offline data (update the app on the way to a site → nothing
          works in the basement). Bump CACHE_SCHEMA only when cached DTO shapes change
          incompatibly; `maxAge` still caps the cache's lifetime. */}
      <PersistQueryClientProvider
        client={queryClient}
        persistOptions={{
          persister: offlinePersister,
          maxAge: WEEK_MS,
          buster: CACHE_SCHEMA,
          // Persist every query that HAS data, not just the ones whose last fetch succeeded —
          // see `shouldDehydrateQuery` for why the default made the offline cache self-destruct.
          dehydrateOptions: { shouldDehydrateQuery },
        }}
        onSuccess={() => markRestoredStale(queryClient)}
      >
        <App />
      </PersistQueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
