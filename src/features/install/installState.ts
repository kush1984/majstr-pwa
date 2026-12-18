import { useSyncExternalStore } from 'react';
import { isIOS, isStandalone } from '@/lib/push.ts';
import { track } from '@/lib/posthog.ts';

/**
 * «Встановити застосунок» (iteration-install-app): what this device can do to put Majstr on its home
 * screen / dock, and whether it already has. Three facts:
 *
 * - `canPrompt` — the browser handed us its own install dialog (`beforeinstallprompt`: Chrome / Edge /
 *   Samsung on Android, Windows, macOS). Then the app installs from ONE tap, no instructions. The
 *   event fires once, early, before React — so `captureInstallPrompt()` runs from main.tsx and keeps it.
 * - `installed` — opened from the icon (display-mode standalone / iOS `navigator.standalone`) at least
 *   once on this device, or the browser said `appinstalled`. Remembered in localStorage, so the hint
 *   stays away from his browser tab too. Per device on purpose: installing is per device.
 * - `platform` — which few steps to show when there is no dialog to call.
 */

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallPlatform =
  /** iPhone / iPad in Safari or another browser that has «На початковий екран». */
  | 'ios'
  /** iPhone / iPad inside Instagram / Facebook — no way to add from there. */
  | 'ios-inapp'
  /** Safari on a Mac — «Файл» → «Додати в Dock» (macOS Sonoma+). */
  | 'mac-safari'
  | 'android'
  /** Chrome / Edge / Opera / Brave on a computer. */
  | 'desktop'
  /** Firefox on a computer — installs no web apps. */
  | 'desktop-firefox';

const INSTALLED_KEY = 'majstr.appInstalled';

let deferred: BeforeInstallPromptEvent | null = null;
let installed = readInstalled();
/** First opened from the icon at start-up — PostHog is still opted out then, so it is told later. */
let iconReportPending = false;
const listeners = new Set<() => void>();
let snapshot = { canPrompt: false, installed };

function emit() {
  snapshot = { canPrompt: deferred !== null, installed };
  listeners.forEach((l) => l());
}

function readInstalled(): boolean {
  try {
    return localStorage.getItem(INSTALLED_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * The one install we cannot see happen — iOS has no `appinstalled` — reported from the home screen, where
 * consent has been read and PostHog captures. A no-op every other time.
 */
export function reportIconInstall(): void {
  if (!iconReportPending) return;
  iconReportPending = false;
  track('app_installed', { how: 'icon', platform: detectPlatform() });
}

function markInstalled(how: 'prompt' | 'browser') {
  const first = !installed;
  installed = true;
  try {
    localStorage.setItem(INSTALLED_KEY, '1');
  } catch {
    // Blocked storage: known for this visit only.
  }
  if (first) track('app_installed', { how, platform: detectPlatform() });
  emit();
}

/** Once, from main.tsx, before the browser fires anything. */
export function captureInstallPrompt(): void {
  if (typeof window === 'undefined') return;
  if (isStandalone() && !installed) {
    installed = true;
    iconReportPending = true;
    try {
      localStorage.setItem(INSTALLED_KEY, '1');
    } catch {
      // Blocked storage: known for this visit only.
    }
    emit();
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    // Keep it for our own button instead of the browser's mini bar.
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    markInstalled('browser');
  });
}

/**
 * The browser's own install dialog. Resolves true when he accepted. The event is single-use: after it
 * the button falls back to the steps until the browser offers a new one.
 */
export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null;
  emit();
  await e.prompt();
  const { outcome } = await e.userChoice;
  if (outcome === 'accepted') markInstalled('prompt');
  return outcome === 'accepted';
}

export function detectPlatform(ua: string = navigator.userAgent): InstallPlatform {
  if (isIOS()) return /FBAN|FBAV|Instagram/i.test(ua) ? 'ios-inapp' : 'ios';
  if (/android/i.test(ua)) return 'android';
  if (/firefox/i.test(ua)) return 'desktop-firefox';
  if (/macintosh/i.test(ua) && /safari/i.test(ua) && !/chrome|chromium|crios|edg\//i.test(ua)) return 'mac-safari';
  return 'desktop';
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useInstallState(): { canPrompt: boolean; installed: boolean } {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}

/** Tests only: forget everything this module learned. */
export function resetInstallStateForTests(): void {
  deferred = null;
  installed = readInstalled();
  emit();
}

/** Tests only: pretend the browser offered its dialog. */
export function offerPromptForTests(e: BeforeInstallPromptEvent): void {
  deferred = e;
  emit();
}
