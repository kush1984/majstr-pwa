import { lazy, type ComponentType } from 'react';
import { DefaultFallback } from '@/components/ErrorBoundary.tsx';
import { captureException } from '@/lib/sentry.ts';
import { reloadForStaleChunk } from '@/lib/chunkReload.ts';

/**
 * A screen as its own chunk, so the first visit (a guest on the landing) does not download the
 * whole app. An installed app still opens every screen offline: the service worker precaches every
 * chunk. The one `<Suspense>` is in `App.tsx`, above the router, so a navigation — a transition in
 * React Router 7 — keeps the current screen up until the next one has loaded.
 *
 * A chunk that fails to load is a tab left on the previous deploy: reload onto the new build (the
 * promise never settles, so the current screen stays until the page goes). Offline, or a second
 * failure inside the cooldown, shows the app's own error screen with «Оновити сторінку».
 */
export function lazyPage<M, P extends object>(
  load: () => Promise<M>,
  pick: (module: M) => ComponentType<P>,
) {
  return lazy(async () => {
    let module: M;
    try {
      module = await load();
    } catch (error) {
      if (reloadForStaleChunk()) return new Promise<never>(() => {});
      if (navigator.onLine) captureException(error, { boundary: 'lazyPage' });
      const failed: ComponentType<P> = DefaultFallback;
      return { default: failed };
    }
    return { default: pick(module) };
  });
}
