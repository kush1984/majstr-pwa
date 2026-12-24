/**
 * System «Назад» closes the SHEET, not the screen under it (review P1-1).
 *
 * <p>Android's back button (and an iOS edge swipe) walks browser history, and an open `Modal` had
 * no entry there — so «Назад» left the whole screen, sheet and half-typed form with it. Each open
 * modal now pushes one entry; a `popstate` that leaves the TOP modal's entry closes that modal only.
 * Nested modals stack: the top one answers first.</p>
 *
 * <p>The pushed state COPIES `history.state`, because react-router keeps its own keys there
 * (`usr`, `key`, `idx`): the router then sees the same location on either side of our entry and
 * treats the back as a no-op, and its leave guard (a pathname compare) is never tripped.</p>
 *
 * <p>Closing a modal from the UI removes its entry again (`history.go(-n)`, batched so a parent and
 * a child closing in one commit cost one jump) — only entries ABOVE every still-open modal (a sheet
 * that opened another one as it closed keeps its own), and only while the browser sits on one of
 * ours.</p>
 *
 * <p>A sheet whose own button navigates to another SCREEN (save → what it made) would push the new
 * screen above the sheet's entry, leaving one dead «Назад» to the same screen (review P1-1, fixed
 * 2026-12-12). So a router push to another path made while the browser stands on our entry REPLACES
 * that entry instead (`interceptPush`): the sheet is going away with its screen, and its entry goes too.
 * A push that keeps the path (a sheet changing `?tab=`) is left alone.</p>
 */
interface Entry {
  id: string;
  onBack: () => void;
}

const KEY = 'majstrModal';
/** Open modals, in the order they opened — the last one answers Back. */
const live: Entry[] = [];
/**
 * Our entries in history, bottom → top, as far as we know: the last one is where the browser sits
 * when it sits on one of ours. No counters of «pops to ignore» — a popstate is read off where it
 * LANDED, so a traversal that a quick open-after-close raced past cannot leave a counter wrong.
 */
let entries: string[] = [];
let listening = false;
let flushQueued = false;
let nextId = 0;
/**
 * Our own `history.go(-n)` is on its way. A sheet that opens in the meantime — the reminder closed,
 * the share sheet opens in the same tick («Пропустити») — pushes its entry ABOVE the one the jump
 * lands on, so the landing `popstate` leaves it and used to read as «Back left the top sheet»: the
 * share sheet closed the moment it opened. Landing from our own jump closes nothing; a sheet whose
 * entry it skipped gets one again.
 */
let jumping = false;
let jumpTimer: ReturnType<typeof setTimeout> | undefined;
/** A jump that lands nowhere (out of range) fires no `popstate`; never treat a later pop as ours. */
const JUMP_LANDS_WITHIN_MS = 400;

function endJump(): void {
  jumping = false;
  clearTimeout(jumpTimer);
}

function currentModalId(): string | undefined {
  const state: unknown = window.history.state;
  if (state && typeof state === 'object' && KEY in state) {
    const id = (state as Record<string, unknown>)[KEY];
    return typeof id === 'string' ? id : undefined;
  }
  return undefined;
}

/** Trim our picture of history to where the browser actually is. */
function syncToCurrent(): void {
  const cur = currentModalId();
  const i = cur === undefined ? -1 : entries.lastIndexOf(cur);
  // Not one we know — a stale entry a closed sheet left behind (a save that navigated past it):
  // everything we pushed later is above us, so none of it is in history any more.
  entries = entries.slice(0, i + 1);
}

/** Our own push is under way — `interceptPush` lets it through. */
let pushingOurs = false;

function pushEntry(id: string): void {
  syncToCurrent();
  const state: unknown = window.history.state;
  pushingOurs = true;
  try {
    window.history.pushState({ ...(state && typeof state === 'object' ? state : {}), [KEY]: id }, '');
  } finally {
    pushingOurs = false;
  }
  entries.push(id);
}

/** The path a push goes to, or null when it keeps the current one. */
function pathOf(url: string | URL | null | undefined): string | null {
  if (url === null || url === undefined) return null;
  try {
    const next = new URL(String(url), window.location.href).pathname;
    return next === window.location.pathname ? null : next;
  } catch {
    return null;
  }
}

let intercepting = false;

/**
 * A push to another path while the browser stands on our TOP entry becomes a replace of that entry —
 * the sheet that navigated leaves with its screen. Installed once, on the first sheet; the router looks
 * `pushState` up on `window.history` at each navigation, so it goes through here.
 */
function interceptPush(): void {
  if (intercepting) return;
  intercepting = true;
  const push = window.history.pushState.bind(window.history);
  const replace = window.history.replaceState.bind(window.history);
  window.history.pushState = (data: unknown, unused: string, url?: string | URL | null) => {
    const cur = currentModalId();
    if (!pushingOurs && cur !== undefined && entries[entries.length - 1] === cur && pathOf(url) !== null) {
      entries = entries.slice(0, -1);
      replace(data, unused, url);
      return;
    }
    push(data, unused, url);
  };
}

function onPop(): void {
  syncToCurrent();
  if (leaving) {
    // The screen is going (useGoBack) and its sheets with it: none of them answers this pop — a sheet's own
    // «close» may navigate again (ManualClose's «Ні» goes back too). Back on the SAME screen with no entry of
    // ours under the browser = the leave guard refused (it returns exactly one step, onto the screen): the
    // sheets still open get their entries again, so the system «Назад» keeps closing them.
    if (window.location.pathname === leaving.path && currentModalId() === undefined) {
      const restore = leaving.restore;
      endLeaving();
      if (restore) live.forEach((e) => pushEntry(e.id));
    }
    return;
  }
  if (jumping) {
    endJump();
    live.filter((e) => !entries.includes(e.id)).forEach((e) => pushEntry(e.id));
    return;
  }
  const top = live[live.length - 1];
  // The browser left the top modal's entry (Back, a swipe): that modal answers. Landing on its own
  // entry — our own `go` after a UI close — needs nothing.
  if (top && !entries.includes(top.id)) top.onBack();
}

/** Pops the entries of modals closed from the UI — only those on TOP, and only while we are on them. */
function flush(): void {
  flushQueued = false;
  syncToCurrent();
  if (entries.length === 0 || currentModalId() !== entries[entries.length - 1]) return;
  let n = 0;
  while (n < entries.length && !live.some((e) => e.id === entries[entries.length - 1 - n])) n += 1;
  if (n === 0) return;
  entries = entries.slice(0, entries.length - n);
  jumping = true;
  clearTimeout(jumpTimer);
  jumpTimer = setTimeout(endJump, JUMP_LANDS_WITHIN_MS);
  window.history.go(-n);
}

/** A screen leaving with sheets open (useGoBack) — see {@link leaveScreen}. */
let leaving: { path: string; restore: boolean; timer: ReturnType<typeof setTimeout> } | null = null;
/** The leave's own pops (there and, if refused, back) land well within this. */
const LEAVE_LANDS_WITHIN_MS = 1000;

function endLeaving(): void {
  if (leaving) clearTimeout(leaving.timer);
  leaving = null;
}

/**
 * The screen is going back (useGoBack, owner 2026-12-25) with sheets still open: how many of OUR entries lie
 * above it — the screen's own back is that many steps further. They are forgotten here, so a sheet closing in
 * the same click (a confirm that deletes, then leaves) makes no second jump, and none of them answers the pops
 * of this leave. 0 when the browser is not on one of ours. `onlyToTheScreen`: the caller steps down onto the
 * screen itself (nothing of ours below it — it then replaces the screen), so landing there is no refusal.
 */
export function leaveScreen(onlyToTheScreen = false): number {
  syncToCurrent();
  if (currentModalId() === undefined || entries.length === 0) return 0;
  const n = entries.length;
  entries = [];
  endLeaving();
  leaving = { path: window.location.pathname, restore: !onlyToTheScreen, timer: setTimeout(endLeaving, LEAVE_LANDS_WITHIN_MS) };
  return n;
}

/** A modal opened: push its entry. `onBack` runs when the browser leaves it (Back / swipe). */
export function openModalEntry(onBack: () => void): string {
  if (!listening) {
    window.addEventListener('popstate', onPop);
    interceptPush();
    listening = true;
  }
  nextId += 1;
  const id = `m${nextId}`;
  live.push({ id, onBack });
  pushEntry(id);
  return id;
}

/** Back was refused (a changed form, a required dialog): put the entry back under the sheet. */
export function restoreModalEntry(id: string): void {
  pushEntry(id);
}

/** Back already left this entry: forget the modal without popping anything. */
export function dropModalEntry(id: string): void {
  const i = live.findIndex((e) => e.id === id);
  if (i >= 0) live.splice(i, 1);
}

/** The modal closed from the UI: take its entry out of history (batched — one jump per commit). */
export function closeModalEntry(id: string): void {
  const i = live.findIndex((e) => e.id === id);
  if (i < 0) return;
  live.splice(i, 1);
  if (!flushQueued) {
    flushQueued = true;
    queueMicrotask(flush);
  }
}

/** Test seam: a jump an earlier case queued must not swallow this case's Back. */
export function resetModalJumpForTests(): void {
  endJump();
}

/**
 * Does this input event change a FORM? A search box and a tick in a picker are not work worth a
 * «Скасувати зміни?» on a backdrop tap.
 */
export function isFormEdit(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement) return !target.readOnly;
  if (target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    return !target.readOnly && !['search', 'checkbox', 'radio', 'file', 'range', 'button'].includes(target.type);
  }
  return false;
}
