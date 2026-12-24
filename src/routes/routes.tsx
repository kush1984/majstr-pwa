import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom';
import { withErrorScreen } from './RouteErrorScreen.tsx';
import { LandingPage } from '@/features/landing/LandingPage.tsx';
import { ProtectedRoute, PublicOnlyRoute } from './ProtectedRoute.tsx';
import { lazyPage } from './lazyPage.ts';
import { tokens } from '@/lib/tokens.ts';
import { routes } from '@/lib/config.ts';
import { captureUtmFromUrl, storeRef } from '@/lib/referral.ts';

// Every screen but the landing is its own chunk (lazyPage): "/" is the SEO entry point, and a guest
// must not download the estimate editor, the photo markup canvas and every other screen to see it.
const LoginPage = lazyPage(() => import('@/features/auth/LoginPage.tsx'), (m) => m.LoginPage);
const RegisterPage = lazyPage(() => import('@/features/auth/RegisterPage.tsx'), (m) => m.RegisterPage);
const AppLayout = lazyPage(() => import('@/features/app/AppLayout.tsx'), (m) => m.AppLayout);
const DashboardPage = lazyPage(
  () => import('@/features/dashboard/DashboardPage.tsx'),
  (m) => m.DashboardPage,
);
const ProjectsPage = lazyPage(() => import('@/features/projects/ProjectsPage.tsx'), (m) => m.ProjectsPage);
const AssistantPage = lazyPage(() => import('@/features/assistant/AssistantPage.tsx'), (m) => m.AssistantPage);
const NudgeSettingsPage = lazyPage(() => import('@/features/nudges/NudgeSettingsPage.tsx'), (m) => m.NudgeSettingsPage);
const AssistantMemoryPage = lazyPage(() => import('@/features/assistant/AssistantMemoryPage.tsx'), (m) => m.AssistantMemoryPage);
const SketchEstimatePage = lazyPage(() => import('@/features/assistant/SketchEstimatePage.tsx'), (m) => m.SketchEstimatePage);
const ProjectDetailPage = lazyPage(
  () => import('@/features/projects/ProjectDetailPage.tsx'),
  (m) => m.ProjectDetailPage,
);
const NewObjectPage = lazyPage(() => import('@/features/projects/NewObjectPage.tsx'), (m) => m.NewObjectPage);
const TradesOnboardingPage = lazyPage(
  () => import('@/features/onboarding/TradesOnboardingPage.tsx'),
  (m) => m.TradesOnboardingPage,
);
const CatalogPage = lazyPage(() => import('@/features/catalog/CatalogPage.tsx'), (m) => m.CatalogPage);
const TransferPage = lazyPage(() => import('@/features/transfer/TransferPage.tsx'), (m) => m.TransferPage);
const PriceListPage = lazyPage(() => import('@/features/catalog/PriceListPage.tsx'), (m) => m.PriceListPage);
const TemplatesPage = lazyPage(() => import('@/features/estimate/TemplatesPage.tsx'), (m) => m.TemplatesPage);
const RegionalPricesPage = lazyPage(
  () => import('@/features/catalog/RegionalPricesPage.tsx'),
  (m) => m.RegionalPricesPage,
);
const ProfilePage = lazyPage(() => import('@/features/profile/ProfilePage.tsx'), (m) => m.ProfilePage);
const EstimateImportPage = lazyPage(
  () => import('@/features/estimate/EstimateImportPage.tsx'),
  (m) => m.EstimateImportPage,
);
const EstimateEditorPage = lazyPage(
  () => import('@/features/estimate/EstimateEditorPage.tsx'),
  (m) => m.EstimateEditorPage,
);
const ActEditorPage = lazyPage(() => import('@/features/acts/ActEditorPage.tsx'), (m) => m.ActEditorPage);
const ManualClosePage = lazyPage(
  () => import('@/features/economy/ManualClosePage.tsx'),
  (m) => m.ManualClosePage,
);
const ShoppingListPage = lazyPage(
  () => import('@/features/shopping/ShoppingListPage.tsx'),
  (m) => m.ShoppingListPage,
);
const ProjectReceiptsPage = lazyPage(
  () => import('@/features/receipts/ProjectReceiptsPage.tsx'),
  (m) => m.ProjectReceiptsPage,
);
const CashFlowPage = lazyPage(() => import('@/features/cash/CashFlowPage.tsx'), (m) => m.CashFlowPage);
const InboxPage = lazyPage(() => import('@/features/inbox/InboxPage.tsx'), (m) => m.InboxPage);
const MaterialCalculatorPage = lazyPage(
  () => import('@/features/materials/MaterialCalculatorPage.tsx'),
  (m) => m.MaterialCalculatorPage,
);
const TileLayoutPage = lazyPage(
  () => import('@/features/materials/TileLayoutPage.tsx'),
  (m) => m.TileLayoutPage,
);
const TelegramCallbackPage = lazyPage(
  () => import('@/features/auth/TelegramCallbackPage.tsx'),
  (m) => m.TelegramCallbackPage,
);
const VerifyEmailPage = lazyPage(
  () => import('@/features/email/VerifyEmailPage.tsx'),
  (m) => m.VerifyEmailPage,
);
const ForgotPasswordPage = lazyPage(
  () => import('@/features/auth/ForgotPasswordPage.tsx'),
  (m) => m.ForgotPasswordPage,
);
const ResetPasswordPage = lazyPage(
  () => import('@/features/auth/ResetPasswordPage.tsx'),
  (m) => m.ResetPasswordPage,
);
const PrivacyPage = lazyPage(() => import('@/features/legal/PrivacyPage.tsx'), (m) => m.PrivacyPage);
const OfferPage = lazyPage(() => import('@/features/legal/OfferPage.tsx'), (m) => m.OfferPage);
const BillingReturnPage = lazyPage(
  () => import('@/features/billing/BillingReturnPage.tsx'),
  (m) => m.BillingReturnPage,
);
const PhotoMarkupPage = lazyPage(
  () => import('@/features/photos/markup/PhotoMarkupPage.tsx'),
  (m) => m.default,
);

/**
 * Partner alias: /liga stores the referral first-touch (ref=liga) then drops the
 * visitor on the normal landing. A clean URL a partner can print/share; the same
 * shape works for any future partner via ?ref=<code>.
 */
function LigaRoute() {
  storeRef('liga');
  // The same tag public/_redirects adds: the visit counter reads UTM, never the ref.
  captureUtmFromUrl('?utm_source=liga');
  return <Navigate to={routes.home} replace />;
}

/**
 * The root "/" gate. A logged-OUT visitor (no token in storage) gets the public
 * marketing landing — no API call, paints instantly. A logged-IN visitor gets
 * the dashboard inside the normal app shell (unchanged from before). Anything
 * subtle about an expired/invalid token is handled by ProtectedRoute → useMe
 * (spinner → retry/redirect), exactly like the other authed routes.
 */
function HomeRoute() {
  if (!tokens.hasAny()) return <LandingPage />;
  return (
    <ProtectedRoute>
      <AppLayout>
        <DashboardPage />
      </AppLayout>
    </ProtectedRoute>
  );
}

/** Exported for tests that check a route's element (e.g. the `/new` redirect). */
export const appRoutes: RouteObject[] = [
  {
    path: routes.login,
    element: (
      <PublicOnlyRoute>
        <LoginPage />
      </PublicOnlyRoute>
    ),
  },
  {
    path: routes.register,
    element: (
      <PublicOnlyRoute>
        <RegisterPage />
      </PublicOnlyRoute>
    ),
  },
  // Public: the email-verification link works whether logged in or out.
  { path: routes.verifyEmail, element: <VerifyEmailPage /> },
  // Public: where Telegram sends the tab back after «Увійти через Telegram» — a sign-in (signed out) or a
  // link from the profile (signed in), so neither PublicOnlyRoute nor ProtectedRoute.
  { path: routes.telegramCallback, element: <TelegramCallbackPage /> },
  // Public: password reset — request a link, then set a new password from the emailed token.
  { path: routes.forgotPassword, element: <ForgotPasswordPage /> },
  { path: routes.resetPassword, element: <ResetPasswordPage /> },
  // Public: the privacy policy is reachable without auth (landing footer, the
  // registration consent link, robots-indexable).
  { path: routes.privacy, element: <PrivacyPage /> },
  // Public: the offer a payment accepts (checkout modal, registration, landing footer).
  { path: routes.offer, element: <OfferPage /> },
  // Public partner alias: stores ref=liga first-touch, then → landing.
  { path: routes.liga, element: <LigaRoute /> },
  // Root: marketing landing for guests, dashboard for authed users.
  { path: routes.home, element: <HomeRoute /> },
  {
    // Authenticated shell — sidebar (desktop) / bottom nav (mobile).
    element: (
      <ProtectedRoute>
        <AppLayout />
      </ProtectedRoute>
    ),
    children: [
      { path: routes.projects, element: <ProjectsPage /> },
      { path: '/projects/:id', element: <ProjectDetailPage /> },
      { path: routes.catalog, element: <CatalogPage /> },
      // Inside the tab shell: its share panel sits above the bottom menu, and «Каталог» stays lit.
      { path: routes.priceList, element: <PriceListPage /> },
      { path: routes.templates, element: <TemplatesPage /> },
      { path: routes.regionalPrices, element: <RegionalPricesPage /> },
      { path: routes.profile, element: <ProfilePage /> },
      { path: routes.nudgeSettings, element: <NudgeSettingsPage /> },
      { path: routes.assistantMemory, element: <AssistantMemoryPage /> },
    ],
  },
  {
    // Full-screen surfaces (no nav chrome) — own back button, like the mockups.
    element: <ProtectedRoute />,
    children: [
      // The combined form is gone (object-first): old links, bookmarks and shortcuts land on the
      // one creation form.
      { path: routes.newEstimate, element: <Navigate to={routes.newObject} replace /> },
      // Static '/projects/new' ranks above the '/projects/:id' detail route.
      { path: routes.newObject, element: <NewObjectPage /> },
      { path: routes.assistant, element: <AssistantPage /> },
      { path: '/projects/assistant/sketch', element: <SketchEstimatePage /> },
      { path: '/projects/assistant/:sessionId', element: <AssistantPage /> },
      // Static '/catalog/import' ranks above nothing dynamic, but keep it here as a
      // full-screen wizard (its own back button), not inside the tab shell.
      // «Імпортувати прайс» became part of «Перенести в Majstr» (2026-11-20): an old link still lands.
      { path: routes.catalogImport, element: <Navigate to={routes.transfer} replace /> },
      { path: routes.transfer, element: <TransferPage /> },
      // Static '/estimates/import' ranks above the dynamic '/estimates/:id'.
      { path: routes.estimateImport, element: <EstimateImportPage /> },
      { path: '/estimates/:id', element: <EstimateEditorPage /> },
      // The material calculator reads ONE estimate's works, so it hangs off that estimate.
      { path: '/estimates/:id/materials', element: <MaterialCalculatorPage /> },
      { path: '/estimates/:id/items/:itemId/tile-layout', element: <TileLayoutPage /> },
      // «Закрити позиції» (V236): the master's own done-marks on one signed estimate.
      { path: '/estimates/:id/close', element: <ManualClosePage /> },
      // Static '/acts/new' ranks above the dynamic '/acts/:id' — the editor on an act that has no
      // server row yet and gets one only on «Зберегти».
      { path: '/acts/new', element: <ActEditorPage /> },
      { path: '/acts/:id', element: <ActEditorPage /> },
      // The shopping list is used in a builders' merchant — full screen, no nav chrome, and it
      // must open offline (the SW's navigation fallback already covers any SPA route).
      { path: '/shopping/:projectId', element: <ShoppingListPage /> },
      // «Чеки обʼєкта» (V129) — the step straight after the shop, and its own screen for the same
      // reason the list is: one job, one gesture, no tab to hunt for.
      { path: '/receipts/:projectId', element: <ProjectReceiptsPage /> },
      // «Розмітка на фото» (V233, beta) — full screen over the photo, its own back and «Готово».
      {
        path: '/projects/:projectId/photos/:photoId/markup',
        element: <PhotoMarkupPage />,
      },
      // «Мої гроші» (V135) — the master's own cash movement. Full-screen, and reached from a
      // one-line strip on the home screen rather than a sixth bottom-nav icon.
      { path: routes.cash, element: <CashFlowPage /> },
      // «Вхідні» (majster-bot) — full-screen like «Мої гроші», reached from a home strip.
      { path: routes.inbox, element: <InboxPage /> },
      // Post-payment landing — polls /me until the webhook grants PRO.
      { path: routes.billingReturn, element: <BillingReturnPage /> },
      // «Чим займаєтесь?» (V190) — full screen, no nav: it comes before the app is set up.
      { path: routes.welcome, element: <TradesOnboardingPage /> },
    ],
  },
  // Unknown route → home; ProtectedRoute bounces to /login if needed.
  { path: '*', element: <Navigate to={routes.home} replace /> },
];

// One pathless root with the app's own error screen: a screen that throws never shows the router's default page.
export const router = createBrowserRouter(withErrorScreen(appRoutes));
