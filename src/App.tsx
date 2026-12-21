import { Suspense } from 'react';
import { RouterProvider } from 'react-router-dom';
import { router } from '@/routes/routes.tsx';
import { FullPageSpinner } from '@/routes/ProtectedRoute.tsx';
import { ToastViewport } from '@/components/Toast.tsx';
import { OfflineBanner } from '@/components/OfflineBanner.tsx';
import { UpdateBanner } from '@/components/UpdateBanner.tsx';
import { SenderSheetHost } from '@/features/sender/SenderSheetHost.tsx';
import { TrialOfferHost } from '@/features/email/TrialOfferHost.tsx';
import { TelegramOfferHost } from '@/features/inbox/TelegramOfferHost.tsx';
import { PendingPurchaseHost } from '@/features/upgrade/PendingPurchaseHost.tsx';

export function App() {
  return (
    <>
      <OfflineBanner />
      {/* The one boundary for every lazy screen (routes/lazyPage.ts). Above the router on purpose: a
          navigation is a transition, and a boundary that is already on screen keeps the current
          screen up while the next chunk loads — the spinner shows only on a cold start. */}
      <Suspense fallback={<FullPageSpinner />}>
        <RouterProvider router={router} />
      </Suspense>
      <SenderSheetHost />
      <TrialOfferHost />
      <TelegramOfferHost />
      <PendingPurchaseHost />
      <UpdateBanner />
      <ToastViewport />
    </>
  );
}
