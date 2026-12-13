const KEY = 'majstr.chunkReloadAt';
const COOLDOWN_MS = 30_000;

/**
 * A tab still running the previous deploy asks for a screen's chunk the new deploy no longer
 * serves (Cloudflare answers a missing /assets/ file with a 404). Reload once to pick up the new
 * build; the cooldown stops a loop when the chunk is missing for another reason (a broken deploy).
 */
export function shouldReloadForChunkError(storage: Storage | undefined, now: number): boolean {
  try {
    if (!storage) return false;
    const last = Number(storage.getItem(KEY) ?? 0);
    if (now - last < COOLDOWN_MS) return false;
    storage.setItem(KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

/**
 * Reloads the page for a screen chunk that failed to load, and says whether it did. Never offline:
 * there a reload swaps the app for the browser's "no internet" page, while the caller's error
 * screen keeps the app on screen. Deliberately NOT a global `vite:preloadError` listener — that
 * event also fires for pdf-lib, 7z, pdfjs and PostHog, imported mid-work on a screen with unsaved
 * input, and a reload there would throw that input away.
 */
export function reloadForStaleChunk(win: Window = window): boolean {
  if (!win.navigator.onLine) return false;
  let storage: Storage | undefined;
  try {
    storage = win.sessionStorage;
  } catch {
    return false;
  }
  if (!shouldReloadForChunkError(storage, Date.now())) return false;
  win.location.reload();
  return true;
}
