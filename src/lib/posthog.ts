import type { PostHog } from 'posthog-js';
import { config } from '@/lib/config.ts';
import type { UserResponse } from '@/api/types.ts';
import { getStoredRef, getStoredUtm } from '@/lib/referral.ts';

/**
 * Product analytics + session replay (PostHog) — the event-shaped counterpart to the backend's
 * state-shaped activation funnel.
 *
 * The funnel answers «how many masters ever reached state X»; it knows nothing about time, cohorts,
 * or what happened BETWEEN two steps. Replay does — and that, not dashboards, is why this is here:
 * to see why a master built an estimate and never sent it.
 *
 * Disabled by default, exactly like Sentry: with an empty `VITE_POSTHOG_KEY` (the dev default) the
 * SDK is never even imported — the `import('posthog-js')` below runs only behind a real key, so
 * nothing is downloaded, nothing is sent, and local development is untouched.
 *
 * Two rules this module exists to enforce, both privacy-driven:
 *
 *  1. **Nothing is captured before consent.** We init with `opt_out_capturing_by_default: true` and
 *     only `opt_in_capturing()` once the master's privacy consent is stamped. An anonymous visitor
 *     — including a client who opened `/privacy` from a portal link — never opts in, so they are
 *     never recorded. (The client portal itself is `static/portal/index.html`, a different page
 *     that does not load this bundle at all.)
 *  2. **No personal data leaves the device.** Autocapture is OFF (it ships the text of whatever was
 *     clicked — client names and sums would land in event names), pageviews are off (the event list
 *     below is closed), replay masks every input and ALL text except what is marked `.ph-unmask`, and
 *     the person is identified by UUID with a fixed, reviewed property set — never an email, name or
 *     phone. The clients whose names and numbers appear on these screens never agreed to anything, and
 *     a master's consent cannot cover them, so a new screen must be masked without anyone remembering to.
 *
 * Replay lives HERE and only here — Sentry's replay stays off (`sentry.ts` has no replay
 * integration on purpose). Two recorders would double the cost and record the same screens twice.
 */

/**
 * The closed event list. Deliberately a typed map rather than a free `capture(name, props)`:
 * "just in case" events are how an analytics layer turns into noise nobody trusts.
 *
 * Two events are deliberately ABSENT, and neither is an oversight (a third, dictation, is present
 * for the mirror-image reason — see `dictation_parsed`):
 *
 *  - **`checkout_started`** — the backend already persists a PENDING `Payment` row (period +
 *    auto-renew intent) on every `POST /api/billing/checkout`, before the redirect. Money belongs
 *    to the backend; a second, independent count would drift from it within a month.
 *  - **`estimate_signed`** — the master's app has NO signing path. An estimate is signed by the
 *    CLIENT in the public portal, which is a separate page and a person who never consented to
 *    being measured. `withSigned` in the admin funnel is the honest source for that number.
 */
interface EventMap {
  registered: { source?: string; utm_source?: string };
  email_verified: undefined;
  /** No `isFirst` flag on this or the next one, deliberately: PostHog already knows a person's
   *  FIRST occurrence of an event, and a flag computed off the local cache would be wrong on a
   *  reinstall and unknowable offline. `hasClient` is the real signal here — objects created
   *  with no client attached never reach a share. */
  project_created: { hasClient: boolean };
  estimate_created: { itemCount: number; fromTemplate: boolean };
  /** `scope` is NOT cosmetic: `'estimate'` is the per-estimate `?t=` link from the estimate
   *  editor, `'object'` is a published set on the object portal (`?p=`/`?e=`). Merged into one
   *  event they hide exactly the distinction the backend funnel had to be fixed to see. */
  estimate_shared: { scope: 'estimate' | 'object'; channel: 'link' | 'share' | 'email' };
  act_created: undefined;
  /** Act sharing (`?a=`) is its own event, never a third `scope` on `estimate_shared`. */
  act_shared: { channel: 'link' | 'share' | 'email' };
  /** Only the OFFLINE signature — the one a master performs in their own browser. A portal
   *  signature happens in the client's browser and is deliberately not measured, so this event
   *  must never be read as "acts signed". */
  act_signed: { mode: 'offline' };
  /** «Розмітка на фото» (V233, beta). Counts and kinds only — never a value, a label's words or a
   *  photo: a label is free text about someone's flat. */
  markup_opened: { hasMarkup: boolean };
  markup_element_added: { kind: 'dim' | 'opening' | 'point' | 'label' | 'route' | 'plane' };
  markup_hidden_works_on: undefined;
  markup_shown_to_client: undefined;
  markup_saved: { elements: number; queued: boolean };
  markup_to_estimate: { lines: number; merged: number };
  markup_to_measurements: { kind: 'wall' | 'floor'; openings: number };
  beta_feedback_sent: { feature: 'PHOTO_MARKUP' };
  // «Взяти з чеків обʼєкта» (V235): how many object receipts went into the act at once.
  act_receipt_from_object: { count: number };
  /** «Потрібен акт з КЕП для компанії?» on the act's «Що далі?» — a tap on the way to Diia. Only that it
   *  happened: how many masters need a qualified-signature act before we integrate Дія.Підпис. */
  act_kep_hint_click: undefined;
  /** «Встановити застосунок» (iteration-install-app): a tap on the card or the profile row — `way` is the
   *  browser's own one-tap dialog or our few steps when the browser has none. */
  app_install_tap: { from: 'card' | 'profile'; way: 'prompt' | 'guide'; platform: string };
  /** This device has Majstr installed — once per device: the dialog accepted, the browser's
   *  `appinstalled`, or the first start from the icon (iOS has no other signal). */
  app_installed: { how: 'prompt' | 'browser' | 'icon'; platform: string };
  /**
   * Dictation is the ONE flow here where PostHog is not a second opinion but the only possible
   * source. `parse` persists nothing at all, and `commit` goes through `appendItems`, which
   * cannot say the lines were dictated — so unlike `checkout_started` there is no backend row
   * this could ever drift from. That is precisely what the boundary rule permits.
   *
   * Two events, not one, because the gap between them IS the question: a master who dictates and
   * abandons the review is using the feature and getting nothing, and no commit-only event can
   * see him. Reading `dictation_committed / dictation_parsed` as a rate is the point.
   *
   * **The dictated TEXT never travels, in any property here.** It is free-form speech about a real
   * job and can name a client, an address or a price nobody agreed to yet — the same reason a
   * master-invented trade never travels. Only counts leave the device.
   */
  dictation_parsed: {
    itemCount: number;
    /** Positions `CatalogMatcher` could not pin to the master's own catalog. The quality signal:
     *  a high ratio means the matcher is failing in the field, not that dictation is unwanted. */
    unmatchedCount: number;
    /** Whether OUR in-app microphone produced any of this text. Deliberately not `source:
     *  'mic' | 'keyboard'`: text typed into the field may have come from the OS keyboard's own
     *  microphone, and we cannot tell that from typing — claiming otherwise would invent data.
     *  Can never be true in an installed iOS PWA, which is itself worth seeing. */
    usedMic: boolean;
  };
  /** Fires only once the estimate lines actually landed. `savedToCatalog`/`synonymsTaught` measure
   *  the cut-1 learning half, whose own open question ("nothing tells the master a synonym
   *  exists") is deferred until there is evidence masters teach enough of them to need managing —
   *  this is that evidence, at no extra event. */
  dictation_committed: { itemCount: number; savedToCatalog: number; synonymsTaught: number };

  /**
   * The бригадир looked at «Бригаді / Твоя націнка» — on the economy panel or in the editor.
   *
   * <p>Legitimate under the rule that killed the checkout and signature events: the
   * backend records the MONEY (the copy, its markup, its lines) but records nothing about whether
   * anyone ever LOOKED at the figure derived from it, and that is the only question here — do
   * бригадири reach this screen at all, or was the feature built for a use nobody has.</p>
   *
   * <p><b>No sums, ever.</b> Money does not go to analytics; the scope property says which of the two
   * surfaces it was, and nothing else travels.</p>
   */
  crew_margin_viewed: { scope: 'economy' | 'editor' };

  /**
   * A value saved straight from a row (inline editing). The backend stores the new value but not
   * that it came from a cell rather than the dialog — and whether masters edit in the row at all
   * is the one question here. Which FIELD and which SCREEN only: never a name, never a sum.
   */
  inline_edit_commit: {
    field: 'quantity' | 'price' | 'sum' | 'name' | 'percent';
    screen: 'estimate' | 'catalog' | 'template';
  };
  /** «Оновити каталог» from the estimate's card: how many positions were repriced and added. */
  catalog_sync_apply: { updated: number; added: number };
  /** FREE «Є кошторис на папері чи в Excel? Надішліть — перенесемо за вас»: the tap opens a Telegram
   *  chat, which the backend never sees — so this is the only count there can be. Nothing else
   *  travels: not the object, not the file. */
  concierge_import_tapped: undefined;

  /**
   * «Помічник» (iteration-assistant-2a) — only what the server does not record: the backend keeps every run's
   * steps and times (`assistant_session`), but not that the screen was opened and left without a word, whether
   * he spoke or typed, or whether the price left by the share sheet or a copy. No words, no sums, no names.
   */
  assistant_opened: { entry: 'new_object' | 'object' | 'sketch' };
  assistant_input: { mode: 'voice' | 'text' | 'sketch' | 'example' };
  assistant_shared: { format: 'TEXT' | 'PDF'; link: boolean; via: 'share' | 'copy' };
  /** Nudges (iteration-assistant-4) — the kind and what he did, nothing about the client. */
  nudge_action: { kind: string; action: string };
  nudge_remind_client: { kind: string };
  /** «Погоджено усно» — NOT an online signature, never counted as one. */
  estimate_agreed_offline: Record<string, never>;
}

type EventName = keyof EventMap;
type EventArgs<K extends EventName> = EventMap[K] extends undefined ? [] : [props: EventMap[K]];

/** Resolves to the SDK once it has loaded, or to `null` when analytics is disabled/failed. */
let loading: Promise<PostHog | null> | null = null;

/**
 * Load + initialise the SDK. Call once on app boot; a no-op without a key.
 *
 * Nothing is captured yet — see `setAnalyticsConsent`.
 */
export function initPostHog(): void {
  if (loading || !config.posthogKey) return;
  loading = import('posthog-js')
    .then(({ posthog }) => {
      posthog.init(config.posthogKey, {
        api_host: config.posthogHost,
        // ---- consent ----
        // Nothing at all until the master has agreed to the privacy policy.
        opt_out_capturing_by_default: true,
        // ---- what we capture ----
        // Autocapture reads the text of the element that was clicked — that is how a client's name
        // or an estimate total ends up inside an event name. Only the explicit list above is sent.
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        // Only identified masters get a person profile; an anonymous visitor never becomes a row.
        person_profiles: 'identified_only',
        // ---- session replay ----
        // NB: masking options live INSIDE `session_recording`. Put at the top level they are
        // silently ignored, and the only way to find that out is to watch your own recording.
        session_recording: {
          maskAllInputs: true,
          // Everything, and a screen opts OUT rather than in. A class hung on sensitive containers is
          // still a list someone forgets to extend when the next screen ships, and it was: messages
          // with a client's name and phone were being recorded.
          maskTextSelector: '*',
          maskTextFn: replayText,
          // 100 %, on purpose. The free tier allows 5k recordings/month, which this scale cannot
          // approach, and replay is the entire reason PostHog is here — sampling would save a
          // resource we are not short of at the cost of the thing we came for. Lower it only when
          // the quota is genuinely close.
          sampleRate: config.posthogReplaySampleRate,
        },
      });
      return posthog;
    })
    .catch(() => null); // analytics must never break a working flow — fail soft, like push
}

/** What a replay may read: only text inside `.ph-unmask`, which is the app's own chrome. Exported for tests. */
export function replayText(text: string, element?: HTMLElement | null): string {
  return element?.closest('.ph-unmask') ? text : text.replace(/\S/g, '*');
}

/**
 * Opt in / out of capturing. Call with the master's consent state (`me.consentedToPrivacyAt`).
 *
 * Not «init only after consent»: the SDK boots opted OUT, so a session before consent sends
 * nothing, and the moment consent is stamped capturing starts without a reload.
 */
export function setAnalyticsConsent(granted: boolean): void {
  withClient((ph) => {
    if (granted) ph.opt_in_capturing();
    else ph.opt_out_capturing();
  });
}

/**
 * Person properties — a fixed, reviewed set. No email, no name, no phone: the id is the UUID and
 * these five properties are all that segments a replay.
 *
 * `referral_source` / `utm_source` come from the device's own first-touch storage rather than
 * `/me` (which does not expose them), so they are absent for a master who registered on another
 * device. That is honest: an absent property beats a wrong one.
 *
 * Exported for tests.
 */
export function personProperties(user: UserResponse): Record<string, unknown> {
  const utm = getStoredUtm();
  return {
    plan: user.plan,
    email_verified: user.emailVerified,
    // Master-invented trades are FREE TEXT — «Ремонти від Петра К.» is a perfectly ordinary one,
    // and it can carry a surname or a company. The name never leaves the device; the fact that the
    // master has one folds into the system OTHER it already sits under (V91).
    trades: user.customTrades.length > 0 ? [...new Set([...user.trades, 'OTHER'])] : user.trades,
    referral_source: getStoredRef(),
    utm_source: utm.utmSource,
  };
}

/**
 * The ONE door for a master's analytics state: capturing is gated on their stamped privacy
 * consent, and only a consented master is identified.
 *
 * One function because the two halves must never drift apart — a call site that gates on consent
 * but forgets to identify loses the segmentation, and one that identifies without the gate is a
 * privacy bug. Callers pass `me`; that is all they have to know.
 */
export function applyAnalyticsIdentity(user: UserResponse): void {
  const consented = user.consentedToPrivacyAt != null;
  setAnalyticsConsent(consented);
  if (consented) identifyMaster(user);
}

/** Identify the logged-in master by UUID (never by email). No-op when disabled. */
export function identifyMaster(user: UserResponse): void {
  withClient((ph) => ph.identify(user.id, personProperties(user)));
}

/**
 * Clear the identity on logout — MANDATORY, not hygiene.
 *
 * Without it the next person on the same device is appended to the previous master's person, and
 * their recording is filed under that master. A crew often shares one phone.
 *
 * <p>`reset()` alone only ends the identity: the SDK stays OPTED IN under a fresh anonymous id, so
 * whoever picks the phone up next is recorded before they have agreed to anything. Capturing goes
 * back to the state the SDK boots in (`opt_out_capturing_by_default`), and the next login re-opens
 * it through the one consent door — `applyAnalyticsIdentity` opts a consented master back in, so
 * this cannot strand analytics for the next person.</p>
 */
export function resetAnalytics(): Promise<void> {
  if (!loading) return Promise.resolve();
  return loading
    .then((ph) => {
      if (ph) {
        ph.reset();
        ph.opt_out_capturing();
      }
    })
    .catch(() => undefined);
}

/** Send one of the events above. No-op when analytics is disabled; never throws. */
export function track<K extends EventName>(event: K, ...args: EventArgs<K>): void {
  const props: Record<string, unknown> | undefined = args[0];
  withClient((ph) => ph.capture(event, props));
}

/** Run something against the SDK once it is loaded, swallowing everything it might throw. */
function withClient(fn: (ph: PostHog) => void): void {
  if (!loading) return;
  void loading
    .then((ph) => {
      if (ph) fn(ph);
    })
    .catch(() => undefined);
}
