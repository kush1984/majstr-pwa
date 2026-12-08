import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { ActPhotosSection, nextOrder, pickable } from './ActPhotosSection.tsx';
import { actsApi } from '@/api/acts.ts';
import { photosApi } from '@/api/photos.ts';
import type { ProjectPhotoResponse, WorkActPhotoResponse } from '@/api/types.ts';

vi.mock('@/api/acts.ts', () => ({
  actsApi: {
    photos: vi.fn(() => Promise.resolve([])),
    setPhotos: vi.fn((_: string, ids: string[]) => Promise.resolve(ids.map((photoId) => ({
      photoId, hiddenWorks: false, fileUrl: `/api/acts/a1/photos/${photoId}/file` })))),
  },
}));
vi.mock('@/api/photos.ts', () => ({
  photosApi: {
    list: vi.fn(() => Promise.resolve([])),
    fetchBlobUrl: vi.fn(() => Promise.resolve('blob:photo')),
  },
}));
vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

function photo(id: string, over: Partial<ProjectPhotoResponse> = {}): ProjectPhotoResponse {
  return { id, source: 'MANUAL', visibility: 'PRIVATE', fileUrl: `/api/projects/p1/photos/${id}/file`,
    createdAt: '2026-12-01T10:00:00Z', ...over };
}

function renderSection(props: Partial<Parameters<typeof ActPhotosSection>[0]> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return render(<ActPhotosSection actId="a1" projectId="p1" locked={false} offer {...props} />, { wrapper });
}

describe('pickable', () => {
  it('puts «Приховані роботи» first, keeps the rest newest-first, and leaves receipts out', () => {
    const list = [photo('new'), photo('hidden', { hiddenWorks: true }), photo('receipt', { folder: 'RECEIPTS' }), photo('old')];
    expect(pickable(list).map((p) => p.id)).toEqual(['hidden', 'new', 'old']);
  });
});

describe('nextOrder', () => {
  it('keeps what was on the act in its place, appends the newly ticked, drops the unticked', () => {
    expect(nextOrder(['b', 'a'], new Set(['a', 'c', 'd']), ['d', 'c', 'b', 'a'])).toEqual(['a', 'd', 'c']);
    expect(nextOrder(['a'], new Set(), ['a'])).toEqual([]);
  });
});

describe('ActPhotosSection', () => {
  beforeEach(() => vi.clearAllMocks());

  it('without the beta and without photos, shows nothing', async () => {
    const { container } = renderSection({ offer: false });
    await waitFor(() => expect(actsApi.photos).toHaveBeenCalled());
    expect(container.innerHTML).toBe('');
  });

  it('a signed act shows its photos, and nothing changes them', async () => {
    vi.mocked(actsApi.photos).mockResolvedValueOnce([
      { photoId: 'x', hiddenWorks: true, fileUrl: '/api/acts/a1/photos/x/file?v=1' } satisfies WorkActPhotoResponse,
    ]);
    renderSection({ locked: true, offer: false });
    expect(await screen.findByText(/Приховані роботи/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Додати з фото|Змінити фото/ })).toBeNull();
  });

  it('the master ticks photos and the act saves them, hidden works first', async () => {
    vi.mocked(photosApi.list).mockResolvedValueOnce([photo('p1'), photo('p2', { hiddenWorks: true })]);
    renderSection();

    fireEvent.click(await screen.findByRole('button', { name: 'Додати з фото обʼєкта' }));
    const tiles = await screen.findAllByRole('button', { pressed: false });
    tiles.forEach((tile) => fireEvent.click(tile));
    fireEvent.click(screen.getByRole('button', { name: /Готово · 2/ }));

    await waitFor(() => expect(actsApi.setPhotos).toHaveBeenCalledWith('a1', ['p2', 'p1']));
  });
});
