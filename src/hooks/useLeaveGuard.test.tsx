import { afterEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import '@/lib/i18n.ts';
import { ConfirmDialog } from '@/components/ConfirmDialog.tsx';
import { resetModalJumpForTests } from '@/lib/modalHistory.ts';
import { useLeaveGuard } from './useLeaveGuard.ts';

function Editor() {
  const blocker = useLeaveGuard(true);
  return (
    <>
      <p>редактор</p>
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        history={blocker.state !== 'blocked'}
        title="Вийти без збереження?"
        message="Зміни не збережено."
        confirmLabel="Вийти"
        onConfirm={() => { if (blocker.state === 'blocked') blocker.proceed(); }}
        onClose={() => { if (blocker.state === 'blocked') blocker.reset(); }} />
    </>
  );
}

/**
 * System «Назад» on a screen with unsaved edits (2026-12-04, the act editor and the markup editor):
 * «Скасувати» has to keep the master on the screen. The router blocks a Back by going FORWARD
 * again, and that lands later — a dialog that pushed its own history entry before it landed
 * wrote over the screen's entry, so «Скасувати» left anyway. Driven by a real POP on the browser
 * router, not a click on ✕. jsdom lands that traversal sooner than Chromium does, so the race
 * itself only shows in a real browser; what is pinned here is that the question pushes no entry.
 */
describe('useLeaveGuard — system back', () => {
  afterEach(() => resetModalJumpForTests());

  function renderAtEditor() {
    window.history.replaceState(null, '', '/list');
    const router = createBrowserRouter([
      { path: '/list', element: <p>список</p> },
      { path: '/edit', element: <Editor /> },
    ]);
    render(<RouterProvider router={router} />);
    act(() => { void router.navigate('/edit'); });
    return router;
  }

  it('«Скасувати» keeps the editor and its address', async () => {
    renderAtEditor();
    await screen.findByText('редактор');

    act(() => { window.history.back(); });
    await screen.findByText('Вийти без збереження?');
    await waitFor(() => expect(window.location.pathname).toBe('/edit'));
    expect(JSON.stringify(window.history.state)).not.toContain('majstrModal');

    fireEvent.click(screen.getByRole('button', { name: 'Скасувати' }));
    await waitFor(() => expect(screen.queryByText('Вийти без збереження?')).toBeNull());
    // Give any stray traversal the time it would take to land.
    await act(() => new Promise((r) => setTimeout(r, 100)));

    expect(window.location.pathname).toBe('/edit');
    expect(screen.getByText('редактор')).toBeTruthy();
  });

  it('«Вийти» leaves, one step back', async () => {
    renderAtEditor();
    await screen.findByText('редактор');

    act(() => { window.history.back(); });
    await screen.findByText('Вийти без збереження?');
    fireEvent.click(screen.getByRole('button', { name: 'Вийти' }));

    await screen.findByText('список');
    expect(window.location.pathname).toBe('/list');
  });
});
