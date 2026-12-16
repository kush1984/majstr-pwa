import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import { aUser } from '@/test/factories.ts';
import { readCarry, saveCarry } from '@/lib/calcCarry.ts';

vi.mock('@/api/projects.ts', () => ({ projectsApi: { fromCalculator: vi.fn() } }));
vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
const navigate = vi.fn();
vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => navigate }));

import { projectsApi } from '@/api/projects.ts';
import { CalcCarryHandler, justRegistered } from './CalcCarryHandler.tsx';

function withMe(node: ReactNode, createdAt: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(ME_QUERY_KEY, aUser({ id: 'u1', createdAt }));
  qc.setQueryData(['catalog', 'update-notice'], []);
  return <QueryClientProvider client={qc}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.mocked(projectsApi.fromCalculator).mockResolvedValue({ projectId: 'p1', estimateId: 'e1', missing: [] });
});

describe('CalcCarryHandler — the calculation from the website becomes his object', () => {
  it('a master who just registered gets it at once: one create, the carry erased, the object opened', async () => {
    saveCarry('TILE', { area: 12.5, format: 'T300X600' });
    const id = readCarry()?.objectId;
    render(withMe(<CalcCarryHandler />, new Date().toISOString()));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/projects/p1'));
    expect(projectsApi.fromCalculator).toHaveBeenCalledWith('TILE', { area: 12.5, format: 'T300X600' }, id);
    expect(readCarry()).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a master who already had an account is ASKED — nothing is made behind his back', async () => {
    saveCarry('DRYWALL', { area: 8, work: 'WALL' });
    render(withMe(<CalcCarryHandler />, '2026-01-01T00:00:00Z'));

    expect(await screen.findByText('Створити обʼєкт з цього розрахунку?')).toBeTruthy();
    expect(projectsApi.fromCalculator).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Створити обʼєкт' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/projects/p1'));
  });

  it('«Ні, не треба» forgets the calculation', async () => {
    saveCarry('DRYWALL', { area: 8, work: 'WALL' });
    render(withMe(<CalcCarryHandler />, '2026-01-01T00:00:00Z'));

    fireEvent.click(await screen.findByRole('button', { name: 'Ні, не треба' }));
    expect(readCarry()).toBeNull();
    expect(projectsApi.fromCalculator).not.toHaveBeenCalled();
  });

  it('the question waits behind «Ваш каталог оновлено» — never two sheets at once', async () => {
    saveCarry('DRYWALL', { area: 8, work: 'WALL' });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(ME_QUERY_KEY, aUser({ id: 'u1', createdAt: '2026-01-01T00:00:00Z' }));
    qc.setQueryData(['catalog', 'update-notice'], [
      { id: 'n1', kind: 'COUNT', added: 3, removed: 0, positionName: null, oldPrice: null, newPrice: null },
    ]);
    render(<QueryClientProvider client={qc}><MemoryRouter><CalcCarryHandler /></MemoryRouter></QueryClientProvider>);
    expect(screen.queryByRole('dialog')).toBeNull();

    act(() => { qc.setQueryData(['catalog', 'update-notice'], []); });
    expect(await screen.findByText('Створити обʼєкт з цього розрахунку?')).toBeTruthy();
  });

  it('nothing carried, nothing happens', () => {
    render(withMe(<CalcCarryHandler />, new Date().toISOString()));
    expect(projectsApi.fromCalculator).not.toHaveBeenCalled();
  });

  it('«just registered» is the last two hours', () => {
    const now = Date.parse('2026-12-16T12:00:00Z');
    expect(justRegistered('2026-12-16T11:00:00Z', now)).toBe(true);
    expect(justRegistered('2026-12-16T09:00:00Z', now)).toBe(false);
    expect(justRegistered(undefined, now)).toBe(false);
  });
});
