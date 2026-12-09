import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { ManualClosePage } from './ManualClosePage.tsx';
import { actsApi } from '@/api/acts.ts';
import { projectsApi } from '@/api/projects.ts';
import type { EstimateManualCloseResponse } from '@/api/types.ts';

vi.mock('@/api/acts.ts', () => ({ actsApi: { manualClose: vi.fn(), saveManualClose: vi.fn() } }));
vi.mock('@/api/projects.ts', () => ({ projectsApi: { setStatus: vi.fn(() => Promise.resolve({})), get: vi.fn(() => Promise.resolve({ status: 'COMPLETED' })) } }));
vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

function view(over: Partial<EstimateManualCloseResponse> = {}): EstimateManualCloseResponse {
  return {
    projectId: 'p1', estimateName: 'Санвузол',
    lines: [
      { estimateItemId: 'i1', type: 'WORK', name: 'Штукатурка', category: 'Стіни', unit: 'M2',
        unitPrice: 145, quantity: 100, closedByActs: 30, closedManually: null },
      { estimateItemId: 'i2', type: 'WORK', name: 'Ґрунтування', category: 'Стіни', unit: 'M2',
        unitPrice: 50, quantity: 20, closedByActs: 20, closedManually: null },
    ],
    objectAllClosed: false, objectCompleted: false,
    ...over,
  };
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/estimates/:id/close', element: <ManualClosePage /> },
      { path: '*', element: <div>інший екран</div> },
    ],
    { initialEntries: ['/estimates/e1/close'] },
  );
  render(<QueryClientProvider client={qc}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(actsApi.manualClose).mockResolvedValue(view());
});

describe('ManualClosePage («Закрити позиції», V236)', () => {
  it('a tick closes what the acts left open; a line the acts closed is not offered', async () => {
    vi.mocked(actsApi.saveManualClose).mockResolvedValue(view());
    renderPage();

    const row = (await screen.findByText('Штукатурка')).closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(row).getByRole('checkbox'));
    expect(within(row).getByDisplayValue('70')).toBeTruthy();
    const closed = screen.getByText('Ґрунтування').closest('.rounded-card') as HTMLElement;
    expect(within(closed).getByRole<HTMLInputElement>('checkbox').disabled).toBe(true);
    expect(within(closed).getByText('✓ закрито актами')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(() => expect(actsApi.saveManualClose).toHaveBeenCalledWith('e1', {
      lines: [{ estimateItemId: 'i1', quantity: 70 }],
    }));
  });

  it('more than is open keeps «Зберегти» shut', async () => {
    renderPage();
    const row = (await screen.findByText('Штукатурка')).closest('.rounded-card') as HTMLElement;
    fireEvent.change(within(row).getByRole('textbox'), { target: { value: '71' } });

    expect(within(row).getByText(/Не більше ніж 70/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Зберегти' }).disabled).toBe(true);
  });

  it('when nothing is left open on the object, it offers to complete it', async () => {
    vi.mocked(actsApi.saveManualClose).mockResolvedValue(view({ objectAllClosed: true }));
    renderPage();
    const row = (await screen.findByText('Штукатурка')).closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(row).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Зберегти' }));

    expect(await screen.findByText('Усе закрито — завершити обʼєкт?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Так, завершити' }));
    await waitFor(() => expect(projectsApi.setStatus).toHaveBeenCalledWith('p1', 'COMPLETED'));
  });
});
