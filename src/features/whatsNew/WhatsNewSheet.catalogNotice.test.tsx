import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import { aUser } from '@/test/factories.ts';
import type { CatalogUpdateNoticeResponse } from '@/api/types.ts';
import { WhatsNewSheet } from './WhatsNewSheet.tsx';

// __APP_VERSION__ is 'test' under vitest, below every release — the decision is pinned to «show» here.
vi.mock('./whatsNew.ts', async (orig) => ({
  ...(await orig<typeof import('./whatsNew.ts')>()),
  decide: () => ({ kind: 'show', items: [{ id: 'whatsNew' }], minor: false }),
}));

const NOTICE_KEY = ['catalog', 'update-notice'];
const notice: CatalogUpdateNoticeResponse = {
  id: 'n1', kind: 'COUNT', added: 3, removed: 0, positionName: null, oldPrice: null, newPrice: null,
};

describe('WhatsNewSheet — one sheet at a time', () => {
  it('waits while «Ваш каталог оновлено» is on screen, and comes once it is closed', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(ME_QUERY_KEY, aUser({ id: 'u1', createdAt: '2026-01-01T00:00:00Z' }));
    qc.setQueryData(NOTICE_KEY, [notice]);
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><WhatsNewSheet /></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();

    act(() => { qc.setQueryData(NOTICE_KEY, []); });
    expect(await screen.findByText(/тепер видно, що саме змінилось/)).toBeTruthy();
  });
});
