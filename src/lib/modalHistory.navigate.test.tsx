import { afterEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { createBrowserRouter, RouterProvider, useNavigate } from 'react-router-dom';
import '@/lib/i18n.ts';
import { Modal } from '@/components/Modal.tsx';
import { resetModalJumpForTests } from './modalHistory.ts';

function Editor() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  return (
    <>
      <p>редактор</p>
      <button type="button" onClick={() => setOpen(true)}>відкрити</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Шторка">
        {/* «Зберегти» that takes him to what it made — the commonest sheet that navigates. */}
        <button type="button" onClick={() => { setOpen(false); void navigate('/made'); }}>зберегти</button>
      </Modal>
    </>
  );
}

/**
 * A sheet whose own button navigates (save → the new screen) used to leave its history entry under the
 * new screen: one «Назад» later the master stood on the same screen again, and only the second one
 * moved him (review P1-1, open since 2026-10-18).
 */
describe('a sheet that navigates as it saves', () => {
  afterEach(() => resetModalJumpForTests());

  it('one «Назад» from the new screen is one screen back', async () => {
    window.history.replaceState(null, '', '/list');
    const router = createBrowserRouter([
      { path: '/list', element: <p>список</p> },
      { path: '/edit', element: <Editor /> },
      { path: '/made', element: <p>нове</p> },
    ]);
    render(<RouterProvider router={router} />);
    act(() => { void router.navigate('/edit'); });
    await screen.findByText('редактор');

    fireEvent.click(screen.getByRole('button', { name: 'відкрити' }));
    await screen.findByText('Шторка');
    fireEvent.click(screen.getByRole('button', { name: 'зберегти' }));
    await screen.findByText('нове');
    await act(() => new Promise((r) => setTimeout(r, 50)));

    act(() => { window.history.back(); });
    await screen.findByText('редактор');
    expect(window.location.pathname).toBe('/edit');
    expect(screen.queryByText('Шторка')).toBeNull();

    act(() => { window.history.back(); });
    await waitFor(() => expect(window.location.pathname).toBe('/list'));
    await screen.findByText('список');
  });
});
