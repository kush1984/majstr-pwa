import { lazy, Suspense } from 'react';
import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom';
import { LoginPage } from '@/features/auth/LoginPage.tsx';
import { RegisterPage } from '@/features/auth/RegisterPage.tsx';
import { LandingPage } from '@/features/landing/LandingPage.tsx';
import { AppLayout } from '@/features/app/AppLayout.tsx';
import { DashboardPage } from '@/features/dashboard/DashboardPage.tsx';
import { ProjectsPage } from '@/features/projects/ProjectsPage.tsx';
import { ProjectDetailPage } from '@/features/projects/ProjectDetailPage.tsx';
import { NewObjectPage } from '@/features/projects/NewObjectPage.tsx';
import { TradesOnboardingPage } from '@/features/onboarding/TradesOnboardingPage.tsx';
import { CatalogPage } from '@/features/catalog/CatalogPage.tsx';
import { TransferPage } from '@/features/transfer/TransferPage.tsx';
import { PriceListPage } from '@/features/catalog/PriceListPage.tsx';
import { TemplatesPage } from '@/features/estimate/TemplatesPage.tsx';
import { RegionalPricesPage } from '@/features/catalog/RegionalPricesPage.tsx';
import { ProfilePage } from '@/features/profile/ProfilePage.tsx';
import { EstimateImportPage } from '@/features/estimate/EstimateImportPage.tsx';
import { EstimateEditorPage } from '@/features/estimate/EstimateEditorPage.tsx';
import { ActEditorPage } from '@/features/acts/ActEditorPage.tsx';
import { ManualClosePage } from '@/features/economy/ManualClosePage.tsx';
import { ShoppingListPage } from '@/features/shopping/ShoppingListPage.tsx';
import { ProjectReceiptsPage } from '@/features/receipts/ProjectReceiptsPage.tsx';
import { CashFlowPage } from '@/features/cash/CashFlowPage.tsx';
import { InboxPage } from '@/features/inbox/InboxPage.tsx';
import { MaterialCalculatorPage } from '@/features/materials/MaterialCalculatorPage.tsx';
import { TileLayoutPage } from '@/features/materials/TileLayoutPage.tsx';
import { VerifyEmailPage } from '@/features/email/VerifyEmailPage.tsx';
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage.tsx';
import { ResetPasswordPage } from '@/features/auth/ResetPasswordPage.tsx';
import { PrivacyPage } from '@/features/legal/PrivacyPage.tsx';
import { BillingReturnPage } from '@/features/billing/BillingReturnPage.tsx';
// «Розмітка на фото» (beta) is its own chunk: a canvas editor most masters never open must not
// grow the main bundle that every one of them downloads (open-questions: main chunk past 2 MB).
const PhotoMarkupPage = lazy(() => import('@/features/photos/markup/PhotoMarkupPage.tsx'));
import { ProtectedRoute, PublicOnlyRoute } from './ProtectedRoute.tsx';
import { tokens } from '@/lib/tokens.ts';
import { routes } from '@/lib/config.ts';
import { captureUtmFromUrl, storeRef } from '@/lib/referral.ts';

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
  // Public: password reset — request a link, then set a new password from the emailed token.
  { path: routes.forgotPassword, element: <ForgotPasswordPage /> },
  { path: routes.resetPassword, element: <ResetPasswordPage /> },
  // Public: the privacy policy is reachable without auth (landing footer, the
  // registration consent link, robots-indexable).
  { path: routes.privacy, element: <PrivacyPage /> },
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
        element: <Suspense fallback={null}><PhotoMarkupPage /></Suspense>,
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

export const router = createBrowserRouter(appRoutes);
