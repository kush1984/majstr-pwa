import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import '@/lib/i18n.ts';

const captureException = vi.hoisted(() => vi.fn());
vi.mock('@/lib/sentry.ts', () => ({ captureException }));

import { withErrorScreen } from './RouteErrorScreen.tsx';

function Broken(): never {
  throw new Error('the screen broke');
}

describe('a screen that throws while rendering (2026-12-24)', () => {
  beforeEach(() => {
    captureException.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {}); // React logs the caught render error
  });

  it('shows the app’s own error screen, reports once, never the router’s «Unexpected Application Error»', async () => {
    const router = createMemoryRouter(withErrorScreen([{ path: '/', element: <Broken /> }]), { initialEntries: ['/'] });
    render(<RouterProvider router={router} />);

    expect(await screen.findByText('Щось пішло не так')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Оновити сторінку' })).toBeTruthy();
    expect(screen.queryByText(/Unexpected Application Error/)).toBeNull();
    expect(captureException).toHaveBeenCalledTimes(1);
    expect((captureException.mock.calls[0][0] as Error).message).toBe('the screen broke');
  });

  it('a screen that renders is untouched', async () => {
    const router = createMemoryRouter(withErrorScreen([{ path: '/', element: <p>Головна</p> }]), { initialEntries: ['/'] });
    render(<RouterProvider router={router} />);
    expect(await screen.findByText('Головна')).toBeTruthy();
    expect(captureException).not.toHaveBeenCalled();
  });
});
