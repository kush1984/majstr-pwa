/**
 * Chrome refuses a navigation answered with a response whose `redirected` flag is set (ERR_FAILED, no request
 * reaches us). The service worker's app-shell answer goes through this (src/sw.ts), so a shell Workbox had to
 * fetch from the network — Cloudflare answers `/index.html` with a 308 to `/` — never carries the flag.
 */
export function withoutRedirectFlag(response: Response): Response {
  if (!response.redirected) return response;
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
