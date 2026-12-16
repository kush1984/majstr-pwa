import type { ReactNode } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import { aUser } from '@/test/factories.ts';
import { WhatsNewModal, WhatsNewSheet } from './WhatsNewSheet.tsx';
import { readSeen } from './whatsNew.ts';

// vitest defines __APP_VERSION__ as 'test', which sorts as 0 — below every release. These tests drive the
// sheet through `seen` instead: an older `seen` than the newest release is «there is something new».
function withMe(node: ReactNode, createdAt: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(ME_QUERY_KEY, aUser({ id: 'u1', createdAt }));
  qc.setQueryData(['catalog', 'update-notice'], []);
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(() => localStorage.clear());

describe('WhatsNewSheet', () => {
  it('a brand-new master sees nothing and his version is remembered', () => {
    render(withMe(<WhatsNewSheet />, new Date().toISOString()));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(readSeen('u1')).toBe('test');
  });

  it('a master already on this version sees nothing', () => {
    localStorage.setItem('majstr.whatsNew.seen.u1', 'test');
    render(withMe(<WhatsNewSheet />, '2026-01-01T00:00:00Z'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it("shows each point in the master's words, «Подивитися» where there is somewhere to go", () => {
    const onClose = vi.fn();
    render(withMe(
      <WhatsNewModal open title={['whatsNew.title', { version: '1.111.0' }]}
        items={[{ id: 'whatsNew', to: '/profile' }, { id: 'objectProgress' }]} onClose={onClose} />,
      '2026-01-01T00:00:00Z',
    ));
    expect(screen.getByText('Що нового у версії 1.111.0')).toBeTruthy();
    expect(screen.getByText(/тепер видно, що саме змінилось/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Подивитися/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /Подивитися/ }));
    expect(onClose).toHaveBeenCalled();
  });

  it('says the small things in one grey line when the release had them too', () => {
    render(withMe(
      <WhatsNewModal open title={['whatsNew.title', { version: '1.111.0' }]} items={[{ id: 'whatsNew' }]} minor
        onClose={() => {}} />,
      '2026-01-01T00:00:00Z',
    ));
    expect(screen.getByText('та дрібні покращення й виправлення')).toBeTruthy();
  });

  it('offers no «Подивитися» to the page that is already open', () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/profile']}>
          <WhatsNewModal open title={['whatsNew.historyTitle']} items={[{ id: 'whatsNew', to: '/profile' }]} onClose={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.queryByRole('button', { name: /Подивитися/ })).toBeNull();
  });

  it('in the history a point does not send him to the history he is reading', () => {
    render(withMe(
      <WhatsNewModal open title={['whatsNew.historyTitle']}
        sections={[{ version: '1.111.0', items: [{ id: 'whatsNew' }, { id: 'samplePdf' }] }]} onClose={() => {}} />,
      '2026-01-01T00:00:00Z',
    ));
    expect(screen.getByText('Після оновлення тепер видно, що саме змінилось.')).toBeTruthy();
    expect(screen.queryByText(/Версія застосунку/)).toBeNull();
    // A point without a history wording reads as in the update sheet.
    expect(screen.getByText(/зразки кошторису й акта тепер можна завантажити в PDF/)).toBeTruthy();
  });
});
