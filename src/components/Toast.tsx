import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast, type ToastKind } from '@/hooks/useToast.ts';
import { cn } from '@/lib/cn.ts';
import { useAnySheetOpen } from '@/lib/openSheets.ts';
import { useBottomBarHeight } from '@/lib/bottomBar.ts';

const kindStyles: Record<ToastKind, string> = {
  success: 'bg-green-50 border-green-300 text-green-900',
  error: 'bg-red-50 border-red-300 text-red-900',
  info: 'bg-gray-50 border-gray-300 text-gray-900',
};

/**
 * Stacks live toasts at the bottom of the screen on mobile — at the TOP while any sheet is open, so
 * they never cover its buttons — and top-right on desktop. Auto-dismisses on a timer set by the
 * `toast()` caller.
 *
 * <p>The viewport is `z-[70]` — above every other layer (Modal `z-50`, ActionMenu/InfoPopover
 * `z-[60]/[61]`) — and that is load-bearing rather than cosmetic. This lives inside `#root`, while
 * a modal is portalled into `<body>`, i.e. appended AFTER it; at an equal z-index painting order is
 * decided by DOM position alone, so every modal covered every toast. On a phone the two even share
 * one corner — the toast sits at `bottom-4`, exactly where the bottom sheet is — so a toast raised
 * from inside a sheet was reported to nobody: the master pressed «Зберегти», the sheet sat there,
 * and the refusal (a missing required field, or a server error) was painted underneath it. A new
 * overlay must stay below 70.</p>
 */
export function ToastViewport() {
  const { t } = useTranslation();
  const { toasts, dismiss } = useToast();
  const sheetOpen = useAnySheetOpen();
  // A screen's sticky action bar (the assistant's «Далі»): on a phone the toasts sit just above it.
  const bar = useBottomBarHeight();
  if (toasts.length === 0) return null;

  return (
    <div
      data-testid="toast-viewport"
      data-placement={sheetOpen ? 'top' : bar > 0 ? 'above-bar' : 'bottom'}
      style={bar > 0 ? ({ '--toast-bottom': `${bar + 12}px` } as CSSProperties) : undefined}
      className={cn(
        'z-[70] pointer-events-none fixed inset-x-0 flex flex-col items-center gap-2 px-4 sm:bottom-auto sm:right-4 sm:top-4 sm:items-end',
        // A sheet's buttons live at the bottom of a phone: while one is open, the toasts go to the
        // top, under the notch (safe-area), and come back down once it closes.
        sheetOpen ? 'top-[calc(env(safe-area-inset-top)+0.75rem)]' : bar > 0 ? 'bottom-[var(--toast-bottom)]' : 'bottom-4',
      )}
    >
      {toasts.map((item) => (
        <div
          key={item.id}
          role="status"
          /*
           * The CARD takes no taps; its two buttons do (review P-32). At `z-[70]` a toast sits
           * over a sheet's own Save row — on a 375 px screen, exactly over it — so a master
           * pressing «Зберегти» again after the first attempt was refused hit the toast telling
           * him it had been refused, and nothing happened. Only the things that ARE controls
           * answer a press now.
           */
          className={cn(
            'pointer-events-none max-w-md rounded-lg border px-4 py-3 text-sm shadow-sm',
            kindStyles[item.kind],
          )}
        >
          <div className="flex items-start gap-3">
            <p className="flex-1">{item.message}</p>
            {item.action && (
              <button
                type="button"
                onClick={() => {
                  dismiss(item.id);
                  item.action?.onClick();
                }}
                className="pointer-events-auto flex-shrink-0 font-semibold text-current underline underline-offset-2"
              >
                {item.action.label}
              </button>
            )}
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              className="pointer-events-auto text-current opacity-60 hover:opacity-100"
              aria-label={t('common.close')}
            >
              ✕
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
