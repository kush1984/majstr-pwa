import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { leaveScreen } from '@/lib/modalHistory.ts';

/**
 * «←» on a full-screen page = the system «Назад» (owner, 2026-12-25): back to the screen he came from. A
 * hard-coded target that PUSHED made the system «Назад» walk in a circle (object → act → «←» → object →
 * «Назад» → act…).
 *
 * The ROUTER's index, not `history.length`: that counts other sites and the entries an open sheet pushes, so
 * «back» could leave the app or land on nothing. With no history of ours (a link opened straight away) the
 * fallback REPLACES this screen — the system «Назад» then leaves, it never returns here.
 *
 * Every «←» goes through here together: a push in one place and -1 in another make the circle again.
 */
export function canGoBack(): boolean {
  return ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0;
}

export function useGoBack(fallback: string): () => void {
  const navigate = useNavigate();
  return useCallback(() => {
    const back = canGoBack();
    // An open sheet has its own entry above the screen (modalHistory): -1 alone would take only the sheet's
    // and leave him on the screen he is leaving (the delete confirm, «Усе закрито — завершити обʼєкт?»).
    const sheets = leaveScreen(!back);
    if (back) {
      void navigate(-1 - sheets);
    } else if (sheets > 0) {
      // Nothing of ours below: down off the sheets onto the screen, then the fallback takes the screen's place —
      // no sheet entry is left behind it.
      const landed = () => {
        window.removeEventListener('popstate', landed);
        void navigate(fallback, { replace: true });
      };
      window.addEventListener('popstate', landed);
      window.history.go(-sheets);
    } else {
      void navigate(fallback, { replace: true });
    }
  }, [navigate, fallback]);
}
