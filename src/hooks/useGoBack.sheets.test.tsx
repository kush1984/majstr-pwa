import { afterEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import '@/lib/i18n.ts';
import { Modal } from '@/components/Modal.tsx';
import { ConfirmDialog } from '@/components/ConfirmDialog.tsx';
import { resetModalJumpForTests } from '@/lib/modalHistory.ts';
import { useLeaveGuard } from './useLeaveGuard.ts';
import { useGoBack } from './useGoBack.ts';

/**
 * useGoBack from an OPEN sheet (review of 2026-12-25): the sheet has its own entry above the screen
 * (modalHistory), so -1 took only that entry and the screen stayed — the delete confirm, the act's delete,
 * «Усе закрито — завершити обʼєкт?». Real router, real Modal.
 */
function Editor({ closeFirst = false, nested = false, dirty = false, leaveOnClose = false }: {
  closeFirst?: boolean; nested?: boolean; dirty?: boolean; leaveOnClose?: boolean;
}) {
  const goBack = useGoBack('/fallback');
  const [sheet, setSheet] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const blocker = useLeaveGuard(dirty);
  return (
    <>
      <p>кошторис</p>
      <button type="button" onClick={() => (nested ? setSheet(true) : setConfirm(true))}>видалити</button>
      <Modal open={sheet} onClose={() => setSheet(false)} title="Дії">
        <button type="button" onClick={() => setConfirm(true)}>видалити кошторис</button>
      </Modal>
      <ConfirmDialog
        open={confirm}
        title="Видалити кошторис?"
        message="Назавжди"
        confirmLabel="Так, видалити"
        onClose={() => {
          setConfirm(false);
          // ManualClose's «Ні»: closing the question leaves too — it must not run on the leave's own pops.
          if (leaveOnClose) goBack();
        }}
        onConfirm={() => {
          if (closeFirst) {
            setConfirm(false);
            setSheet(false);
          }
          goBack();
        }}
      />
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        history={false}
        title="Вийти без збереження?"
        message="Зміни пропадуть"
        confirmLabel="Вийти"
        onConfirm={() => blocker.proceed?.()}
        onClose={() => blocker.reset?.()}
      />
    </>
  );
}

const pause = (ms = 60) => act(() => new Promise((r) => setTimeout(r, ms)));

async function open(editor: React.ReactNode, withHistory: boolean) {
  window.history.replaceState(null, '', withHistory ? '/list' : '/edit');
  const router = createBrowserRouter([
    { path: '/list', element: <p>список</p> },
    { path: '/fallback', element: <p>запасний</p> },
    { path: '/edit', element: editor },
  ]);
  render(<RouterProvider router={router} />);
  if (withHistory) act(() => { void router.navigate('/edit'); });
  await screen.findByText('кошторис');
}

async function confirmDelete(nested = false) {
  fireEvent.click(screen.getByRole('button', { name: 'видалити' }));
  if (nested) fireEvent.click(await screen.findByRole('button', { name: 'видалити кошторис' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Так, видалити' }));
}

describe('useGoBack with sheets open (review 2026-12-25)', () => {
  afterEach(() => resetModalJumpForTests());

  it('1. the confirm is open → goBack → the previous screen; «Назад» never brings the deleted one back', async () => {
    await open(<Editor />, true);
    await confirmDelete();
    await screen.findByText('список');
    expect(window.location.pathname).toBe('/list');
    await pause(1200);
    expect(window.location.pathname).toBe('/list');
    act(() => { window.history.back(); });
    await pause();
    expect(window.location.pathname).not.toBe('/edit');
  });

  it('«Усе закрито — завершити обʼєкт?»: its «Ні» leaves too, yet the pops of the leave never run it → one screen back', async () => {
    await open(<Editor leaveOnClose />, true);
    await confirmDelete();
    await screen.findByText('список');
    await pause(1200);
    expect(window.location.pathname).toBe('/list');
    act(() => { window.history.back(); });
    await pause();
    expect(window.location.pathname).not.toBe('/edit');
  });

  it('2. the sheet closes in the same click as goBack → exactly one screen back, not two', async () => {
    await open(<Editor closeFirst />, true);
    await confirmDelete();
    await screen.findByText('список');
    await pause(1200);
    expect(window.location.pathname).toBe('/list');
  });

  it('3. two sheets one over the other → the same', async () => {
    await open(<Editor nested closeFirst />, true);
    await confirmDelete(true);
    await screen.findByText('список');
    await pause(1200);
    expect(window.location.pathname).toBe('/list');
  });

  it('4. no history + a sheet open → the fallback, and no sheet entry left behind it', async () => {
    await open(<Editor />, false);
    await confirmDelete();
    await screen.findByText('запасний');
    expect(window.location.pathname).toBe('/fallback');
    await pause(1200);
    act(() => { window.history.back(); });
    await pause();
    expect(window.location.pathname).not.toBe('/edit');
  });

  it('the leave guard: «Скасувати» keeps the screen, and the sheet still closes on the system «Назад»', async () => {
    await open(<Editor nested dirty />, true);
    fireEvent.click(screen.getByRole('button', { name: 'видалити' }));
    fireEvent.click(await screen.findByRole('button', { name: 'видалити кошторис' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Так, видалити' }));
    // Refused: the question, and «Скасувати» keeps him here.
    await screen.findByText('Вийти без збереження?');
    fireEvent.click(screen.getAllByRole('button', { name: 'Скасувати' }).at(-1) as HTMLElement);
    await pause(300);
    expect(window.location.pathname).toBe('/edit');
    expect(screen.getByText('Дії')).toBeTruthy();
    // The sheets still answer «Назад»: the top one closes, the screen stays.
    act(() => { window.history.back(); });
    await pause(300);
    expect(window.location.pathname).toBe('/edit');
    await waitFor(() => expect(screen.queryByText('Видалити кошторис?')).toBeNull());
  });
});
