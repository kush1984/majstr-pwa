import type { DocKind } from '@/lib/projectDocs.ts';
/**
 * Backend response shapes. Mirror Spring DTOs verbatim so a typo in a
 * field name fails at compile time, not in production.
 */

export type Trade =
  | 'ELECTRICAL'
  | 'PLUMBING'
  | 'TILING'
  | 'BUILDER'
  | 'PAINTER'
  | 'DRYWALL'
  | 'FLOORING'
  | 'DEMOLITION'
  | 'METAL'
  | 'DOORS_WINDOWS'
  | 'CLIMATE'
  | 'GENERAL'
  | 'OTHER';
export type Plan = 'FREE' | 'PRO' | 'TEAM';
export type Role = 'USER' | 'ADMIN';

/** A master-invented trade (user_trade) — no reference catalog exists for it. */
export interface UserTradeResponse {
  id: string;
  name: string;
  sortOrder: number;
}

export interface UserResponse {
  id: string;
  email: string;
  /** Optional since V190: registration asks for none of these three. The name is asked before the
   *  first document leaves (`SenderGate`); phone and company stay optional. Absent when unset
   *  (the backend writes non-null only), so read them with `?.` / `!= null`. */
  fullName?: string;
  /** Empty until the master picks his trades on the screen after registration (or skips it). */
  trades: Trade[];
  /** Master-invented trades — ordered by the master's own arrangement. */
  customTrades: UserTradeResponse[];
  phone?: string;
  companyName?: string;
  logoUrl: string | null;
  plan: Plan;
  role: Role;
  emailVerified: boolean;
  createdAt: string;
  /** Null until the master consents / acknowledges — drive the one-time
   *  privacy-consent and client-data prompts. */
  consentedToPrivacyAt: string | null;
  acknowledgedClientDataAt: string | null;
  /** When a billing-granted PRO ends (null = FREE, or admin-granted with no
   *  expiry). Drives the "PRO активний до DD.MM" badge. */
  planExpiresAt: string | null;
  /** Subscription auto-renew state + masked card (never the raw token) for the
   *  profile "Підписка" section. */
  autoRenew: boolean;
  cardMask: string | null;
  /** When the one-time self-serve PRO trial was activated (null = never used).
   *  The "try PRO free" button shows only when this is null and plan is FREE. */
  trialStartedAt: string | null;
  /** This master's personal referral code — the invite link is
   *  majstr.pro/?ref=m-<referralCode>. */
  referralCode: string;
  // Document requisites (acts iteration) — all optional; feed the profile form + act PDF.
  legalName: string | null;
  taxId: string | null;
  legalAddress: string | null;
  iban: string | null;
  bankName: string | null;
  vatPayer: boolean;
  vatId: string | null;
  taxGroup: number | null;
  taxRate: number | null;
  docCity: string | null;
  actNumberFormat: ActNumberFormat;
  /** Where a client pays (V217) — «Налаштування», behind the portal's «Оплатити». Absent = not set. */
  payoutCard?: string;
  payoutLink?: string;
  /** When he asked for a setup call (V191); absent = never. Stops the offer on the home screen. */
  helpRequestedAt?: string;
  /** When he answered «Чим займаєтесь?» — picked or skipped (V193); absent = not asked yet. */
  tradesOnboardedAt?: string;
  /** Where he works (V219); absent = not answered yet (the home screen asks once). */
  region?: Region | null;
  /** The number he shared with the Telegram bot (V226) — for us to reach him, NEVER printed. Offered as
   *  the profile phone while that is empty; only his tap copies it. */
  contactPhone?: string | null;
  /** «Розмітка на фото» is open to him — PRO/TEAM by plan, or the admin's beta flag (V233,
   *  `PhotoMarkupAccess`). Absent = off. */
  betaPhotoMarkup?: boolean;
}

/** How a work act's number is displayed — «7» vs «7/2026». */
export type ActNumberFormat = 'PLAIN' | 'WITH_YEAR';

/** The legal nature of a customer — decides which requisites a PDF prints. */
export type ClientType = 'PERSON' | 'FOP' | 'COMPANY';

/** PRO subscription period — the client sends this; the server owns the price. */
export type BillingPeriod = 'MONTH' | 'HALF_YEAR' | 'YEAR';

/** GET /api/referrals/me — the "Запроси майстра" panel stats. */
export interface ReferralStatsResponse {
  referralCode: string;
  invited: number;
  paid: number;
  monthsEarned: number;
}

/** POST /api/projects/from-calculator — the object a public calculator's result became. `estimateId` is
 *  null on a replay; `missing` names positions his catalog lacks («name — qty unit»), kept in the description. */
export interface CalculatorObjectResponse {
  projectId: string;
  estimateId: string | null;
  missing: string[];
}

/** GET /api/plan/limits — the current user's plan caps (null = unlimited),
 *  used to disable "create" actions before the user starts. */
export interface PlanLimits {
  plan: Plan;
  maxProjects: number | null;
  /** Objects the master has EVER created (lifetime, never decremented on delete) — the basis of the
   *  FREE object cap, so deleting can't slip past it. Compare this, not the live object count. */
  projectsUsed: number;
  maxEstimatesPerProject: number | null;
  /** Progress photos per object (null = unlimited). */
  maxPhotosPerObject: number | null;
  /** Receipt photos per object — a separate budget (null = unlimited). */
  maxReceiptPhotosPerObject: number | null;
  /** Length of the one-time PRO trial, from the server's tariff config (`BILLING_TRIAL_DAYS`) — an
   *  offer names it from here, never from a number typed in the app. */
  trialDays: number;
  /** One-off objects bought and not created yet (V214): the next object at the cap spends one.
   *  Optional — an older server sends none. */
  objectCredits?: number;
  /** Price of one object without a subscription (UAH), from the server's tariff config. */
  objectPrice?: number;
  /** One-off objects paid for in the last 30 days — the «PRO is cheaper» hint. */
  objectsBoughtLastMonth?: number;
  /** Estimates ever made on his objects still there, the training sample out — read by the
   *  `first_estimate` analytics event only (iteration-gtm-events); counts nothing for a limit. */
  estimatesCreated?: number;
  /** monobank saves cards for us (`BILLING_TOKENIZATION_ENABLED`) — only then is «Продовжувати
   *  автоматично» offered anywhere. Optional: an older server sends none, which reads as «no». */
  autoRenewAvailable?: boolean;
  /** Per-object caps on a one-off paid object (PRO's); null = unlimited. */
  paidObject?: {
    maxEstimatesPerProject: number | null;
    maxPhotosPerObject: number | null;
    maxReceiptPhotosPerObject: number | null;
  };
}

/** GET /api/billing/payments/{id} — one of HIS payments, as the billing return page reads it. */
export interface PaymentStatus {
  id: string;
  status: 'PENDING' | 'PROCESSING' | 'SUCCESS' | 'FAILURE' | 'EXPIRED' | 'REVERSED';
  /** Settled by the verified webhook. */
  paid: boolean;
  /** What was charged, in hryvnias. */
  amount: number;
  currency: string;
  kind: 'PRO' | 'OBJECT';
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresInSeconds: number;
  user: UserResponse;
  /** «Увійти через Google» only: true when that sign-in CREATED the account, false when it signed into
   *  (or linked) one he had — the `sign_up` analytics event reads it. Absent on every other door. */
  newAccount?: boolean | null;
}

/** «Увійти через Google»: Google's ID token plus the first-touch attribution a registration carries. */
export interface GoogleSignInRequest {
  credential: string;
  ref?: string;
  promoCode?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  referrerHost?: string;
  entryPath?: string;
}

/** POST /api/auth/telegram/complete (and the profile's link) — what Telegram sent back to the callback. */
export interface TelegramLoginCompleteRequest {
  code: string;
  state: string;
  /** The tab's own secret; its SHA-256 went to /start. */
  browserSecret: string;
}

/** A finished Telegram sign-in: `auth` when it opened an account, else `signupToken` for the email field. */
export interface TelegramLoginResult {
  auth?: AuthResponse | null;
  signupToken?: string | null;
  name?: string | null;
}

/** POST /api/auth/telegram/signup — a new master's one email field after Telegram. */
export interface TelegramSignupRequest {
  signupToken: string;
  email: string;
  ref?: string;
  promoCode?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  referrerHost?: string;
  entryPath?: string;
}

/** GET /api/profile/telegram-login — the profile's «Вхід через Telegram» row (V244). */
export interface TelegramLoginStatus {
  available: boolean;
  linked: boolean;
  username?: string | null;
  /** False while Telegram is his only way in (no password of his own, no Google). */
  canUnlink: boolean;
}

export interface RegisterRequest {
  email: string;
  password: string;
  /** The form asks for none of the next five (V190) — they are asked inside the app, when needed.
   *  Kept because the backend still takes them from an older build. */
  fullName?: string;
  trades?: Trade[];
  customTrades?: string[];
  phone?: string;
  companyName?: string;
  /** Explicit privacy-policy consent (the registration checkbox). */
  consent: boolean;
  /** First-touch attribution: stored ?ref= value + optional typed promo code.
   *  Both optional; absent → the backend attributes DIRECT. */
  ref?: string;
  /** First-touch UTM tags — the CHANNEL, a separate dimension from the partner `ref` above.
   *  Absent stays NULL server-side, which reads as "arrived with no tags". */
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  /** First-touch referrer HOST and entry PATH (V178) — what search traffic has instead of UTM. */
  referrerHost?: string;
  entryPath?: string;
  promoCode?: string;
}

export type VisitKind =
  | 'PAGEVIEW'
  | 'REGISTER_STARTED'
  | 'LEAVE'
  | 'CLICK'
  | 'REGISTER_FIELD'
  | 'REGISTER_SUBMIT'
  | 'REGISTER_ERROR';

/** POST /api/public/visit — one anonymous view of a public page (V187). The source fields are the
 *  stored first touch, the same values {@link RegisterRequest} sends, so the two meet on one key. */
export interface VisitRequest {
  kind: VisitKind;
  /** Path only, never the query. */
  path: string;
  referrerHost?: string;
  entryPath?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  timeZone?: string;
  language?: string;
  /** CLICK: what was pressed; REGISTER_FIELD / REGISTER_ERROR: the field or error code. Never a typed value. */
  target?: string;
  /** LEAVE: per cent of the page that reached the bottom of the screen. */
  scrollDepth?: number;
  /** LEAVE: seconds on screen. */
  engagedSeconds?: number;
}

/** PUT /api/profile (#16). `email` is honoured only while the current email is
 *  unverified; when already verified the backend ignores it (or 409
 *  EMAIL_ALREADY_VERIFIED) and keeps the rest. Returns the updated UserResponse. */
export interface ProfileUpdateRequest {
  /** Optional since V190 — blank clears; the next document asks for the name again. */
  fullName?: string;
  phone?: string;
  companyName?: string;
  /** A trade not there before brings its starter catalog — the backend fills it unasked. */
  trades: Trade[];
  email?: string;
}

/** PUT /api/profile/requisites — «Налаштування» (V217): the document requisites and where a client
 *  pays. A full PUT of its own (blank clears), so the profile form can never blank it. The card must
 *  pass Luhn and the link must be https — the server refuses either with a 400. */
export interface RequisitesRequest {
  legalName?: string;
  taxId?: string;
  legalAddress?: string;
  iban?: string;
  bankName?: string;
  vatPayer?: boolean;
  vatId?: string;
  taxGroup?: number | null;
  taxRate?: number | null;
  docCity?: string;
  actNumberFormat?: ActNumberFormat;
  payoutCard?: string;
  payoutLink?: string;
}

/** PUT /api/profile/trades — «Чим займаєтесь?» after registration. An empty set is a skip; a
 *  newly added trade brings its starter catalog. */
export interface ProfileTradesRequest {
  trades: Trade[];
}

/** PATCH /api/profile/sender — «Як вас підписати в документі?» before the first send. Writes these
 *  three and nothing else (the full PUT would clear the requisites). */
/** POST /api/profile/help-request — «Залиште телефон — передзвонимо» (V191). */
export interface HelpRequest {
  phone: string;
}

export interface SenderProfileRequest {
  fullName: string;
  phone?: string;
  companyName?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RefreshRequest {
  refreshToken: string;
}

/** GlobalExceptionHandler.ErrorResponse on the backend. */
export interface BackendError {
  timestamp: string;
  status: number;
  error: string;
  message: string;
  path: string;
  retryAfterSeconds?: number;
  /** Machine-readable code the client branches on, e.g. EMAIL_NOT_VERIFIED. */
  code?: string;
}

// ---------------------------------------------------------------------------
// Domain enums (mirror com.majstr.backend.entity.*)
// ---------------------------------------------------------------------------

export type ProjectStatus =
  | 'DRAFT'
  | 'ESTIMATING'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  /** Work closed, money still owed (V238) — completes by itself on the clearing payment. */
  | 'AWAITING_PAYMENT';

/**
 * The ONE object-status vocabulary the UI shows (object-status-unification) — derived
 * server-side (see backend `ObjectStage.derive`), not stored. Read this everywhere a master-facing
 * "status" is shown; `ProjectResponse.status` (the raw {@link ProjectStatus}) is largely vestigial
 * now — only `CANCELLED` on it still means anything, and `stage` already accounts for that.
 */
export type ObjectStage =
  | 'ASSESSMENT'
  | 'PENDING_SIGNATURE'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'AWAITING_PAYMENT';

export type EstimateStatus = 'DRAFT' | 'SENT' | 'SIGNED' | 'REJECTED';

export type ItemType = 'WORK' | 'MATERIAL';

/**
 * What a «%» line is a percentage OF.
 *
 * Three kinds and no more: a percentage of another percentage is deliberately impossible, which is
 * what makes cyclic dependencies unbuildable rather than merely detected. The base picker offers
 * ordinary lines only, and that filter IS the protection.
 */
export type PercentBaseKind = 'MANUAL' | 'POSITION' | 'TOTAL';

/**
 * Every unit, once. `Unit` is derived from this, zod schemas do `z.enum(UNITS)`, and the
 * pickers iterate it — so adding a unit is a one-line change here.
 *
 * It used to be a hand-written union with the same list copied into two zod enums and three
 * `const UNITS: Unit[]` arrays. Adding DAY and FLOOR compiled fine, passed the unit-label
 * check, and then failed CI in three files at once: a widened `Unit` no longer fit the
 * narrower hard-coded enums. Six copies of one list is not a typing problem, it is a
 * single-source-of-truth problem.
 *
 * Order matters — it is the order shown in every unit dropdown.
 */
export const UNITS = [
  'M2', 'M', 'LINEAR_METER', 'PIECE', 'KG', 'HOUR', 'SET',
  'M3', 'T', 'POINT', 'PERCENT', 'KM', 'DAY', 'FLOOR', 'LITRE',
  // The shop's own counts (backend V229): «три мішки клею» was filed as «3 шт».
  'BAG', 'PACK', 'BUCKET', 'CANISTER', 'ROLL', 'SHEET',
] as const;

export type Unit = (typeof UNITS)[number];

/**
 * The units an ACT line may carry — every unit but «%» (backend B-57).
 *
 * An act closes a QUANTITY of work, and a percentage is a share of something else. It was not
 * merely meaningless there: the act totalled such a line as price × quantity, while the ADDENDUM
 * the signature rolls it into is an estimate, where «%» means a share of the price column — so the
 * contract absorbed a hundredth of what the client was billed and «Прийнято актами» climbed above
 * «За договором». The server refuses the unit outright; this keeps the picker from offering it.
 */
export const ACT_UNITS = UNITS.filter((u) => u !== 'PERCENT');

// ---------------------------------------------------------------------------
// Clients (mirror ClientResponse / ClientRequest)
// ---------------------------------------------------------------------------

export interface ClientResponse {
  id: string;
  fullName: string;
  /** Optional since backend V198 — read with `!= null`. */
  phone?: string | null;
  address: string | null;
  email: string | null;
  // Document requisites (acts iteration).
  clientType: ClientType;
  taxId: string | null;
  legalName: string | null;
  legalAddress: string | null;
  signatoryTitle: string | null;
  signatoryName: string | null;
  createdAt: string;
}

export interface ClientRequest {
  fullName: string;
  /** Optional (V198): a client met on site may not have given a number yet. */
  phone?: string;
  address?: string;
  /** Optional — lets the contractor email the estimate to the client. */
  email?: string;
  // Document requisites (acts iteration) — all optional; only meaningful for FOP/COMPANY.
  clientType?: ClientType;
  taxId?: string;
  legalName?: string;
  legalAddress?: string;
  signatoryTitle?: string;
  signatoryName?: string;
}

// ---------------------------------------------------------------------------
// Projects (mirror ProjectResponse / ProjectRequest)
// ---------------------------------------------------------------------------

export interface ProjectResponse {
  id: string;
  name: string;
  /** Optional since V192 — absent while the object has none; the header offers «Додати адресу». */
  address?: string;
  status: ProjectStatus;
  stage: ObjectStage;
  description: string | null;
  clientId: string | null;
  clientFullName: string | null;
  /** Latest estimate's total + status for the project card. Null = no estimate yet. */
  latestEstimateTotal: number | null;
  estimateStatus: EstimateStatus | null;
  /** Count of unread client questions across the project's estimates (Fix F). */
  unreadQuestions: number;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** The training sample «Приклад: …» (V197): badged, deletable at any stage, read by no figure.
   *  Optional so a cached object from before reads as a real one. */
  sample?: boolean;
  /** The client's page shows «Зведення» after the positions, not at the top (V202). Optional: an
   *  older server or a cached object reads as «at the top». */
  portalSummaryAtBottom?: boolean;
  /** A one-off paid object (V214): PRO's per-object caps and the logo on its PDFs, no AI features.
   *  Optional: a cached object from before reads as an ordinary one. */
  paid?: boolean;
  /** The plan leaves this object view-only (iteration-read-only-objects): on FREE only the first
   *  objects ever made, the training sample and a one-off paid object can change. Open, share, print
   *  and record money stay. Optional: an older server or a cached object reads as changeable. */
  readOnly?: boolean;
  /** Estimates ever made on this object, deleted ones included — what the FREE cap counts. */
  estimatesCreated?: number;
  /** What the client still owes (V238) — only on an object «Очікує оплату». */
  clientOwes?: number | null;
  /** The card's «Роботи N % · Оплата N %» (object-card-progress) — only on an object «В роботі» in the
   *  list, from the economy's own works axis. */
  progress?: WorkProgress | null;
}

/** Mirrors ProjectResponse.WorkProgress — «За договором», «Виконано» (acts + closed by hand) and
 *  «Отримано» for the work, the same three figures the economy's works axis draws. */
export interface WorkProgress {
  contracted: number;
  done: number;
  paid: number;
}

/** Mirrors PortalSummaryRequest (V202). */
export interface PortalSummaryRequest {
  atBottom: boolean;
}

/** Mirrors SampleProjectRequest: the trade just picked on «Чим займаєтесь?»; absent = the server picks. */
export interface SampleProjectRequest {
  trade?: Trade;
}

export interface ProjectRequest {
  name: string;
  /** Optional since V192; `''` on an edit clears it. */
  address?: string;
  description?: string;
  clientId?: string;
}

// ---------------------------------------------------------------------------
// Client questions (Fix F). Left by the client on the public portal; the
// contractor reads them on the project screen. Mirrors the contractor-facing
// MessageView (the portal's own ack DTO only returns id + createdAt).
// ---------------------------------------------------------------------------

export interface MessageView {
  id: string;
  message: string;
  authorName: string | null;
  authorPhone: string | null;
  /** Which estimate the client asked about on the portal (null = unnamed). */
  estimateName: string | null;
  isRead: boolean;
  createdAt: string;
  /** Photos and PDFs left with the message, oldest first. Empty, never null. */
  files: MessageFileView[];
  /** PAYMENT = the client's «Я оплатив» off the portal (V217). Absent on an older server = MESSAGE. */
  kind?: 'MESSAGE' | 'PAYMENT';
  /** PAYMENT only: what the client says he sent. */
  paymentAmount?: number;
  /**
   * PAYMENT only. RECORDED = in the object's money (the receipt matched, or the master confirmed);
   * PENDING = waits for «Кошти прийшли» / «Не надійшло»; DISMISSED = the master said it never came.
   */
  paymentStatus?: 'PENDING' | 'RECORDED' | 'DISMISSED';
  /** PAYMENT only: what the receipt check found, in the master's words — why it waits, or what matched. */
  paymentNote?: string | null;
  /** PAYMENT only: the payment it wrote still exists (false once the master deleted it). */
  paymentRecorded?: boolean;
}

/**
 * One attachment. There is no URL: the bytes come from the owner-authenticated endpoint, addressed by
 * id, so the client builds the path itself. `name` is the sender's own string — render it as text.
 */
export interface MessageFileView {
  id: string;
  name: string | null;
  /** Sniffed server-side from the bytes, never what the uploader claimed. */
  contentType: string;
  sizeBytes: number;
  isImage: boolean;
  /**
   * When retention will delete this file, or null when it is not due. Opening the file clears it on the
   * server, so a marker that has gone means the file is safe for another six months.
   */
  deleteAfter: string | null;
}

// ---------------------------------------------------------------------------
// Object-level client portal: one link per object, the master picks which
// estimates it shows (PortalShareSheet checkboxes mirror `visible`).
// ---------------------------------------------------------------------------

export interface PortalEstimateFlag {
  id: string;
  name: string | null;
  status: EstimateStatus;
  createdAt: string;
  /** Signature portal: the master ticked it. Economy portal: signed and counted — what the client
   *  sees, never a pick (review B-103). */
  visible: boolean;
}

export interface PortalStateResponse {
  /** Shareable portal URL; null until the first publish mints the link. */
  url: string | null;
  estimates: PortalEstimateFlag[];
  /** Whether the object-level payments card shows on the portal. Off by default. */
  paymentsVisible: boolean;
}

/**
 * The object's message-form URL — a second, separate link. Never null, unlike the portal's: asking
 * for it mints it, because there is nothing to publish first. The form shows the object's name and
 * the contractor's, and no money at all, which is why it cannot be the portal link.
 */
/** The object's photos link (V231) — shows the photos and receipts marked «Показати клієнту». */
export interface PhotosLinkState {
  url: string;
}

export interface MessageLinkState {
  url: string;
}

// ---------------------------------------------------------------------------
// Dashboard metrics (mirror DashboardMetricsResponse). Counts + sums are
// computed by the backend — the client only displays them.
// ---------------------------------------------------------------------------

export interface DashboardMetrics {
  activeProjects: number;
  /** Objects in the derived PENDING_SIGNATURE stage — renamed from `pendingEstimates`
   *  (object-status-unification): it counts OBJECTS, not estimates. */
  pendingObjects: number;
  completedThisMonth: {
    count: number;
    totalAmount: number;
  };
}

// ---------------------------------------------------------------------------
// Estimates (mirror EstimateSummary / EstimateResponse / item DTOs)
// Money fields are BigDecimal on the backend, serialised as JSON numbers.
// ---------------------------------------------------------------------------

export interface EstimateSummary {
  id: string;
  projectId: string;
  name: string | null;
  status: EstimateStatus;
  validUntil: string | null;
  createdAt: string;
  updatedAt: string;
  /** Whether this estimate counts toward the object's economy (income). */
  countInEconomy: boolean;
  /** «Помічник» sent it as text / PDF without a link — still a DRAFT, but the client has it. */
  textSentAt?: string | null;
  /** SIGNED by his «Погоджено усно» (V250), not by the client online. */
  agreedOffline?: boolean;
  /** Set on a marked-up COPY — the list says only the markup reaches the economy. */
  markupPercent?: number | null;
  /** Set on a marked-up COPY: the estimate it came from. The PARENT is found by looking for its
   *  own id here, which is how its row knows to say the crew prices are not earnings. */
  duplicatedFromId?: string | null;
  /** Set when this estimate was auto-reopened to DRAFT because a duplicate of it got signed while
   *  it was still SIGNED — the id of that duplicate. Drives the "клієнт підписав похідний" banner;
   *  the duplicate's own name is found by looking for its id in this same list. */
  supersededByEstimateId?: string | null;
}

export interface EstimateItemResponse {
  id: string;
  type: ItemType;
  name: string;
  category: string | null;
  /**
   * Snapshot of the position's trade at add time (V125). Null for a line the master typed himself
   * (no catalog source) or an ADDENDUM row. The estimate board / portal render a trade badge on
   * category headers only when the estimate carries ≥ 2 distinct non-null trades — a NULL row does
   * not count as a "trade".
   */
  trade?: Trade | null;
  /**
   * Plain words for a trade shorthand, frozen onto the line when it came from the catalog (V119).
   * «Q4 (еліт)» is a level a plasterer knows and nobody else does, and the client reads this same
   * wording in the portal and in the PDF. Null for a line the master wrote himself.
   */
  description?: string | null;
  /** The master's own comment on the line (V206); the client reads it when `noteVisible`. */
  note?: string | null;
  noteVisible?: boolean;
  /** The room of a consolidated estimate this line belongs to (V232) — the source estimate's name.
   *  The board groups by room first, categories inside it. Absent/null = none (every ordinary line). */
  room?: string | null;
  unit: Unit;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  sortOrder: number;
  /** Measurement elements this line's quantity was summed from (empty = none). */
  measurementRefs: string[];
  /** True when the master edited the quantity by hand (drives the overwrite warning). */
  quantityManual: boolean;
  /**
   * For a `PERCENT` line: what it is a percentage OF. Null on every other line.
   *
   * «%» is not a unit of measure — it is a share of something, and `quantity` holds the percent
   * (10 = 10 %) while this says of what. Without it the row could only say «10 % · 500 ₴/%», which
   * is five hundred hryvnia for one percent.
   */
  percentBaseKind: PercentBaseKind | null;
  /** The first base line — what a server before V221 sent. Read through `baseIdsOf`. */
  percentBaseItemId: string | null;
  /** The lines this percentage is measured against (`POSITION`, V221), in the order ticked; their
   *  amounts are summed. Absent on a row cached before V221 — read through `baseIdsOf`. */
  percentBaseItemIds?: string[];
  /** The live link is off — the amount was typed by hand, or the base was deleted. */
  baseDetached: boolean;
  /**
   * Snapshot of what a FROZEN percent line meant before a consolidation froze it — the signed
   * percent, what it was a share of, and the source estimate's name (e.g. `-15% від робіт ·
   * кошторис «Квартира — чорнові»`). Null on every other line, including a detached-but-not-
   * frozen line (a deleted POSITION base) — `baseDetached` alone covers that case.
   */
  baseOriginLabel: string | null;
  /**
   * How much of this line has already been closed by SIGNED work acts (acts iteration). Drives the
   * estimate board's «✓ закрито» / «40 / 136,5» chip + green background. `null` when nothing is
   * closed or the estimate isn't SIGNED — a DRAFT act never contributes (same rule as the running
   * total).
   */
  closedByActs: number | null;
  /** How much of this line the master marked done himself — «Закрити позиції» (V236). Owner-only;
   *  absent/null when there is no mark or the estimate isn't SIGNED. */
  closedManually?: number | null;
  /** What this line cost in the estimate it was duplicated FROM — the crew's own price, or on a
   *  PERCENT line the crew's own percent. Absent on an ordinary estimate and on a line added to a
   *  copy afterwards. <b>Owner-only</b>: it travels so the editor can recompute «Бригаді / Твоя
   *  націнка» offline, and it must never be rendered in portal mode. */
  sourceUnitPrice?: number | null;
}

/**
 * POST /api/estimates/{id}/duplicate — the бригадир's two-price workflow.
 *
 * @param itemIds which lines get the markup. **Omit for every WORK line** — materials are bought
 *                at cost and passed through, so marking them up by default would inflate the
 *                client's estimate in a way the master never asked for.
 */
export interface EstimateDuplicateRequest {
  name?: string;
  /** The MAGNITUDE of the change, ≥ 0. `discount` decides the sign. */
  markupPercent: number;
  /** false = markup (prices up), true = discount (prices down). REQUIRED — the backend refuses an
   *  omitted flag (review B-38): it reverses the SIGN of money, and the global
   *  `fail-on-null-for-primitives: false` would otherwise read a missing field as «raise prices». */
  discount: boolean;
  itemIds?: string[];
}

/**
 * POST /api/estimates/{id}/items/markup — raise (or lower) the chosen lines IN PLACE.
 *
 * The small sibling of {@link EstimateDuplicateRequest}: same formula, no copy. Small volumes or
 * work at height are worth more than the catalog says, and the alternative is re-typing each price.
 *
 * @param itemIds REQUIRED, unlike the duplicate's — there is no "all WORK lines" default, because a
 *                mistyped percent applied to everything by omission is not undoable.
 */
export interface EstimateItemsMarkupRequest {
  itemIds: string[];
  /** The MAGNITUDE of the change, ≥ 0. `discount` decides the sign. */
  percent: number;
  /** false = markup (prices up), true = discount (prices down, capped at 100 %). REQUIRED — see
   *  `EstimateDuplicateRequest.discount` (review B-38). */
  discount: boolean;
}

export interface EstimateResponse {
  id: string;
  projectId: string;
  name: string | null;
  status: EstimateStatus;
  /** REGULAR, or ADDENDUM — written by a signed act («Матеріали за чеками до акта № N»). Absent from
   *  an older server and from an estimate built offline, both of which mean REGULAR. */
  kind?: EstimateKind;
  validUntil: string | null;
  notes: string | null;
  /** What the applied bundle promised the client - the finish level and its tolerances (V121).
   *  A SNAPSHOT taken when the bundle was applied, absent for an estimate built by hand. Read
   *  only: there is no request field for it, and re-wording the bundle never touches a signed
   *  estimate. The client reads it under the table in the portal and in the PDF. */
  qualityNote?: string | null;
  createdAt: string;
  updatedAt: string;
  /** When the client signed it. Absent (`non_null`) on anything but a SIGNED estimate. */
  signedAt?: string | null;
  items: EstimateItemResponse[];
  worksSubtotal: number;
  materialsSubtotal: number;
  total: number;
  /** Deposit paid up front (завдаток); null/absent = none. */
  depositAmount?: number | null;
  /** total − deposit, clamped at 0 (залишок). Equals total when no deposit. */
  balance: number;
  /** For a consolidated estimate: the ids of its source estimates (empty otherwise). Their
   *  receipts are offered too when building this estimate's PDF. */
  sourceEstimateIds?: string[];
  /** «Бригаді / Твоя націнка» while the copy is still a draft — absent on anything but a
   *  markup duplicate. Owner-only: never render it in portal mode. */
  crewMargin?: CrewMarginResponse | null;
  /** Why this SIGNED estimate cannot be reopened now — null when it can (or is not signed). */
  reopenBlock?: ReopenBlock | null;
  /** SIGNED by his «Погоджено усно» (V250), not by the client online — the editor says so. */
  agreedOffline?: boolean;
}

/**
 * What stands in the way of «Перевідкрити для змін» (backend `ReopenGuard`), sent with the
 * estimate so the app says so before the tap. `actNumbers` as printed («3», «П-1»).
 */
export interface ReopenBlock {
  reason: 'ADDENDUM' | 'DRAFT_ACT' | 'SENT_ACT' | 'SIGNED_ACT';
  actNumbers: string[];
}

/**
 * The бригадир's own half of the money on a marked-up copy.
 *
 * <p><b>Owner-only.</b> Crew prices are the one number the client must never see — no portal view,
 * no PDF, no share link carries this or `EstimateItemResponse.sourceUnitPrice`, and the backend's
 * `PublicEstimateIsolationTest` fails the build if a public DTO ever grows either name.</p>
 */
export interface CrewMarginResponse {
  /** What the same sheet comes to at the crew's own prices. */
  crewTotal: number;
  /** Client total − crew total. May be negative: a position can be sold below the crew's price. */
  margin: number;
  /** The part of that margin already accepted by SIGNED acts. */
  marginAccepted: number;
  /** Lines added to the copy afterwards, which carry no crew price — they contribute ZERO to the
   *  margin, and the screen names them instead of quietly inflating it. */
  unpricedCount: number;
  unpricedTotal: number;
}

export interface EstimateCreateRequest {
  validUntil?: string;
  notes?: string;
  name?: string;
}

export interface EstimateUpdateRequest {
  status: EstimateStatus;
  validUntil?: string;
  notes?: string;
  name?: string;
}

/**
 * The whole arrangement of an estimate's lines, as dragged. Position is the index in the array and
 * the category travels with each line, so moving a line into another section is one request — see
 * the backend's EstimateItemsOrderRequest for why it is stated in full rather than as a move.
 */
export interface EstimateItemsOrderRequest {
  /** `room` absent = the line stays in its room (V232); '' = out of every room. */
  items: { id: string; category?: string | null; room?: string | null }[];
}

/** One line of a bundle applied offline (`POST /api/estimates/{id}/items/template-line`): no
 *  quantity — it is 0, as the online application leaves it — and a price that may be 0. */
export interface TemplateLineRequest {
  type: ItemType;
  name: string;
  category?: string;
  unit: Unit;
  unitPrice: number;
  sortOrder?: number;
}

export interface EstimateItemRequest {
  type: ItemType;
  name: string;
  category?: string;
  unit: Unit;
  quantity: number;
  unitPrice: number;
  sortOrder?: number;
  /** Selected measurement elements. When present and `quantityManual` is false, the
   *  server recomputes `quantity` from these (authoritative, unit-checked). */
  measurementRefs?: string[];
  quantityManual?: boolean;
  /** For a `PERCENT` line: what it is a percentage OF. Omitted elsewhere. */
  percentBaseKind?: PercentBaseKind | null;
  /** What an older build sends: one base. A current build sends `percentBaseItemIds`. */
  percentBaseItemId?: string | null;
  /** Only with `percentBaseKind: 'POSITION'`, and only ORDINARY lines of the same estimate (V221). */
  percentBaseItemIds?: string[] | null;
  /** The master's own comment (V206). Absent = leave it as is; '' = clear it. */
  note?: string;
  /** Whether the client sees `note`. Absent = leave it as is (a new line: visible). */
  noteVisible?: boolean;
  /** The room of a consolidated estimate (V232). Absent = an edited line stays in its room; '' = out
   *  of every room; on a new line absent and '' both mean none. */
  room?: string;
}

export interface EstimateItemFromCatalogRequest {
  quantity: number;
  sortOrder?: number;
  /** The room of a consolidated estimate the line goes into (V232); absent = none. */
  room?: string;
}

// ---------------------------------------------------------------------------
// Catalog (mirror CatalogItemResponse / CatalogItemRequest)
// ---------------------------------------------------------------------------

/** The works the master ticked for his price list — the whole set (V205). */
export interface PriceListRequest {
  itemIds: string[];
}

/** The price-list picker's state (V205). `configured` false = `itemIds` is our suggestion. */
export interface PriceListResponse {
  /** The live client link; null before the first share or after «Закрити посилання». */
  url: string | null;
  configured: boolean;
  itemIds: string[];
  /** Positions still at the library's price — marked «перевірте» and not suggested. */
  libraryPricedIds: string[];
}

/** «Ринок: ~350 ₴/м²» under the price field — backend `PriceHintResponse` (plan-regional-prices step 4).
 *  OBLAST = median of 3+ masters of his oblast; OBLAST_ESTIMATE = country baseline × his oblast's
 *  factor («орієнтовно»); COUNTRY = the library's market-checked price. */
export interface PriceHintResponse {
  level: 'OBLAST' | 'OBLAST_ESTIMATE' | 'COUNTRY';
  price: number;
  mastersCount: number | null;
  region: Region | null;
  computedAt: string | null;
}

/** «Ціни по областях» — backend `RegionalCatalogPricesResponse` (plan-regional-prices step 2, PRO).
 *  One row per work in the master's catalog that has a figure; joined to the catalog by `itemId`. */
// The backend leaves null fields OUT of the JSON (Jackson `non_null`): an absent figure arrives as
// undefined, never null — test it with `== null`.
export interface RegionalCatalogPricesResponse {
  region: Region;
  /** The oblast's factor against the country; absent — too few masters there for one. */
  factor?: number | null;
  computedAt?: string | null;
  items: RegionalCatalogPriceRow[];
}

export interface RegionalCatalogPriceRow {
  itemId: string;
  /** OBLAST = median of 3+ masters there; OBLAST_ESTIMATE = country × the oblast's factor; absent = none. */
  level?: 'OBLAST' | 'OBLAST_ESTIMATE' | null;
  regionalPrice?: number | null;
  mastersCount?: number | null;
  /** The country baseline, else the library's price. */
  countryPrice?: number | null;
}

export interface CatalogItemResponse {
  id: string;
  name: string;
  category: string | null;
  /** Trade this position belongs to (for the catalog filter); null = "Інше". */
  trade: Trade | null;
  /** Set only when filed under a master-invented trade — `trade` is then always OTHER.
   *  Denormalized alongside its name (a live FK — always current, no snapshot). */
  customTradeId: string | null;
  customTradeName: string | null;
  type: ItemType;
  unit: Unit;
  defaultPrice: number;
  /**
   * What the position actually covers, when the name alone can't say it (backend V116 — «Q3 vs Q4»
   * is not distinguishable by name). READ-ONLY: `CatalogItemRequest` deliberately has no matching
   * field, since a PATCH omitting it would null the text.
   */
  description?: string | null;
  /** The master's own comment (V207); copied into a line added from this position. */
  note?: string | null;
  /**
   * The master's own arrangement (backend V87). Satisfies `Arrangeable`, so the catalog shares the
   * estimate board's drag arithmetic instead of owning a second copy of it.
   */
  sortOrder: number;
  /** Where the LIBRARY files this position's category within its own trade's sequence — for
   *  drywall that is the order the work is actually done in (підготовка → каркас → звукоізоляція →
   *  оздоблення → надбавки). Absent for a folder the master invented, which sorts last.
   *
   *  `sortOrder` cannot answer this: it is ONE global rank across all his trades — which is why the
   *  drywall board once opened on «Каркас і обшивка». */
  categoryOrder?: number | null;
  createdAt: string;
  /** A position we shipped for a trade he has taken off his profile: kept with his price and
   *  still priced from, but left off the catalog screen and the pickers (`useVisibleCatalog`). */
  hidden?: boolean;
}

export interface CatalogItemRequest {
  /** The master's own comment (V207). Absent = leave it as is; '' = clear it. It reaches the lines of
   *  unsigned estimates, except one whose comment he changed in that estimate. */
  note?: string;
  name: string;
  category?: string;
  /** Optional — which trade this position belongs to. Ignored (forced to OTHER) when
   *  `customTradeId` is set. */
  trade?: Trade | null;
  /** Optional — a master-invented trade instead of one of the above. */
  customTradeId?: string | null;
  type: ItemType;
  unit: Unit;
  defaultPrice: number;
}

/** One entry in a batch add-from-catalog request. */
/** «Оновити каталог» from an estimate's card — one transaction (`POST /api/catalog/sync`). Only a
 *  CLIENT price travels: there is no crew-price field, so `sourceUnitPrice` cannot reach the catalog. */
export interface CatalogSyncRequest {
  updates: CatalogSyncPriceUpdateRequest[];
  creates: CatalogSyncNewPositionRequest[];
}

/** A position the master already has takes this price. */
export interface CatalogSyncPriceUpdateRequest {
  catalogItemId: string;
  defaultPrice: number;
}

/** A position the catalog lacks; `id` is client-generated, so a replay finds what it created. */
export interface CatalogSyncNewPositionRequest {
  id: string;
  name: string;
  category?: string | null;
  trade?: Trade | null;
  type: ItemType;
  unit: Unit;
  defaultPrice: number;
}

export interface CatalogSyncResponse {
  updated: number;
  added: number;
}

export interface BatchCatalogItemEntry {
  catalogItemId: string;
  quantity: number;
  sortOrder?: number;
  /** Client-generated id for the line this entry creates — the batch equivalent of the
   *  `X-Entity-Uuid` header, which cannot carry N ids. Makes a replayed offline batch
   *  idempotent PER LINE instead of duplicating the whole selection. */
  id?: string;
  /** The room of a consolidated estimate the line goes into (V232); absent = none. */
  room?: string;
}

// ---------------------------------------------------------------------------
// Object economy (PRO) — expenses + real profit. Owner-only, never in the portal.
// ---------------------------------------------------------------------------

export type ExpenseCategory = 'MATERIALS' | 'LABOR' | 'OTHER';
/** RECEIPT = logged from a receipt import (material cost); MANUAL = hand-entered (unforeseen). */
export type ExpenseSource = 'RECEIPT' | 'MANUAL';

export interface ExpenseResponse {
  id: string;
  amount: number;
  category: ExpenseCategory;
  source: ExpenseSource;
  note: string | null;
  spentAt: string; // ISO date (YYYY-MM-DD)
  createdAt: string;
  /** «Клієнт поверне» (V237): material bought for the client outside the estimate — his debt. */
  clientRepays?: boolean;
}

export interface ExpenseRequest {
  amount: number;
  category: ExpenseCategory;
  note?: string | null;
  spentAt?: string | null;
  /** «Клієнт поверне» (V237) — MATERIALS only; absent = false on create, keep on update. */
  clientRepays?: boolean | null;
}

/** REGULAR — the master authored it; ADDENDUM — the auto-created «Додаткові роботи до акта № N»
 *  rollup a signed act with off-estimate positions leaves behind. */
export type EstimateKind = 'REGULAR' | 'ADDENDUM';

/** One panel in the economy tab's per-estimate list — every SIGNED estimate, regardless of
 *  `countedInEconomy` (the "act" framing). Flag a panel whose amount is NOT in the summary
 *  below it when `countedInEconomy` is false — never silently. */
export interface SignedEstimatePanelResponse {
  id: string;
  name: string | null;
  works: number;
  materials: number;
  /** «% від кошторису» recap, same split as the app's black summary panel — already folded into
   *  works/materials by type, so `total = works + materials` stays correct without adding these. */
  markup: number;
  discount: number;
  total: number;
  countedInEconomy: boolean;
  signedAt: string;
  /** REGULAR vs ADDENDUM — an auto-created «Додаткові роботи до акта № N» rollup gets a badge so
   *  it doesn't read as an estimate the master forgot creating. */
  kind: EstimateKind;
  /** The percent the markup/discount was actually written at — absent when several «% від
   *  кошторису» lines disagree, and then only the amount is shown. Sent by the server because such
   *  a line is measured against its OWN TYPE's subtotal: dividing the amount by works+materials on
   *  the client printed «14,776%» for a discount typed as 15. The discount stays NEGATIVE. */
  markupRate?: number | null;
  discountRate?: number | null;
  /** «Бригаді / Твоя націнка» — present only on a marked-up copy, absent otherwise. */
  crewMargin?: CrewMarginResponse | null;
  /** Why «Перевідкрити для змін» would refuse — null when it would not. */
  reopenBlock?: ReopenBlock | null;
}

/** PRO-only internals — null on `ObjectEconomyResponse` for FREE. Deliberately two numbers
 *  (economy-rework iteration): profit = contracted(counted) − expenses, no works/materials/cash
 *  split — what the master pays out (crew wages included) is logged as an expense instead. */
export interface ObjectEconomyInternalsResponse {
  expenses: number;
  profit: number;
}

/** A payment the client made on the object («Отриманий платіж»). */
export interface PaymentReceiptResponse {
  id: string;
  /** The master's own name for it — null only on a receipt recorded against a stage of the
   *  removed payment plan. */
  label: string | null;
  /** Resolved name to show: `label` if set, else the old stage's purpose, else a fallback. */
  displayLabel: string;
  amount: number;
  receivedAt: string;
  /** «Повернення за матеріал» — the client handing back what the master laid out at the till, not
   *  payment for work. It decides how far the contract is really paid (B-65). */
  materialRefund: boolean;
}

export interface PaymentReceiptRequest {
  /** Required by the server (400 when blank). */
  label?: string | null;
  amount: number;
  receivedAt: string;
  /** Money coming BACK for material, not payment for work — it settles the materials axis and is
   *  kept off the contract (B-65). Omitted = an ordinary payment. */
  materialRefund?: boolean;
}

export interface PaymentReceiptEditRequest {
  amount: number;
  receivedAt: string;
  label?: string | null;
  /** Three-valued on the server: absent leaves the tick alone. */
  materialRefund?: boolean;
}

/** The owner's money summary — PRO-only on `ObjectEconomyResponse.payments` (economy-polish
 *  iteration; null for FREE). Distinct from the portal's own payments card, which stays gated
 *  only by the `payments_visible` toggle regardless of plan. */
export interface PaymentsSummaryResponse {
  contractedTotal: number;
  /** Every hryvnia that arrived, refunds included — `receipts` add up to THIS. */
  received: number;
  /** What is still owed for the WORK: `max(0, contractedTotal - workPaid)` (B-65). */
  remaining: number;
  /** Σ of the receipts ticked «повернення за матеріал» — why `received` and `workPaid` differ. */
  materialRefunds: number;
  /** The material money taken out of the work axis — all of `materialRefunds` (object-money
   *  iteration; B-65 used to cap it at the receipts). */
  refundApplied: number;
  /** `received - refundApplied` — the only half that may be measured against the contract. */
  workPaid: number;
  /** `max(0, workPaid - contractedTotal)`. Said out loud, never clamped away in silence. */
  overpaid: number;
  /** Every payment that arrived, oldest first. */
  receipts: PaymentReceiptResponse[];
}

/** The works axis (acts iteration) — FREE-visible, like `estimates`. How much of the contract the
 *  client has accepted via SIGNED acts, next to how much money has come in. The balance line
 *  (`acceptedByActs − received`) is derived in the PWA: < 0 → «Невідпрацьований аванс», > 0 →
 *  «Заборгованість замовника», 0 → «Розрахунки збігаються». */
export interface ObjectEconomyActsResponse {
  contracted: number;
  acceptedByActs: number;
  received: number;
  /** The value of what the master marked done himself, without an act («Закрити позиції», V236).
   *  Owner-only; «Виконано» = `acceptedByActs + acceptedManually`. */
  acceptedManually?: number | null;
}

/** The materials axis (V129) — FREE-visible, computed unconditionally like `acts`.
 *
 *  <p>Deliberately its OWN axis rather than a line inside the works one: a receipt at the till is a
 *  RECEIVABLE, not contracted work. `contracted`/`acceptedByActs` count ONE estimate set so that
 *  «Прийнято актами» ⊆ «За договором», and a receipt joins the contract only when an act picks it
 *  up. Receipts the master marked «це моя витрата» are absent here — those are object expenses, and
 *  counting them in both places would bill them twice.</p> */
export interface ObjectEconomyMaterialsResponse {
  /** Gross — what the receipts still marked «клієнт відшкодовує» add up to. */
  reimbursable: number;
  /** Σ of the client's payments «на матеріал» — before or after the purchase. */
  refundApplied: number;
  /** `reimbursable - refundApplied`: positive = the client still owes for material, NEGATIVE = his
   *  money the master has not spent on material yet. */
  outstanding: number;
  receiptCount: number;
  /** Photographed but not priced yet — they add nothing to `reimbursable` until a sum is on them. */
  unpricedCount: number;
}

export interface ObjectEconomyResponse {
  /** Every SIGNED estimate of the object — FREE + PRO, always present. */
  estimates: SignedEstimatePanelResponse[];
  /** Contracted / accepted-by-acts / received — FREE + PRO, always present (acts iteration). */
  acts: ObjectEconomyActsResponse;
  /** Materials bought against receipts — FREE + PRO, computed unconditionally like `acts` (V129). */
  materials: ObjectEconomyMaterialsResponse;
  /** Contracted/received/remaining + the payment schedule. PRO only as of the economy-polish
   *  iteration — null for FREE, gated together with `internals` behind one lock teaser. */
  payments: PaymentsSummaryResponse | null;
  /** Profit/cash/expenses — PRO only; null for FREE (render the lock teaser). */
  internals: ObjectEconomyInternalsResponse | null;
}

// ---------------------------------------------------------------------------
// Price-list import (parse → review → commit)
// ---------------------------------------------------------------------------

export type DedupPolicy = 'UPDATE_PRICE' | 'SKIP';

/** Zero-based column indices the parser guessed (any may be null). */
export interface ImportMapping {
  nameCol: number | null;
  priceCol: number | null;
  unitCol: number | null;
}

/** One candidate position from the parse; `issues` (e.g. "unit", "price") flags a
 *  cell that needs the master's attention on the review screen. */
export interface ImportParsedRow {
  gridRow: number;
  name: string;
  unit: Unit | null;
  price: number | null;
  type: ItemType;
  issues: string[];
}

export interface CatalogImportParseResponse {
  /** Raw cell matrix — lets the review screen re-map columns locally, no re-upload. */
  grid: string[][];
  rows: ImportParsedRow[];
  skippedRows: number;
  guessedMapping: ImportMapping;
}

/** A confirmed row; `policy` null = use the batch defaultPolicy when the name exists. */
export interface CatalogImportCommitItem {
  name: string;
  unit: Unit;
  price: number;
  type: ItemType;
  policy: DedupPolicy | null;
}

export interface CatalogImportCommitRequest {
  items: CatalogImportCommitItem[];
  trade: Trade | null;
  defaultPolicy: DedupPolicy;
}

export interface CatalogImportCommitResponse {
  created: number;
  updated: number;
  skipped: number;
}

export interface CatalogResetResponse {
  itemsAdded: number;
}

// ---- object measurements (Заміри) -------------------------------------------

export type MeasurementType =
  | 'SURFACE'
  | 'PARTITION'
  | 'LINEAR'
  /** Electrical points off a plan (шт). */
  | 'ELECTRICAL_POINTS'
  /** Chase length (м.пог) — WORK. Deterministic: bus (if chased) + flagged drops. */
  | 'SHTROBA'
  /** Cable length (м) — MATERIAL. Deterministic: bus + every drop + reserve %. */
  | 'CABLE';

/** Payload shapes (must mirror the backend calculator). */
/**
 * A surface is Σ planes − Σ openings. Each plane is a shape + its dimensions; the
 * unit is chosen once for the whole element and applies to planes and openings alike.
 * Pre-shapes rows are bare `{l, w}` rectangles with no unit — the backend reads a
 * shape-less segment as a rectangle and a missing unit as metres, so there's no
 * migration and old measurements keep their numbers.
 */
export interface SurfaceSegment {
  /** Legacy rectangle sides, in metres. Present only on rows written before shapes. */
  l?: number;
  w?: number;
  /** «poly»: a contour walked side by side — mode = the directions (R/D/L/U), values s1…sN. */
  shape?: 'rect' | 'lshape' | 'trap' | 'attic' | 'tri' | 'cut' | 'direct' | 'poly';
  mode?: string;
  values?: Record<string, number>;
}
export interface SurfacePayload {
  /** Length unit of every dimension below. Absent = metres (pre-shapes payloads). */
  unit?: 'MM' | 'CM' | 'M';
  segments: SurfaceSegment[];
  openings: { w: number; h: number; n: number }[];
}
export interface PartitionPayload {
  height: number;
  width: number;
  depth: number;
  faces: { left: boolean; right: boolean; end: boolean; top: boolean };
}
export interface LinearPayload {
  height: number;
  width: number;
  sides: { left: boolean; right: boolean; top: boolean; bottom: boolean };
  qty: number;
  /** 'length' = a plain running length (result = width × qty), for a skirting run or an
   *  imported reveal total — no reveal-side toggles. Absent = the reveal-sides formula. */
  mode?: 'length';
}
/** Electrical points counted off a plan, grouped by the legend's own wording. */
export interface PointsPayload {
  points: { type: string; count: number; heights: number[]; note?: string | null }[];
}
/**
 * Chase/cable input. ONE payload drives BOTH results (кабель = material, штроба = work),
 * so a `SHTROBA` and a `CABLE` item share this shape. All lengths in MILLIMETRES — that's
 * how plans annotate (h=300 socket, h=900 switch, h=2600 A/C outlet).
 *
 * - CABLE  = busLength + Σ every drop, then × (1 + reserve%). The wire reaches every point.
 * - SHTROBA (chase) = (busLength if busChase) + Σ drops whose point has `chase` — only what
 *   is actually cut. A ceiling bus or an un-plastered wall is left unflagged. No reserve.
 */
export interface ShtrobaPayload {
  /** Height of the horizontal bus above the finished floor. */
  busLevel: number;
  /** true = bus along the top (level = busLevel); false = along the floor (level 0). Per room. */
  busFromTop: boolean;
  /** Explicit length of the horizontal bus (магістраль), mm — set by the master, never guessed. */
  busLength: number;
  /** Whether the bus itself is chased (false when it runs along the ceiling). */
  busChase: boolean;
  /** Slack added to the CABLE only (a chase is cut to size). */
  reservePct: number;
  points: {
    kind: string;
    name?: string;
    h: number;
    qty: number;
    /** Whether THIS drop is chased (false for an un-plastered wall). */
    chase: boolean;
  }[];
}
export type MeasurementPayload =
  | SurfacePayload
  | PartitionPayload
  | LinearPayload
  | PointsPayload
  | ShtrobaPayload;

export interface MeasurementItem {
  id: string;
  name: string;
  type: MeasurementType;
  unit: Unit;
  /** Computed server-side (m² or м.пог) — the source of truth. */
  result: number;
  /** Raw entered data for re-editing (shape depends on `type`). */
  payload: MeasurementPayload;
  sortOrder: number;
}
export interface MeasurementRoom {
  id: string;
  name: string;
  /** Free-text floor label («1», «цоколь»); null = ungrouped. */
  floor: string | null;
  sortOrder: number;
  items: MeasurementItem[];
  areaTotal: number;
  linearTotal: number;
  /** Electrical points (шт) — kept out of the area figure. */
  pieceTotal: number;
}
export interface MeasurementsResponse {
  rooms: MeasurementRoom[];
  areaTotal: number;
  linearTotal: number;
  pieceTotal: number;
}

/** One point type read off a plan (LLM) — a draft to review, nothing persisted yet. */
export interface ElectricalPlanPoint {
  type: string;
  count: number;
  /** h= annotations, millimetres. */
  heights: number[];
  confidence: Confidence;
  note: string | null;
}
/**
 * A FLAT list of point types (variant 2) — the model only counts symbols and reads printed
 * heights; it does NOT group by room or read room sizes. The master distributes the points
 * across rooms himself in the calculator, where lengths are computed deterministically.
 */
export interface ElectricalPlanParseResponse {
  points: ElectricalPlanPoint[];
  /** LED strip is drawn as lines — flagged only, its length is never LLM-estimated. */
  ledStripPresent: boolean;
  warnings: string[];
}
export interface MeasurementRoomRequest {
  name: string;
  floor?: string | null;
  sortOrder?: number;
}

// ---------------------------------------------------------------------------
// Project-documentation import (designer's PDFs/photos → rooms with a package
// of measurements). Mirrors ProjectImportParseResponse / -CommitRequest.
// ---------------------------------------------------------------------------

export interface ProjectImportOpening {
  kind: string;
  wMm: number;
  hMm: number;
  sillMm: number | null;
  /** Reaches the floor (doors, open passages, panoramic windows) → interrupts the skirting. */
  toFloor?: boolean;
  note: string | null;
}

export interface ProjectImportRoom {
  number: string | null;
  name: string | null;
  areaM2: number | null;
  perimeterMm: number | null;
  wallSegmentsMm: number[] | null;
  /** Overall gabarits off the dimension chains, mm — trusted only after the checksum. */
  widthMm: number | null;
  lengthMm: number | null;
  /** L-shaped room: the cut-out corner, mm (null = not applicable / not read). */
  cutWidthMm: number | null;
  cutDepthMm: number | null;
  /** Per-room ceiling height from the plan's printed «H=…мм» (never Нпр/Нпд). */
  ceilingHmm: number | null;
  openings: ProjectImportOpening[];
  confidence: Confidence;
  note: string | null;
  /**
   * Field names on THIS room whose figures were read but not confirmed — `["widthMm"]`. The value
   * is present and usable; the review screen marks it «перепровірити». Optional so a response from
   * a server that predates the field deserializes as undefined rather than breaking the review.
   */
  uncertain?: string[];
}

export interface ProjectImportFloor {
  floor: string | null;
  /** Room numbers actually MARKED on this sheet — the only reliable floor signal when
   *  the schedule table is printed identically on every floor's sheet. */
  roomsOnThisSheet: string[];
  rooms: ProjectImportRoom[];
}

export interface ProjectImportCovering {
  name: string;
  kind: string | null;
  qty: number;
  unit: 'M2' | 'LINEAR_METER';
}

export interface ProjectImportParseResponse {
  floors: ProjectImportFloor[];
  coverings: ProjectImportCovering[];
  /** «Загальна площа» from the schedule footer — the cross-check anchor. */
  totalAreaM2: number | null;
  /** Absolute ceiling height per floor label, mm. */
  ceilingHeightsMm: Record<string, number>;
  warnings: string[];
  /** What the SHEET says it is, off its own stamp — our own label was a filename guess. */
  sheetTitle?: string | null;
}

/** One sheet offered for triage — its extracted TEXT, which is where a title block lives. */
export interface ProjectTriageSheet {
  id: string;
  name: string;
  text: string;
}

/**
 * What the model made of one sheet, reading its own title block.
 *
 * This is what decides which sheets are read in detail. It replaced keyword lists, which were
 * derived from the projects we happened to have and never matched a Russian or English title.
 */
export interface ProjectTriageResult {
  id: string;
  title: string | null;
  /** Same names the client-side classifier uses, so it drops straight in. */
  kind: DocKind;
  floor: string | null;
  /** AFTER = the layout that will exist; EXISTING = the one being demolished. */
  version: 'AFTER' | 'EXISTING' | 'UNKNOWN';
  hasRoomTable: boolean;
  hasDimensions: boolean;
  hasOpeningSizes: boolean;
  /** The model's recommendation, not a command — the master still sees and edits the ticks. */
  worthReading: boolean;
  note: string | null;
}

export interface ProjectImportCommitRoom {
  name: string;
  floor: string | null;
  items: MeasurementItemRequest[];
}

export interface ProjectImportCommitRequest {
  rooms: ProjectImportCommitRoom[];
}
export interface MeasurementItemRequest {
  name: string;
  type: MeasurementType;
  payload: MeasurementPayload;
  sortOrder?: number;
}

// ---- sketch import (LLM vision: a hand-drawn room sketch photo → measurements) -

export type Confidence = 'high' | 'medium' | 'low';

/** One recognised element — a DRAFT verified against our redrawn schema before commit.
 *  `result` is null when a size was unreadable (the field is left blank + flagged). */
export interface SketchParseItem {
  type: MeasurementType;
  name: string;
  unit: Unit;
  confidence: Confidence;
  note: string | null;
  payload: MeasurementPayload;
  result: number | null;
}
export interface SketchParseRoom {
  name: string;
  confidence: Confidence;
  items: SketchParseItem[];
}
export interface SketchParseResponse {
  /**
   * What the sheet turned out to BE. Кроки and a БТІ passport are reviewed here (a passport's floors
   * arrive already held to its printed areas, the verdict in each floor's note). A PRINTED_PLAN — a
   * designer's sheet — is not: the same files go to the project-import flow, or the sheet says it
   * is not read yet.
   */
  sheetKind: 'HAND_DRAWN' | 'PASSPORT' | 'PRINTED_PLAN';
  rooms: SketchParseRoom[];
  /** The unit the sketch's numbers are in — the review's default (a wrong guess is fixable). */
  unitGuess: 'MM' | 'CM' | 'M';
  warnings: string[];
}
export interface SketchCommitRoom {
  name: string;
  items: MeasurementItemRequest[];
}
export interface SketchCommitRequest {
  rooms: SketchCommitRoom[];
}

// ---- estimate import (LLM: Excel/CSV or photo → a ready estimate) ------------

/** One extracted position from the LLM parse. `issues` (e.g. "unit", "quantity",
 *  "price") flags a value that was unreadable/unrecognized — highlighted for review
 *  (important for hand-written photos). `unit`/`quantity`/`unitPrice` may be null. */
export interface EstimateImportParsedItem {
  name: string;
  unit: Unit | null;
  quantity: number | null;
  unitPrice: number | null;
  type: ItemType;
  category: string | null;
  issues: string[];
}

export interface EstimateImportParseResponse {
  items: EstimateImportParsedItem[];
  /** Deposit (завдаток) the model found on the sheet, or null. */
  depositAmount: number | null;
}

/** A confirmed row for commit. `toCatalog` = also add/keep it in the catalog;
 *  `catalogPolicy` (UPDATE_PRICE/SKIP, null → SKIP) resolves a name conflict there. */
export interface EstimateImportCommitItem {
  name: string;
  unit: Unit;
  quantity: number;
  unitPrice: number;
  type: ItemType;
  category: string | null;
  toCatalog: boolean;
  catalogPolicy: DedupPolicy | null;
}

export interface EstimateImportCommitRequest {
  projectId: string;
  estimateName?: string;
  depositAmount?: number | null;
  items: EstimateImportCommitItem[];
}

export interface EstimateImportCommitResponse {
  estimateId: string;
  total: number;
  catalogCreated: number;
  catalogUpdated: number;
  catalogSkipped: number;
}

/** GET /api/catalog/template-updates — how many NEW default-catalog items
 *  (newer than last synced, my trades, not duplicates) the "Add new from
 *  catalog" button would add. Drives the preview ("Знайдено N нових позицій"). */
export interface TemplateUpdatesResponse {
  available: number;
}

/**
 * GET /api/catalog/update-notice — the pending "we changed your catalog" notice.
 *
 * Written by a catalog migration that rewrote the master's OWN catalog without them asking (the
 * V82–V84 tiling rebuild was the first). `pending: false` is the normal answer, so this is a 200
 * with a flag rather than a 404.
 */
/** One pending "your catalog was updated" notice. `kind` tells the two shapes apart: 'COUNT'
 *  carries added/removed (positionName/oldPrice/newPrice null); 'PRICE_DRIFT' carries the other
 *  three (added/removed both 0). The endpoint returns a LIST — a master can have several at once. */
export interface CatalogUpdateNoticeResponse {
  id: string;
  kind: 'COUNT' | 'PRICE_DRIFT';
  added: number;
  removed: number;
  positionName: string | null;
  oldPrice: number | null;
  newPrice: number | null;
}

// ---------------------------------------------------------------------------
// Consolidated estimate — fold several of an object's estimates into one.
// ---------------------------------------------------------------------------

export interface EstimateConsolidateRequest {
  name?: string;
  estimateIds: string[];
}

// ---------------------------------------------------------------------------
// Receipt import — add lines to an open estimate from a receipt photo (PRO).
// Reuses EstimateImportParseResponse for the review; commit is lighter (no
// catalog, no deposit).
// ---------------------------------------------------------------------------

export interface ReceiptItemsCommitItem {
  name: string;
  unit: Unit;
  quantity: number;
  unitPrice: number;
  type: ItemType;
  category: string | null;
}

// ---------------------------------------------------------------------------
// Dictation — free text the master typed or dictated with the keyboard's own
// microphone → positions, matched against HIS catalog. Cut 0: no audio, no
// offline, no PRO gate (an hourly per-account counter bounds it instead).
// ---------------------------------------------------------------------------

/** One proposed position. `issues` is the whole point of the review: a token is present when a
 *  value could NOT be established, so nothing is quietly filled in behind the master's back.
 *  `'catalog'` = nothing in his price list matched what he said (so the price is his to type),
 *  `'unit'` / `'quantity'` / `'price'` = it was not spoken and the catalog had none. */
export interface DictationItem {
  /** The catalog's own wording when matched, otherwise the spoken words. */
  name: string;
  /** What he actually said — kept so a wrong match is visible, not silent. */
  spokenName: string;
  unit: Unit | null;
  quantity: number | null;
  unitPrice: number | null;
  type: ItemType;
  category: string | null;
  /**
   * Trade of the matched catalog row (V125). Null on an unmatched row. Rendered as a small badge
   * on the review row so the master sees under WHICH trade a matched position is filed.
   */
  trade?: Trade | null;
  catalogItemId: string | null;
  issues: string[];
}

export interface DictationParseResponse {
  items: DictationItem[];
}

/** Same shape as the receipt commit, kept separate on purpose — the two flows are free to
 *  diverge (the backend gave dictation its own DTO for the same reason). */
export interface DictationCommitItem {
  name: string;
  unit: Unit;
  quantity: number;
  unitPrice: number;
  type: ItemType;
  category: string | null;
}

// ---------------------------------------------------------------------------
// Object photos — private receipts + progress photos shareable with the client.
// ---------------------------------------------------------------------------

export type PhotoSource = 'RECEIPT' | 'MANUAL';
export type PhotoVisibility = 'PRIVATE' | 'SHARED';

/** One CUSTOM photo folder (persisted so empty ones survive); «Чеки»/«Інше» are virtual. */
export interface ProjectPhotoFolderResponse {
  id: string;
  name: string;
}

export interface ProjectPhotoResponse {
  id: string;
  source: PhotoSource;
  visibility: PhotoVisibility;
  // Optional, not `| null`: the backend serializes with `non_null`, so these keys are ABSENT
  // when empty. Compare with `== null` / `!= null` — a strict `=== null` check is a bug.
  caption?: string | null;
  estimateId?: string | null;
  estimateName?: string | null;
  /** «Чеки» = the reserved 'RECEIPTS' value, «Інше» = null, anything else = a custom folder. */
  folder?: string | null;
  /** Path of the authenticated stream (relative). The client prefixes apiBaseUrl
   *  and sends the bearer token — the storage key is never exposed. */
  fileUrl: string;
  createdAt: string;
  /** The markup's composite (V233, «Розмітка на фото»): what the client sees in place of the photo,
   *  and what the tab shows. Absent = no markup. Carries `?v=` so an edit shows at once. */
  markupUrl?: string | null;
  /** «Приховані роботи» is on for its markup. */
  hiddenWorks?: boolean;
}

/** A photo that goes with an act (V234, «Фото до акта»), as the client is shown it. `fileUrl` is the
 *  owner's authenticated door, with a `?v=` that changes with the picture. */
export interface WorkActPhotoResponse {
  photoId: string;
  caption?: string | null;
  hiddenWorks: boolean;
  fileUrl: string;
}

/** A photo's markup for its owner (V233). `layer` is `markupModel.ts`'s document, read back as is. */
export interface PhotoMarkupResponse {
  photoId: string;
  layer: unknown;
  hiddenWorks: boolean;
  compositeUrl?: string | null;
  version?: number | null;
  updatedAt: string;
}

export type BetaFeature = 'PHOTO_MARKUP';

// ---------------------------------------------------------------------------
// Object notes — free text + optional title/phone a master keeps against an object.
// PRIVATE (never in the portal/PDF/share); no PRO gate. Only `body` is required.
// ---------------------------------------------------------------------------

export interface NoteResponse {
  id: string;
  title: string | null;
  phone: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
}
export interface NoteRequest {
  title?: string | null;
  phone?: string | null;
  body: string;
}

// ---------------------------------------------------------------------------
// Estimate templates — ready-made bundles of works for a typical job.
// `isDefault` separates the 88 system templates from the master's own.
// ---------------------------------------------------------------------------

export interface EstimateTemplateSummary {
  id: string;
  name: string;
  /** What this bundle means, in the client's words (V121) - a finish level and its tolerances.
   *  Copied onto the estimate's `qualityNote` when the bundle is applied. */
  description?: string | null;
  trade: Trade | null;
  /** Set only for a master's OWN template filed under a master-invented trade — always
   *  null for a system default. */
  customTradeId: string | null;
  customTradeName: string | null;
  isDefault: boolean;
  itemCount: number;
}

export interface EstimateTemplateItemView {
  id: string;
  name: string;
  type: ItemType;
  unit: Unit;
  sortOrder: number;
}

/** Add a position to my own template (no quantity/price). Also used to edit one in place. */
export interface TemplateItemRequest {
  name: string;
  type: ItemType;
  unit: Unit;
}

/**
 * The FULL order of a template's positions after a drag — declarative, not a move, so an
 * offline replay lands in the same place however many times it runs. A bundle is a SEQUENCE
 * (what is done after what), so this is real content, not decoration.
 */
export interface TemplateItemsOrderRequest {
  itemIds: string[];
}

export interface EstimateTemplateDetail {
  id: string;
  name: string;
  description?: string | null;
  trade: Trade | null;
  customTradeId: string | null;
  customTradeName: string | null;
  isDefault: boolean;
  items: EstimateTemplateItemView[];
}

/**
 * One picked bundle in an apply request. `itemIds` absent (or empty) means the WHOLE bundle —
 * only a list that actually names positions narrows anything, so a bundle can never silently
 * contribute nothing.
 */
export interface TemplatePickRequest {
  templateId: string;
  itemIds?: string[];
}

/** Body of «create ONE estimate from these bundles, taking only these positions». */
export interface ApplyTemplatesRequest {
  templates: TemplatePickRequest[];
  estimate?: EstimateCreateRequest;
}

/** Body for "save the current estimate as a template" / rename. */
export interface SaveAsTemplateRequest {
  name: string;
  /** Three-valued on a PATCH: absent = leave as it is, `''` = clear, text = write. A plain
   *  rename (and an offline replay of one) must not silently drop the paragraph the client
   *  reads - hence "absent" rather than "null means unchanged". */
  description?: string;
  /** Trade to file it under; null/absent = general (shown under every trade). */
  trade?: Trade | null;
  /** A master-invented trade instead of one of the above — wins over `trade` when set. */
  customTradeId?: string | null;
}

/** Re-file a template under a trade; null = general. */
export interface TemplateTradeRequest {
  trade: Trade | null;
  /** Only takes effect on the caller's OWN template — ignored when re-filing a system default. */
  customTradeId?: string | null;
}

// ---------------------------------------------------------------------------
// Work acts (Акти виконаних робіт) — mirror WorkAct* backend DTOs (acts iteration)
// ---------------------------------------------------------------------------

export type WorkActKind = 'INTERIM' | 'FINAL';
export type WorkActStatus = 'DRAFT' | 'SENT' | 'SIGNED' | 'REJECTED';

/**
 * What an act line IS (B-55). ADJUSTMENT is server-authored — the estimate's own «% від кошторису»
 * prorated by what this act closes — so it carries an `estimateId` with no `estimateItemId`, which
 * used to mean «additional work». Read this, never the two ids: echoing an adjustment back as an
 * additional line would bill the estimate's own discount a second time, in the ADDENDUM.
 */
export type WorkActLineKind = 'ESTIMATE' | 'ADDITIONAL' | 'ADJUSTMENT';

export interface WorkActItemResponse {
  id: string;
  lineKind: WorkActLineKind;
  estimateItemId: string | null;
  estimateId: string | null;
  type: ItemType;
  name: string;
  category: string | null;
  unit: Unit;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  cumulativeBefore: number;
  /** cumulativeBefore + quantity > the estimate line's current quantity — the master decides. */
  exceedsEstimate: boolean;
  sortOrder: number;
}

export interface WorkActReceiptResponse {
  id: string;
  label: string;
  /** What the paper says — never reduced by a return, so it still matches the photo. */
  amount: number;
  /** Part of the material taken back to the shop. What is billed is amount − returnedAmount. */
  returnedAmount: number;
  issuedAt: string | null;
  /** A photo of the paper was uploaded — fetch it from the act's receipt file endpoint. */
  hasPhoto: boolean;
  /** LEGACY: a receipt whose positions were carried into the act as its own lines. Carrying them
   *  was removed (2026-08-28), so this is false on everything new; rows that predate the removal
   *  — some frozen into a SIGNED act — still show the amount as reference only, excluded from
   *  «Разом за чеками»/payable. */
  itemized: boolean;
  /** The same paper filed against the object as well, or absent (B-04). A warning in both
   *  directions: the object's list points here, this points back. */
  duplicateOf?: ReceiptDuplicateRef | null;
  sortOrder: number;
  /** The object receipt this paper was TAKEN from (V235, «Взяти з чеків обʼєкта»), or the one he
   *  confirmed as its twin. After the copy the act's row is the billing truth — no sync either way. */
  sourceProjectReceiptId?: string | null;
  /** Object receipts that may be this paper photographed again — a question, never a link. */
  possibleTwins?: WorkActReceiptPossibleTwin[];
}

/** «Схоже, цей чек уже є в чеках обʼєкта … — це він?» (V235): same sum, ±3 days, no code on either side. */
export interface WorkActReceiptPossibleTwin {
  projectReceiptId: string;
  label: string;
  amount: number;
  /** The paper's date, else the day it was filed. */
  date: string;
  reimbursable: boolean;
}

/**
 * What a read returned for an ACT receipt. recognized=false = soft fallback to manual entry.
 *
 * Deliberately an ALIAS and not a second interface: the server answers both receipt surfaces with
 * one record, and the act's copy having silently lacked the fiscal identity is precisely how B-04
 * went unnoticed — an act receipt could never be identified, so the one duplicate that costs money
 * (the same slip at the till AND on an act) was the one nothing could see.
 */
export type ActReceiptRecognizeResponse = ReceiptRecognizeResponse;

/** What a read returned for an OBJECT receipt, whichever rung read it (V129). Same three footer
 *  fields as the act's, plus the paper's fiscal identity — which is printed in the QR only, so a
 *  vision read leaves both null and neither is ever required. */
export interface ReceiptRecognizeResponse {
  recognized: boolean;
  label: string | null;
  amount: number | null;
  issuedAt: string | null;
  /** Identity of the paper. It FLAGS a duplicate on the read path; it is never a unique key. */
  fiscalFn: string | null;
  fiscalId: string | null;
}

/** One receipt photographed at the till and filed against the OBJECT (V129) — deliberately not
 *  against an act: the master buys before he signs, often before an act exists at all. */
export interface ProjectReceiptResponse {
  id: string;
  /** Never blank — the server names an unlabelled receipt «Чек №N», since only it knows the N. */
  label: string;
  /** 0 = photographed but not priced yet. A legal saved state, not a lost receipt. */
  amount: number;
  issuedAt: string | null;
  hasPhoto: boolean;
  /** true (the default) = the client owes this money back, and it touches no expense. false =
   *  «це моя витрата», posted as a MATERIALS/RECEIPT object expense. */
  reimbursable: boolean;
  /** WHERE the same paper is already filed, or absent — a warning to check, never a refused save:
   *  the photo was already taken by the time we can know. It names the twin rather than just
   *  flagging one (B-04), which is the difference between a warning a master acts on and one he
   *  learns to ignore. */
  duplicateOf?: ReceiptDuplicateRef | null;
  /** The SIGNED act that billed this very paper to the client (B-04). While it is set the receipt
   *  is OUT of «клієнт відшкодовує» — that money moved into «За договором» under a signed document,
   *  and a debt shown in two places gets asked for twice. The row stays, saying where it went. */
  billedOnActId?: string | null;
  billedOnActNumber?: string | null;
  /** Taken into a not-yet-signed act (V235): «В акті № N (ще не підписаний)». With `billedOnActId`
   *  also absent, the receipt can still be taken into an act. */
  inOpenActId?: string | null;
  inOpenActNumber?: string | null;
  sortOrder: number;
  /** SHARED = the object's photos link shows this paper to the client (V231). Optional until every
   *  server answers with it; absent reads as PRIVATE. */
  visibility?: PhotoVisibility;
}

/** Which of the two receipt tables a cross-reference points at (B-04). They are deliberately kept
 *  apart — the till photo belongs to the object, the re-billed paper is frozen into a signed act's
 *  doc_hash — so a «same paper» warning has to say WHERE the twin is. */
export type ReceiptKind = 'OBJECT' | 'ACT';

/** The twin of a receipt: computed on every read, never stored, and never a block — a shop can
 *  legitimately reprint a slip, and only the master is holding the paper. */
export interface ReceiptDuplicateRef {
  kind: ReceiptKind;
  id: string;
  label: string;
  /** The act's display number when `kind` is 'ACT'; absent otherwise. */
  actNumber?: string | null;
}

export interface ProjectReceiptsResponse {
  items: ProjectReceiptResponse[];
  /** What the client still owes back for material bought with the master's money. */
  reimbursableTotal: number;
  /** The «це моя витрата» pile — already object expenses, and absent from the materials axis. */
  ownTotal: number;
  unpricedCount: number;
}

/** A PATCH carries the row's WHOLE text state: the server requires `label` and `amount`, so a
 *  caller changing one of them must send the other back unchanged or it erases it. */
export interface ProjectReceiptRequest {
  label: string;
  amount: number;
  issuedAt?: string | null;
  /** Three-valued, like the server's: omit it to leave «клієнт відшкодовує» exactly as it was. */
  reimbursable?: boolean;
  fiscalFn?: string | null;
  fiscalId?: string | null;
}

export interface WorkActResponse {
  id: string;
  projectId: string;
  number: string;
  /** Optional stage name («Штукатурні роботи») — shown after the number everywhere. */
  title: string | null;
  kind: WorkActKind;
  status: WorkActStatus;
  issuedAt: string;
  periodFrom: string;
  periodTo: string;
  place: string | null;
  contractRef: string | null;
  note: string | null;
  showMaterials: boolean;
  showCumulative: boolean;
  /** Post each receipt as a MATERIALS expense when the act is signed (default on). */
  receiptsToExpenses: boolean;
  /** PDF-appendix-only: whether «ДОДАТОК: ФОТО ЧЕКІВ» renders (portal always shows the photos). */
  showReceiptPhotos: boolean;
  advanceOffset: number | null;
  retentionPercent: number | null;
  sentAt: string | null;
  signedAt: string | null;
  signerName: string | null;
  signedOffline: boolean;
  addendumEstimateId: string | null;
  items: WorkActItemResponse[];
  receipts: WorkActReceiptResponse[];
  total: number;
  receiptsTotal: number;
  payable: number;
  createdAt: string;
  updatedAt: string;
  /** Set only by an offline signature whose client copy was held back: our letter needs a verified
   *  email. The signature itself landed. */
  clientCopyWithheld?: boolean;
  /** Set once a SIGNED FINAL act was made interim («Зробити проміжним», V236); the signed document
   *  itself is unchanged. */
  finalRevertedAt?: string | null;
}

/** «Закрити позиції» (V236): one SIGNED estimate's quantity-bearing lines. */
export interface EstimateManualCloseLine {
  estimateItemId: string;
  type: ItemType;
  name: string;
  category: string | null;
  unit: Unit;
  unitPrice: number;
  quantity: number;
  closedByActs: number | null;
  closedManually: number | null;
}

export interface EstimateManualCloseResponse {
  projectId: string;
  estimateName: string | null;
  lines: EstimateManualCloseLine[];
  /** Nothing is open on the whole object any more — offer «Усе закрито — завершити обʼєкт?». */
  objectAllClosed: boolean;
  objectCompleted: boolean;
}

/** `quantity` is the WHOLE manual mark for the line; 0 removes it. */
export interface EstimateManualCloseRequest {
  lines: { estimateItemId: string; quantity: number }[];
}

export interface WorkActCreateRequest {
  kind: WorkActKind;
  title?: string | null;
  issuedAt: string;
  periodFrom: string;
  periodTo: string;
  place?: string | null;
  contractRef?: string | null;
  note?: string | null;
  showMaterials?: boolean;
  showCumulative?: boolean;
  advanceOffset?: number | null;
}

export interface WorkActUpdateRequest extends WorkActCreateRequest {
  receiptsToExpenses?: boolean;
  /** PDF-appendix-only toggle for the receipt-photo pages (default true). */
  showReceiptPhotos?: boolean;
}

/** Edit an attached receipt (the photo is set once, at upload). */
export interface WorkActReceiptRequest {
  label: string;
  amount: number;
  /** Omitted or null = no return. The server caps it at `amount` (WORK_ACT_RECEIPT_RETURN_TOO_BIG). */
  returnedAmount?: number | null;
  issuedAt?: string | null;
  /** The paper's printed identity off its QR (B-04), the same pair `ProjectReceiptRequest` carries.
   *  It arrives on a PATCH rather than at upload because the photo is saved before anything is read
   *  off it. NOT three-valued: sending it writes it, omitting it leaves the identity alone — the
   *  identity belongs to the photo, not to the numbers beside it. Send it and the server can notice
   *  the same slip is already filed against the object, and stop it being counted twice at sign. */
  fiscalFn?: string | null;
  fiscalId?: string | null;
}

export interface WorkActItemLine {
  estimateItemId: string | null;
  estimateId: string | null;
  type: ItemType;
  name: string;
  category?: string | null;
  unit: Unit;
  unitPrice: number;
  quantity: number;
}

export interface WorkActItemsRequest {
  items: WorkActItemLine[];
}

export interface WorkActSignOfflineRequest {
  signerName: string;
}

export interface ActProgressLine {
  estimateId: string;
  estimateName: string | null;
  estimateCreatedAt: string;
  estimateItemId: string;
  type: ItemType;
  name: string;
  category: string | null;
  unit: Unit;
  unitPrice: number;
  estimateQuantity: number;
  done: number;
  remaining: number;
}

export interface ActProgressResponse {
  lines: ActProgressLine[];
}

/** Owner-side state of one act's client share link (acts iteration, prompt 5). One link = one act,
 *  so this is a single URL (null until first publish) + whether the act is currently shared. */
export interface ActShareStateResponse {
  url: string | null;
  shared: boolean;
}

/** One estimate's own share link (`?t=`) — one link, one estimate, independent of the object's
 *  portal links. Minted/reused by `POST /api/estimates/{id}/share`. */
export interface ShareLinkResponse {
  id: string;
  token: string;
  url: string;
  createdAt: string;
  expiresAt: string | null;
  revoked: boolean;
}

/** Mirrors ClientPreviewResponse: the client's page for one estimate through a ten-minute preview
 *  pass (`?v=`). Not a share link — nothing is minted, nothing is marked sent. */
export interface ClientPreviewResponse {
  url: string;
  expiresAt: string;
}

/** Mirrors PortalPreviewRequest: the estimates ticked in the object's share sheet RIGHT NOW — a
 *  preview of them publishes nothing. */
export interface PortalPreviewRequest {
  estimateIds: string[];
}

// ---------------------------------------------------------------------------
// Shopping list (mirror ShoppingList*Response / ShoppingList*Request)
// ---------------------------------------------------------------------------

/** Where a row came from. CALCULATOR rows are replaced by a recalculation; MANUAL rows never are. */
export type ShoppingListItemSource = 'CALCULATOR' | 'MANUAL' | 'RECEIPT';

/**
 * One row of the list. There is deliberately NO price field: in the shop the master reads the
 * price tag, not our forecast. `edited` is set when he changed the quantity by hand — that is what
 * stops the next recalculation from overwriting his number.
 */
export interface ShoppingListItemResponse {
  id: string;
  materialId?: string | null;
  name: string;
  unit: Unit;
  quantity: number;
  bought: boolean;
  boughtAt?: string | null;
  edited: boolean;
  /** What the last recalculation would have written into this hand-edited row; absent = nothing to offer. */
  suggestedQuantity?: number | null;
  /** The row carries only the difference — something for the same material is already bought. */
  topUp: boolean;
  source: ShoppingListItemSource;
  sourceEstimateId?: string | null;
  note?: string | null;
  sortOrder: number;
  /**
   * One package in `unit` (25 for «мішок по 25 кг»), frozen on the row by the server; the count is
   * derived from `quantity` (`packageCount`). Optional: a phone's offline cache predates them.
   */
  packageSize?: number | null;
  packageName?: string | null;
}

/** The whole list of one object. `id` is null until the first row exists — a list is created lazily. */
export interface ShoppingListResponse {
  id?: string | null;
  projectId: string;
  projectName: string;
  archivedAt?: string | null;
  totalCount: number;
  boughtCount: number;
  /** At least one row came from an estimate that is not signed yet — its figures can still move. */
  sourceEstimateUnsigned: boolean;
  items: ShoppingListItemResponse[];
}

/** One line of the home-screen «🛒 Купити» card. Archived and fully-bought lists are not returned. */
export interface ShoppingListSummaryResponse {
  projectId: string;
  projectName: string;
  totalCount: number;
  boughtCount: number;
}

export interface ShoppingListItemRequest {
  materialId?: string | null;
  name: string;
  unit: Unit;
  quantity: number;
  note?: string | null;
}

/** A partial edit — an absent field means «leave it». */
export interface ShoppingListItemUpdateRequest {
  quantity?: number;
  note?: string;
  /** A new name — the server applies it to a MANUAL row only. */
  name?: string;
  bought?: boolean;
  /** The master's answer to a parked recalculation figure. Both answers clear it. */
  suggestion?: 'ACCEPT' | 'KEEP_MINE';
}

/** The master's habitual calculator answers, keyed by the backend's `MaterialPrefKey` names. */
export interface MaterialPrefsResponse {
  prefs: Record<string, string>;
}

export interface MaterialPrefsRequest {
  prefs: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Material calculator (mirror MaterialCalculation* / Calculated* / Coverage*)
// ---------------------------------------------------------------------------

/**
 * What `qtyPerUnit` multiplies: the line's own quantity, the room's perimeter, the length times the
 * section the master typed (V131), the area times the layer thickness he typed (V137), or — the one
 * that DIVIDES — the area over the loop spacing he typed (`STEP`, V152: «20 м² × 975 ÷ 150 мм»).
 */
export type NormBasis =
  | 'QUANTITY'
  | 'PERIMETER'
  | 'SECTION'
  | 'THICKNESS'
  | 'STEP'
  /** V168: a riser's length in metres, a concrete's rebar ratio in kg/m³, a chase's section in cm². */
  | 'LENGTH'
  | 'REINFORCEMENT'
  | 'CHASE_SECTION'
  /** V227: a fence's sides — a panel per 2,5 m of every side, a post per panel plus one per run. */
  | 'SIDES';

/**
 * One line of the arithmetic behind a material — «Монтаж на стіни · 20 м² × 1 = 20 м²». Shown so
 * the master can check the number rather than trust it. A PERIMETER source has no estimate line
 * behind it, so `estimateItemId` and `name` are both absent and the screen supplies the label.
 */
export interface MaterialSourceLine {
  estimateItemId?: string | null;
  name?: string | null;
  unit: Unit;
  quantity: number;
  qtyPerUnit: number;
  /** The norm `qtyPerUnit` came from — the address a correction is written to. Absent on a tile
   *  layout's row (V203): those tiles were counted, not derived from a norm, so nothing to correct. */
  normId?: string | null;
  /** The coefficient is the master's own, not the shipped one. */
  ownNorm: boolean;
  basis: NormBasis;
  /**
   * The third factor of the two per-position bases, and `basis` says what unit it is in: METRES for
   * a SECTION («12 м.п. × переріз 0,4 м × 2,2»), MILLIMETRES for a THICKNESS («20 м² × 15 мм ×
   * 0,95») and for a STEP, where it DIVIDES («20 м² × 975 ÷ 150 мм»). Absent everywhere else. It is not called `section` any more (V137) — a field named
   * after one of its two meanings is how a millimetre gets rendered as a metre.
   */
  param?: number | null;
  amount: number;
}

/**
 * One material to buy. `baseQuantity` is the norm's own answer, `quantity` the figure after the
 * waste allowance and the round-up to a whole package — the number that goes on the list.
 */
export interface CalculatedMaterialLine {
  materialId: string;
  name: string;
  unit: Unit;
  baseQuantity: number;
  quantity: number;
  wastePercent: number;
  packageSize?: number | null;
  packageName?: string | null;
  packages?: number | null;
  /** The m² in one box of tile — only when someone typed it (the public calculator); else absent. */
  boxSize?: number | null;
  boxes?: number | null;
  sources: MaterialSourceLine[];
}

/**
 * «Порахували матеріали для: Гіпсокартон, Малярні роботи» — the trades of the positions a norm
 * answered for, in the order the estimate mentions them (master's ruling, 2026-09-11). It replaced
 * a «8 з 39» ratio plus a list of everything unanswered: the denominator counted lines that are not
 * buying decisions at all, and the list filled the screen with demolition and cleanup.
 */
export interface MaterialCoverage {
  /** `Trade` codes — labelled through `t('trades.' + code)`. */
  trades: string[];
  /** A counted position carries no trade at all (`estimate_items.trade` is nullable, V125). */
  otherWorks: boolean;
}

/**
 * A figure the estimate cannot supply and we refuse to guess: the room's `PERIMETER`, a box's
 * `SECTION`, or a layer's `THICKNESS` in millimetres (V137). The perimeter is one number for the
 * whole estimate, so it carries no position; the other two belong to ONE position (two boxes in one
 * estimate genuinely differ, and «штукатурка до 2 см» is a bound and not a thickness), so each
 * names it and the screen asks once per position rather than once per material.
 */
export interface MissingParameter {
  /** `PERIMETER`, `SECTION`, `THICKNESS`, `STEP`, (V168) `LENGTH`, `REINFORCEMENT`, `CHASE_SECTION` or (V227) `SIDES`;
   *  a string so another is not a breaking change. */
  parameter: string;
  materialName: string;
  /** Set for the per-position questions, absent for `PERIMETER`. */
  estimateItemId?: string | null;
  positionName?: string | null;
  /**
   * The figure the norm suggests, in the parameter's own unit (V137). It is PRE-FILLED into the
   * field and never applied silently: a number the master can see and overwrite is an answer, a
   * number applied behind his back is a guess wearing our name. A `SECTION` carries none — a
   * короб's розгортка has no honest default.
   */
  suggested?: number | null;
}

/**
 * The three figures the calculator has to ASK for, as the SERVER now remembers them (V142) — the
 * room's perimeter, and the розгортка / thickness of each position that was asked for one.
 *
 * <p>They lived in `localStorage` until then, which is per-device: he answered 5 mm on the phone,
 * opened the same estimate on his laptop and the same card asked again with our suggestion back in
 * the field — one estimate with two shopping lists. An unanswered question has NO entry at all,
 * because the calculation reads a non-positive parameter as missing.</p>
 */
export interface StoredMaterialParams {
  perimeter?: number | null;
  /** Keyed by estimate item id. */
  sections: Record<string, number>;
  thicknesses: Record<string, number>;
  /** A loop spacing in millimetres (V152). Optional: a snapshot restored from before it has none. */
  steps?: Record<string, number>;
  /** V168 — metres, kg/m³, cm². Optional for the same reason. */
  lengths?: Record<string, number>;
  reinforcements?: Record<string, number>;
  chaseSections?: Record<string, number>;
  /** V227 — a fence's sides as the server wrote them back: «25 + 15 + 25; 10». */
  sides?: Record<string, string>;
}

export interface MaterialCalculationResponse {
  materials: CalculatedMaterialLine[];
  coverage: MaterialCoverage;
  parameters: MissingParameter[];
  wastePercent: number;
  perimeter?: number | null;
  /** The estimate behind these figures is signed, so the quantities have stopped moving. */
  estimateSigned: boolean;
  /** There IS work here we could answer for — nothing carries a quantity yet. The ordinary state
   *  of an estimate straight out of a bundle, and a different sentence from «we know no norms
   *  for this work». Optional: an older backend does not send it. */
  quantitiesMissing?: boolean;
  /** What he has ANSWERED on this estimate, so the fields open with his own figures on a device
   *  that has never seen it. Beside `perimeter` and not folded into it: that one is the figure this
   *  calculation USED, which may be one the screen is holding and has not saved yet. */
  answers?: StoredMaterialParams;
  /** The estimate's stored tile layouts, paused ones included (V203). Absent on an older backend. */
  tileLayouts?: TileLayoutView[];
  /** Lines not read by their own name, and how they were read instead — «рахувати як» (V204). */
  matches?: PositionMatch[];
}

/** A library position that buys materials — what a master's wording can be counted as (V204). */
export interface NormPosition {
  key: string;
  name: string;
  unit: Unit;
  trade?: Trade | null;
}

/**
 * RULE — read by a rule (a tile format in the name); MASTER — his own «рахувати як»; NO_MATERIALS — he said it
 * consumes nothing; UNMATCHED — nothing known yet, `suggestions` are the closest positions of its unit.
 */
export interface PositionMatch {
  estimateItemId: string;
  name: string;
  unit: Unit;
  kind: 'RULE' | 'MASTER' | 'NO_MATERIALS' | 'UNMATCHED';
  asKey?: string | null;
  asName?: string | null;
  suggestions: NormPosition[];
}

/** Mirrors MaterialAliasRequest (V204): `asNameKey` absent/null = «не потребує матеріалів». */
export interface MaterialAliasRequest {
  name: string;
  unit: Unit;
  asNameKey?: string | null;
}

/**
 * A tiling line's layout as the master accepted it (V203, iteration-tile-layout). The counts are the
 * engine's (`lib/tileLayout.ts`); the server bounds and stores them. `params` is the layout's inputs as
 * JSON, kept only so «Перерахувати» reopens them.
 */
export interface TileLayoutRequest {
  tileWidthMm: number;
  tileHeightMm: number;
  laidArea: number;
  minTiles: number;
  maxTiles: number;
  spare: number;
  params: string;
  measurementsDeclined?: boolean;
}

/** A stored layout; `paused` = the line's name now states another format, so it is bought by area. */
export interface TileLayoutView {
  estimateItemId: string;
  tileShortMm: number;
  tileLongMm: number;
  laidArea: number;
  minTiles: number;
  maxTiles: number;
  spare: number;
  /** maxTiles + spare — what the laid part puts on the buying list. */
  tilesToBuy: number;
  paused: boolean;
  measurementsDeclined: boolean;
  params: string;
}

/**
 * One card's answer, remembered on the estimate. A PATCH: each card owns its own «Порахувати», so
 * an omitted question is left alone and a **zero forgets** the answer — «not answered» has exactly
 * one spelling, and the calculation reads a non-positive parameter as missing.
 */
export interface MaterialParamsRequest {
  perimeter?: number;
  sections?: Record<string, number>;
  thicknesses?: Record<string, number>;
  steps?: Record<string, number>;
  lengths?: Record<string, number>;
  reinforcements?: Record<string, number>;
  chaseSections?: Record<string, number>;
  /** V227 — text, read on the server («25 + 15 + 25; 10»); a blank string forgets it. */
  sides?: Record<string, string>;
}

/** A correction to one norm's coefficient. Saved as the master's OWN norm, forked on write. */
export interface MaterialNormUpdateRequest {
  qtyPerUnit: number;
}

/**
 * The norm the write LANDED on. `id` is NOT always the one in the URL — correcting a shipped norm
 * forks it, and the fork's id is what comes back.
 */
export interface MaterialNormResponse {
  id: string;
  materialId: string;
  qtyPerUnit: number;
  ownNorm: boolean;
}

/** What the master left on the screen — every number here is his, not re-derived by the server. */
export interface MaterialLineRequest {
  materialId: string;
  quantity: number;
}

export interface MaterialApplyRequest {
  materials: MaterialLineRequest[];
}

/**
 * Whether «Матеріали» is worth offering on this estimate at all (V129). V127 ships norms for
 * DRYWALL only, so on any other trade the screen opens with an empty buying list — «воно збиває з
 * толку» (master). An absent feature is quieter than one that looks broken.
 *
 * One field on purpose: it used to carry line counts nothing read, taken off a denominator the
 * master has since rejected (see `MaterialCoverage`).
 */
export interface MaterialAvailabilityResponse {
  available: boolean;
}

// ---------------------------------------------------------------------------
// «Мої гроші» (V135) — the master's OWN money, across every object and beside them
// ---------------------------------------------------------------------------

export type CashDirection = 'INCOME' | 'EXPENSE';

/**
 * Which table a row of the cash feed lives in. EVERY kind is editable and deletable from this
 * screen — a second door to one record, never a second copy: the write goes through the object's
 * own endpoints, so its rules still hold.
 */
export type CashEntryKind =
  | 'PERSONAL'
  | 'OBJECT_PAYMENT'
  | 'OBJECT_EXPENSE'
  /** A `project_receipt` the client has not paid back yet — money that left the master's pocket at
   *  the till and is recorded in no other table (B-33). Edited through the object's own service. */
  | 'OBJECT_RECEIPT'
  /** A `work_act_receipt` of a SIGNED act that does not post its receipts to expenses. READ-ONLY:
   *  the figure is frozen inside the act's `doc_hash`. */
  | 'ACT_RECEIPT';

/**
 * The first three mirror the object journal's buckets (MATERIALS / LABOR / OTHER) so the union
 * groups honestly; the rest are what an object never knows about — the van, the tools, the tax
 * office. Always optional: a master at the wheel will not pick one.
 */
export type CashCategory =
  | 'MATERIALS' | 'CREW' | 'FUEL' | 'TOOLS' | 'TAXES'
  | 'ADVANCE' | 'WORK' | 'OTHER';

/** Which buttons each direction offers. The server accepts any of them on either. */
export const CASH_EXPENSE_CATEGORIES: CashCategory[] =
  ['MATERIALS', 'CREW', 'FUEL', 'TOOLS', 'TAXES', 'OTHER'];
export const CASH_INCOME_CATEGORIES: CashCategory[] = ['ADVANCE', 'WORK', 'OTHER'];
/**
 * What an OBJECT's expense row can really be. `object_expenses` stores three buckets
 * (MATERIALS / LABOR / OTHER) and `CashCategory.toExpenseCategory` folds everything else into
 * OTHER, so offering FUEL on such a row asked a question and discarded the answer.
 */
export const CASH_OBJECT_EXPENSE_CATEGORIES: CashCategory[] = ['MATERIALS', 'CREW', 'OTHER'];

export interface CashEntryResponse {
  id: string;
  kind: CashEntryKind;
  direction: CashDirection;
  amount: number;
  category?: CashCategory | null;
  note?: string | null;
  /** The authoritative day. */
  happenedOn: string;
  /** Time within the day — absent on object rows, which carry a bare date. */
  happenedAt?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  /** Income the client handed over for material — before or after the purchase. */
  materialRefund: boolean;
  /** The CLIENT's material money, not the master's (object-money iteration): a payment «на
   *  матеріал» or a till receipt «клієнт поверне». Shown without a sign and counted in none of
   *  `income` / `expense` / `earned` — what is still owed is `CashFlowResponse.materials`.
   *  Optional so a cached answer from before this field reads as `false`. */
  clientMaterial?: boolean;
  /** A photo of the paper is stored with the row. */
  hasPhoto?: boolean;
  /** Of a receipt bought for a signed act, the part the client's «на матеріал» money paid — then
   *  `amount` is only what left the master's own pocket, and the paper says `amount + clientShare`.
   *  Absent otherwise. */
  clientShare?: number | null;
  /** The text belongs to something else, so an edit would be a silent no-op: a PLANNED receipt
   *  is named by its payment stage. The sheet shows it read-only. */
  noteLocked: boolean;
  /** The row may be shown but not changed from here. Hide the edit affordance rather than offer a
   *  tap that can only 409. */
  readOnly: boolean;
}

export interface CashMonthTotal {
  /** First day of the month, so the client can re-query exactly that period. */
  month: string;
  income: number;
  expense: number;
  earned: number;
}

export interface CashFlowResponse {
  from: string;
  to: string;
  income: number;
  expense: number;
  /** `income - expense` over the MASTER's money only — the client's material money is in neither. */
  earned: number;
  /** The client's material money that arrived in the period — an INFO line, counted nowhere. */
  refunds: number;
  /** Empty for the YEAR view, which answers `months` instead. */
  entries: CashEntryResponse[];
  months: CashMonthTotal[];
  /** The LIST was cut at the server's cap; the totals above still cover everything. */
  truncated: boolean;
  /** What each client owes for material, or has unspent with the master — ALL TIME, not the
   *  period. Only non-zero balances, largest debt first, narrowed by the object filter. Optional so
   *  a cached answer from before the object-money iteration still renders. */
  materials?: CashMaterialBalance[];
  /** The period's totals per object, most recently active first — the same rule as the top three,
   *  so Σ objects + personal adds up to them. An object that only moved the client's material money
   *  is listed with zeros. Optional: a cached answer from before the split has none. */
  objects?: CashScopeTotal[];
  /** The rows that belong to no object, totalled; absent when there are none. */
  personal?: CashScopeTotal | null;
}

/** One slice of «Мої гроші»'s totals: an object, or (no `projectId`) the personal rows. */
export interface CashScopeTotal {
  projectId?: string | null;
  projectName?: string | null;
  income: number;
  expense: number;
  earned: number;
}

/** One object's material balance with its client. */
export interface CashMaterialBalance {
  projectId: string;
  projectName?: string | null;
  /** Σ of the till receipts «клієнт поверне» not billed on an act. */
  bought: number;
  /** Σ of the client's payments «на матеріал». */
  given: number;
  /** Of `given`, what paid for the receipts on signed acts — no longer the client's. Optional: a
   *  cached answer from before this field has none. */
  toActs?: number;
  /** `bought − (given − toActs)`: positive = the client owes, negative = his money not spent yet. */
  outstanding: number;
}

/**
 * «Гроші обʼєкта» — «Мої гроші» narrowed to one object over its whole life. The same rows and the
 * same arithmetic, so the card and the filtered screen can never disagree.
 */
export interface ObjectMoneyResponse {
  /** Payment for the work that arrived on this object. */
  income: number;
  /** The master's own spending on it. */
  expense: number;
  earned: number;
  /** The client's material balance here — always present, zero included. */
  materials: CashMaterialBalance;
  /** Any crew pay recorded at all. Without one, «Заробив» may be his gross — the card says so. */
  crewRecorded: boolean;
  entries: CashEntryResponse[];
  truncated: boolean;
}

/**
 * This MONTH — a week was too small a window to be worth a glance on the home screen (master's
 * call), so the strip says «Цей місяць» and the tap carries that period into the screen, which
 * otherwise opens on the WEEK. `from`/`to` ride along so neither side re-derives the window.
 */
export interface CashSummaryResponse {
  from: string;
  to: string;
  income: number;
  expense: number;
  earned: number;
  /** false = nothing moved this MONTH (the strip's window), and the home strip does not render. */
  hasEntries: boolean;
}

/**
 * Adding NEVER asks about an object: money that belongs to one is already in that object's journal
 * and arrives on the read path by itself. What lands here is what no object knows about — fuel,
 * tools, taxes, income for work that closed without an act.
 *
 * The same body edits a row of ANY kind; `kind` says which table it lives in. Fields that table has
 * no place for are ignored rather than refused — a payment has no category, and its direction is
 * decided by it being a payment at all.
 */
export interface CashEntryRequest {
  direction: CashDirection;
  amount: number;
  category?: CashCategory | null;
  note?: string | null;
  /** Absent = today, resolved server-side in Europe/Kyiv. The TIME is never sent. */
  happenedOn?: string | null;
  materialRefund: boolean;
  /** Required on an edit; a create is always PERSONAL. */
  kind?: CashEntryKind | null;
}

// ---------- «Перенести в Majstr» (backend V201) ----------

export type TransferDocumentKind = 'ESTIMATE' | 'PRICE_LIST';

/** One line of a file read for the transfer. `section` is the room/part the DOCUMENT names;
 *  `trade` + `category` are where the CATALOG files it (null = not recognised → «Інше»). */
export interface TransferLine {
  name: string;
  unit: Unit | null;
  quantity: number | null;
  unitPrice: number | null;
  type: ItemType;
  section: string | null;
  trade: Trade | null;
  category: string | null;
  issues: string[];
}

export interface TransferParseResponse {
  fileName: string | null;
  kind: TransferDocumentKind;
  objectName: string | null;
  address: string | null;
  clientName: string | null;
  title: string | null;
  depositAmount: number | null;
  items: TransferLine[];
  /**
   * A table read WITHOUT AI (an Excel/CSV price list): its columns and which were taken as name /
   * price / unit, so the master can re-pick them. Null or absent for anything the AI read.
   */
  table?: TransferTable | null;
}

export interface TransferTable {
  /** Labels for the pickers — «Колонка N · header». */
  columns: string[];
  nameCol: number | null;
  priceCol: number | null;
  unitCol: number | null;
}

/** The columns a master re-picked on a table; null = none. */
export type TransferMapping = Pick<TransferTable, 'nameCol' | 'priceCol' | 'unitCol'>;

export interface TransferCatalogLine {
  name: string;
  unit: Unit;
  price: number;
  type: ItemType;
  trade: Trade | null;
  category: string | null;
}

export interface TransferEstimateLine {
  name: string;
  unit: Unit;
  quantity: number;
  unitPrice: number;
  type: ItemType;
  section: string | null;
  trade: Trade | null;
  category: string | null;
}

export interface TransferEstimateDoc {
  /** An existing object, or null with `objectName` for a new one (one per distinct name). */
  projectId: string | null;
  objectName: string | null;
  address: string | null;
  clientName: string | null;
  estimateName: string | null;
  depositAmount: number | null;
  /** null = yes: the estimate's positions also go to the catalog. */
  toCatalog: boolean | null;
  items: TransferEstimateLine[];
}

export interface TransferCommitRequest {
  priceLists: { items: TransferCatalogLine[] }[];
  estimates: TransferEstimateDoc[];
  defaultPolicy: DedupPolicy;
}

export interface TransferCommitResponse {
  objectsCreated: number;
  estimatesCreated: number;
  catalogCreated: number;
  catalogUpdated: number;
  catalogSkipped: number;
  projectIds: string[];
}

// ---------------------------------------------------------------------------
// majster-bot (backend V209): object tasks, the inbox, the Telegram link
// ---------------------------------------------------------------------------

/** «Що треба зробити» on an object — owner-only, never on a portal/PDF/share. */
export interface TaskResponse {
  id: string;
  body: string;
  done: boolean;
  doneAt?: string;
  createdAt: string;
}
export interface TaskRequest {
  body: string;
}
/** A PATCH: an absent field keeps its value. */
export interface TaskUpdateRequest {
  body?: string;
  done?: boolean;
}

export type InboxItemKind = 'SHOPPING' | 'TASK' | 'NOTE' | 'ESTIMATE_LINE' | 'EXPENSE' | 'INCOME';
export type InboxItemStatus = 'PENDING' | 'APPLIED' | 'DISCARDED';
/**
 * Why an item waits instead of being filed. CONFIRM = money, which always waits. ESTIMATE = the object
 * has several open estimates (pick one); NO_DRAFT = none open — every one is signed, or there is none.
 */
export type InboxIssue =
  | 'OBJECT' | 'ESTIMATE' | 'NO_DRAFT' | 'PRICE' | 'UNIT' | 'QUANTITY' | 'AMOUNT' | 'CONFIRM';
export type InboxEntryStatus = 'PARSING' | 'NEW' | 'DONE' | 'FAILED';

export interface InboxItemView {
  id: string;
  kind: InboxItemKind;
  status: InboxItemStatus;
  projectId?: string;
  projectName?: string;
  estimateId?: string;
  text: string;
  quantity?: number;
  unit?: Unit;
  unitPrice?: number;
  itemType?: ItemType;
  amount?: number;
  category?: CashCategory;
  issue?: InboxIssue;
}
export interface InboxEntryView {
  id: string;
  source: 'TELEGRAM' | 'PWA';
  status: InboxEntryStatus;
  rawText: string;
  createdAt: string;
  items: InboxItemView[];
  /** A voice note sent to the bot (V213): `rawText` is what was heard. Optional for an older server. */
  voice?: boolean;
}
/** What one round of processing did. `failures` are the texts a service refused. */
export interface InboxOutcome {
  entry: InboxEntryView;
  fresh: boolean;
  overBudget: boolean;
  failures: string[];
  /** ESTIMATE_LIMIT: «Додаткові роботи» was not created — the FREE per-object estimate cap. */
  notice?: 'ESTIMATE_LIMIT' | 'VERIFY_EMAIL';
}
export interface InboxCreateRequest {
  text: string;
}
/** A PATCH. `clearProject` is how «без обʼєкта» is said — a null projectId means «unchanged». */
export interface InboxItemUpdateRequest {
  kind?: InboxItemKind;
  projectId?: string;
  clearProject?: boolean;
  /** Which open estimate an estimate line goes into, when the object has several. */
  estimateId?: string;
  text?: string;
  quantity?: number;
  unit?: Unit;
  unitPrice?: number;
  amount?: number;
  category?: CashCategory;
}

export interface TelegramStatus {
  /** False when this server has no bot configured — the Profile card hides itself. */
  available: boolean;
  linked: boolean;
  username?: string;
  botUsername?: string;
  /** «Сповіщення в Telegram» (V226): the app's notifications also go to the chat. Absent on an older server. */
  notifications?: boolean;
}

/** PUT /api/telegram/notifications — the master's own switch (V226). */
export interface TelegramNotificationsRequest {
  enabled: boolean;
}

/** Why the home screen offers «Допомога з налаштуванням» (V226). */
export type HelpReason = 'NO_OBJECT' | 'NOT_SENT';

/** GET /api/profile/help-offer — the card, or 204 for none. `phone` = the number shared with the bot. */
export interface HelpOfferResponse {
  reason: HelpReason;
  phone?: string | null;
}

/** A master's rating of Majstr itself (V218). `publishConsent` counts only at 4–5 stars. */
export interface AppReviewRequest {
  rating: number;
  text?: string | null;
  /** Where it was given; absent = the profile. */
  source?: 'PROFILE' | 'PROMPT';
  publishConsent: boolean;
}

/** A published rating of Majstr, as majstr.pro shows it (V218). */
export interface PublicAppReview {
  /** «Олена К.» — never the full name. */
  authorName: string;
  trades: string[];
  rating: number;
  text: string | null;
  monthsInMajstr: number;
  estimates: number;
  signedEstimates: number;
  publishedAt: string;
}

/** `GET /api/public/app-reviews/summary` — every PUBLISHED rating; `average` (one decimal) null at zero. */
export interface PublicAppReviewSummary {
  count: number;
  average: number | null;
}

/** The 24 oblasts and Kyiv city (V219) — mirrors the backend `Region` enum; labels in `regions.*`. */
export const REGIONS = [
  'VINNYTSIA', 'VOLYN', 'DNIPRO', 'DONETSK', 'ZHYTOMYR', 'ZAKARPATTIA', 'ZAPORIZHZHIA', 'IVANO_FRANKIVSK',
  'KYIV_OBLAST', 'KIROVOHRAD', 'LUHANSK', 'LVIV', 'MYKOLAIV', 'ODESA', 'POLTAVA', 'RIVNE', 'SUMY', 'TERNOPIL',
  'KHARKIV', 'KHERSON', 'KHMELNYTSKYI', 'CHERKASY', 'CHERNIVTSI', 'CHERNIHIV', 'KYIV_CITY',
] as const;
export type Region = (typeof REGIONS)[number];

// ---- «Помічник» (iteration-assistant-2a) ----------------------------------------------------------------

export type AssistantStep = 'TELL' | 'PRICE' | 'CHECK' | 'SEND' | 'DONE';

/** One thing the assistant did not hear: one number for it, or the position is left out. */
export interface AssistantQuestion {
  key: string;
  kind: 'QUANTITY' | 'PRICE';
  name: string;
  unit: string;
  /** Pre-filled number: the one quantity he said in the same unit for another position — he still taps «Додати». */
  suggested?: number | null;
  /** The position that number was said for. */
  suggestedFrom?: string | null;
  /** MARKUP = the number is the metres of his «Розмітка на фото» (iteration-assistant-3). */
  suggestedVia?: 'MARKUP' | null;
  /** A PRICE question for a work not in his catalog: «Запам'ятати ціну в каталозі» is offered (iteration-assistant-6). */
  offerRemember?: boolean;
}

/** One run, every figure read from the estimate it made. */
export interface AssistantView {
  id: string;
  step: AssistantStep;
  waitingEmail: boolean;
  heardNothing: boolean;
  projectId?: string | null;
  projectName?: string | null;
  estimateId?: string | null;
  worksTotal?: number | null;
  materialsTotal?: number | null;
  positions: number;
  sections: { name: string; total: number }[];
  approximate: string[];
  questions: AssistantQuestion[];
  startedAt: string;
  sentAt?: string | null;
  sentAs?: 'TEXT' | 'LINK' | 'PDF' | null;
  seconds?: number | null;
  /** «Друге око» on «Перевірка» (iteration-assistant-2b); null before it. */
  secondEye?: AssistantSecondEye | null;
  /** Rows taken as the typical size because he named none — said on «Ціна» so he can change them. */
  assumed?: string[];
  /** Every work line: «Ціна» shows what was heard and corrects its quantity on the row. */
  lines?: AssistantLine[];
  /** VOICE (told or typed) or SKETCH (made from the measurements, iteration-assistant-3). */
  source?: 'VOICE' | 'SKETCH';
  /** What he said names one of his live objects — «Додати в «…» чи новий об'єкт?»; nothing is made until he answers. */
  choices?: AssistantChoice[];
  /** Another request is reading the words right now: wait, do not send them again. */
  busy?: boolean;
  /** A run on the training sample («Спробувати на прикладі»): nothing of it goes to a client. */
  sample?: boolean;
  /** What accepted «Друге око» hints added, lines still in the estimate («Ви додали забуте: +N ₴»); 0 = say nothing. */
  addedByCheck?: number | null;
  /** The last «Це не та робота»: `words` = the pair remembered (null = only replaced); null = nothing to undo. */
  taught?: { words?: string | null; name: string } | null;
  /** A line of this run carries his heard words — a correction can teach from it. */
  teachable?: boolean;
}

/** «Я → Помічник запам'ятав» (iteration-assistant-6). */
export interface AssistantMemory {
  words: { id: string; spoken: string; itemName: string }[];
  muted: { id: string; kind: 'FORGOT' | 'CHEAP'; label: string }[];
}

/** The home card's month line, and whether «Помічник» ever made him a price. */
export interface AssistantSummary {
  monthSent: number;
  monthAdded: number;
  triedAny: boolean;
}

/** One of his live objects the heard address or name matches; `readOnly` — it cannot take an estimate. */
export interface AssistantChoice {
  projectId: string;
  name: string;
  address?: string | null;
  readOnly: boolean;
}

/** One work line of the assistant's estimate; `section` is the name of the section it sits in. */
export interface AssistantLine {
  itemId: string;
  section: string;
  name: string;
  quantity: number;
  unit: string | null;
  unitPrice: number;
  total: number;
}

export interface AssistantHint {
  id: string;
  kind: 'FORGOT' | 'CHEAP' | 'MISMATCH';
  title: string;
  detail?: string | null;
  /** What «Так» adds to the works total (negative = takes away). */
  amount: number;
  state: 'SHOWN' | 'ACCEPTED' | 'REJECTED';
  quantityEditable: boolean;
  /** Null = not known (the floor was not said): the card asks for it, «Так» waits. */
  quantity?: number | null;
  unit?: string | null;
  /** The unit price «Так» adds at — the card recounts the sum from his number. */
  price?: number | null;
}

// ---- «Скласти кошторис» з замірів (iteration-assistant-3) ----------------------------------------------

/** One row of a COUNTS («−/+») or ROOMS (on/off) question. */
export interface AssistantSketchRow {
  room: string;
  roomName: string;
  /** SOCKETS / SWITCHES / LIGHTS / WATER / DRAIN, or FLOOR / WALLS / APRON. */
  what: string;
  n: number;
}

export interface AssistantSketchQuestion {
  key: string;
  /** The chip it belongs to; null = asked whatever is ticked (the ceiling height). */
  trade?: string | null;
  kind: 'YES_NO' | 'CHOICE' | 'NUMBER' | 'COUNTS' | 'ROOMS';
  title: string;
  options: { key: string; label: string }[];
  /** The typical choice. */
  value?: string | null;
  /** The typical number, «типово — виправ». */
  number?: number | null;
  rows: AssistantSketchRow[];
}

export interface AssistantSketchTrade {
  key: string;
  label: string;
  /** One of his profile trades — «Твоє». */
  mine: boolean;
  /** Ticked by default. */
  selected: boolean;
  /** How many questions ticking it adds. */
  questions: number;
  /** False = no price of his own for it: the oblast figures «орієнтовно». */
  ownPrices: boolean;
}

/** GET /api/assistant/sessions/sketch-plan — «Скласти кошторис?», every rule decided by the server. */
export interface AssistantSketchPlan {
  projectId: string;
  projectName: string;
  summary: {
    rooms: number;
    floor: number;
    walls: number;
    ceilings: number;
    windows: number;
    doors: number;
    height?: number | null;
  };
  trades: AssistantSketchTrade[];
  questions: AssistantSketchQuestion[];
}

/** POST /api/assistant/sessions/sketch — an answer not sent takes the typical one. */
export interface AssistantSketchRequest {
  projectId: string;
  trades: string[];
  answers: { key: string; choice?: string | null; number?: number | null; rows?: { room: string; what: string; n: number }[] | null }[];
  /** The electrical routes of his «Розмітка на фото», metres — only a pre-fill, shown «з розмітки». */
  markupMetres?: number | null;
  /** The attempt's id, made by the phone: a retry gets the same run back (deep review A4). */
  id?: string | null;
}

// ---- Підказки майстру (iteration-assistant-4) ------------------------------------------------------------

export type NudgeKind = 'ESTIMATE_NOT_SENT' | 'CLIENT_SILENT' | 'ACT_NOT_SIGNED' | 'CLIENT_OWES';

/** The one nudge on the home screen — facts only, the texts are the PWA's. */
export interface NudgeView {
  kind: NudgeKind;
  /** The estimate, the act, or the object (CLIENT_OWES). */
  entityId: string;
  projectId: string;
  projectName: string;
  entityName?: string | null;
  /** Sent / last edited / completed. */
  since: string;
  /** Whole days since `since` (Kyiv). */
  days: number;
  /** The client last opened the page with it — «відкрив учора, але не підписав». */
  clientViewedAt?: string | null;
  /** The estimate went out as a link (else as text). */
  hasLink: boolean;
}

export interface NudgePrefsView {
  kinds: { kind: NudgeKind; enabled: boolean }[];
  muted: { kind: NudgeKind; entityId: string; projectId: string; projectName: string; name?: string | null }[];
}

/** FREE gets `teasedCount` more hints worth `teasedAmount` behind PRO (`full` false). */
export interface AssistantSecondEye {
  visible: AssistantHint[];
  teasedCount: number;
  teasedAmount: number;
  full: boolean;
}
