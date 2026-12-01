import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { PhotosLinkSheet } from './PhotosLinkSheet.tsx';
import type { ProjectPhotoResponse, ProjectReceiptResponse } from '@/api/types.ts';

/**
 * The photos link (V231): photos and receipts marked «Показати клієнту», nothing else. The sheet has
 * no picker — it only says how many are marked, and says ZERO out loud, because an empty page sent to
 * a client reads as «майстер нічого не зробив».
 */

const holder = vi.hoisted(() => ({
  photos: [] as Partial<ProjectPhotoResponse>[],
  receipts: [] as Partial<ProjectReceiptResponse>[],
}));
vi.mock('./usePhotos.ts', () => ({ usePhotos: () => ({ data: holder.photos }) }));
vi.mock('@/features/receipts/useProjectReceipts.ts', () => ({
  useProjectReceipts: () => ({ data: { items: holder.receipts } }),
}));
const share = vi.hoisted(() => ({ phone: false, shareNatively: vi.fn(async () => 'shared' as const) }));
vi.mock('@/lib/shareLink.ts', () => ({
  canShareNatively: () => share.phone,
  shareNatively: share.shareNatively,
}));
vi.mock('@/api/photosLink.ts', () => ({
  photosLinkApi: {
    state: vi.fn(async () => ({ url: 'https://api.majstr.pro/photos/index.html?f=tok' })),
    revoke: vi.fn(),
  },
}));

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <PhotosLinkSheet open onClose={() => {}} projectId="p1" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  share.phone = false;
  share.shareNatively.mockClear();
  holder.photos = [];
  holder.receipts = [];
});

describe('PhotosLinkSheet', () => {
  it('says out loud that nothing is marked yet', () => {
    holder.photos = [{ id: 'a', visibility: 'PRIVATE' }];
    holder.receipts = [{ id: 'r', visibility: 'PRIVATE', hasPhoto: true }];
    show();

    expect(screen.getByText(/клієнт побачить порожню сторінку/)).toBeTruthy();
  });

  it('counts the marked photos and the marked receipts that have a photo', () => {
    holder.photos = [{ id: 'a', visibility: 'SHARED' }, { id: 'b', visibility: 'PRIVATE' }];
    holder.receipts = [
      { id: 'r1', visibility: 'SHARED', hasPhoto: true },
      { id: 'r2', visibility: 'SHARED', hasPhoto: false },
      { id: 'r3' }, // an older server answers without the field — private
    ];
    show();

    expect(screen.getByText('Клієнт побачить 2 фото')).toBeTruthy();
    expect(screen.queryByText(/порожню сторінку/)).toBeNull();
  });

  it('promises no prices and offers the link', async () => {
    show();

    expect(screen.getByText(/Без кошторисів, цін і грошей/)).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: /Копіювати посилання/ })).toBeTruthy());
  });

  it('on a phone sends straight to a messenger, as the estimate does', async () => {
    share.phone = true;
    show();

    const send = screen.getByRole('button', { name: /Поділитися \(Viber, Telegram, SMS\)/ });
    await waitFor(() => expect((send as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(send);

    await waitFor(() => expect(share.shareNatively).toHaveBeenCalledWith(
      'https://api.majstr.pro/photos/index.html?f=tok', 'Фото з об’єкта'));
  });

  it('on a desktop only copies — no system share (review P1-8)', () => {
    show();

    expect(screen.queryByRole('button', { name: /Viber, Telegram/ })).toBeNull();
  });

  it('offers Telegram, Viber and WhatsApp with the link filled in — on a desktop too', async () => {
    show();

    const tg = await screen.findByRole('link', { name: 'Telegram' });
    expect(tg.getAttribute('href')).toBe(
      'https://t.me/share/url?url=https%3A%2F%2Fapi.majstr.pro%2Fphotos%2Findex.html%3Ff%3Dtok&text='
      + encodeURIComponent('Фото з об’єкта'));
    expect(screen.getByRole('link', { name: 'Viber' }).getAttribute('href'))
      .toMatch(/^viber:\/\/forward\?text=.*photos%2Findex\.html%3Ff%3Dtok$/);
    expect(screen.getByRole('link', { name: 'WhatsApp' }).getAttribute('href'))
      .toMatch(/^https:\/\/wa\.me\/\?text=.*%3Ff%3Dtok$/);
  });
});
