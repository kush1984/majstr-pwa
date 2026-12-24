import { useEffect } from 'react';
import { useRouteError, type RouteObject } from 'react-router-dom';
import { DefaultFallback } from '@/components/ErrorBoundary.tsx';
import { captureException } from '@/lib/sentry.ts';

/** Errors already sent — a StrictMode double effect or a re-render must not report the same crash twice. */
const reported = new WeakSet<object>();

/**
 * A screen that throws while rendering is caught by React Router before `main.tsx`'s ErrorBoundary can see it, and
 * without an `errorElement` the router shows its own «Unexpected Application Error» (2026-12-24). This is that
 * `errorElement`: the crash goes to Sentry once, and the master sees the app's own «Щось пішло не так» + «Оновити
 * сторінку». A stale chunk never reaches it — `lazyPage` reloads or renders its fallback without throwing.
 */
export function RouteErrorScreen() {
  const error = useRouteError();
  useEffect(() => {
    const key = typeof error === 'object' && error !== null ? error : null;
    if (key && reported.has(key)) return;
    if (key) reported.add(key);
    captureException(error instanceof Error ? error : new Error(String(error)), { boundary: 'router' });
  }, [error]);
  return <DefaultFallback />;
}

/** Every route under one pathless root whose `errorElement` is {@link RouteErrorScreen}. */
export function withErrorScreen(children: RouteObject[]): RouteObject[] {
  return [{ errorElement: <RouteErrorScreen />, children }];
}
