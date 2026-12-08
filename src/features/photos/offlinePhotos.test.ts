import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { QueryClient, onlineManager } from '@tanstack/react-query';
import axios from 'axios';
import { clearOutbox, flushOutbox, listOutbox, outboxCount } from '@/lib/outbox/outbox.ts';
import { initOutbox } from '@/lib/outbox/init.ts';
import { photosApi } from '@/api/photos.ts';
import { photoMarkupApi } from '@/api/photoMarkup.ts';
import { tokens } from '@/lib/tokens.ts';
import { aSessionToken } from '@/test/factories.ts';
import {
  PROJECT_PHOTO_ENTITY, addProjectPhoto, dropQueuedPhoto, isPhotoQueued, queuedPhotoFile,
  type ProjectPhotoOpPayload,
} from './offlinePhotos.ts';
import { PHOTO_MARKUP_ENTITY, savePhotoMarkup } from './markup/offlineMarkup.ts';
import { emptyLayer } from './markup/markupModel.ts';
import type { PhotoMarkupResponse, ProjectPhotoResponse } from '@/api/types.ts';

vi.mock('@/api/photos.ts', () => ({ photosApi: { upload: vi.fn(), list: vi.fn(), fetchBlob: vi.fn() } }));
vi.mock('@/api/photoMarkup.ts', () => ({
  photoMarkupApi: { save: vi.fn(), get: vi.fn(), remove: vi.fn() },
  betaFeedbackApi: { send: vi.fn() },
}));

const shot = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2])], 'p.jpg', { type: 'image/jpeg' });
const landed = (id: string) => ({ id, source: 'MANUAL', visibility: 'PRIVATE', fileUrl: `/f/${id}`, createdAt: 'x' }) as ProjectPhotoResponse;
const markup = (photoId: string) => ({
  projectId: 'p1', photoId, layer: emptyLayer(2000, 1500), hiddenWorks: true,
  composite: new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' }),
});

// See offlineReceipts.test.ts: the reconnect subscription is dropped so every flush is explicit.
beforeAll(() => initOutbox(new QueryClient())());

beforeEach(async () => {
  vi.clearAllMocks();
  tokens.set(aSessionToken(), 'r');
  await clearOutbox();
  onlineManager.setOnline(true);
});

describe('addProjectPhoto — the basement, the new block with no signal (O6)', () => {
  it('online: straight up, under the id the phone chose', async () => {
    vi.mocked(photosApi.upload).mockResolvedValue(landed('ph1'));
    const saved = await addProjectPhoto('p1', { id: 'ph1', file: shot(), source: 'MANUAL', folder: null });
    expect(saved.queued).toBe(false);
    expect(vi.mocked(photosApi.upload).mock.calls[0][3]).toBe('ph1');
    expect(await outboxCount()).toBe(0);
  });

  it('offline: the photo waits on the phone with its bytes, and is sent with the same id later', async () => {
    onlineManager.setOnline(false);
    const saved = await addProjectPhoto('p1', { id: 'ph1', file: shot(), source: 'MANUAL', folder: 'Санвузол' });

    expect(saved).toMatchObject({ queued: true, row: { id: 'ph1', folder: 'Санвузол', fileUrl: '' } });
    expect(photosApi.upload).not.toHaveBeenCalled();
    const [op] = await listOutbox();
    expect(op.entity).toBe(PROJECT_PHOTO_ENTITY);
    expect((op.payload as ProjectPhotoOpPayload).file.bytes.byteLength).toBe(6);
    expect(await isPhotoQueued('ph1')).toBe(true);
    expect((await queuedPhotoFile('ph1'))?.size).toBe(6);

    onlineManager.setOnline(true);
    vi.mocked(photosApi.upload).mockResolvedValue(landed('ph1'));
    await flushOutbox();
    const [projectId, file, opts, id] = vi.mocked(photosApi.upload).mock.calls[0];
    expect([projectId, file.size, opts, id]).toEqual(['p1', 6, { source: 'MANUAL', folder: 'Санвузол' }, 'ph1']);
    expect(await outboxCount()).toBe(0);
  });

  it('a network drop mid-upload queues it rather than losing it', async () => {
    vi.mocked(photosApi.upload).mockRejectedValue(new axios.AxiosError('Network Error', 'ERR_NETWORK'));
    const saved = await addProjectPhoto('p1', { id: 'ph1', file: shot(), source: 'MANUAL', folder: null });
    expect(saved.queued).toBe(true);
    expect(await outboxCount()).toBe(1);
  });

  it('a refusal (the cap) is said, not queued', async () => {
    const refusal = new axios.AxiosError('Forbidden', '403', undefined, undefined, {
      status: 403, data: { code: 'PHOTO_LIMIT_REACHED' }, statusText: '', headers: {}, config: {} as never,
    });
    vi.mocked(photosApi.upload).mockRejectedValue(refusal);
    await expect(addProjectPhoto('p1', { id: 'ph1', file: shot(), source: 'MANUAL', folder: null })).rejects.toBe(refusal);
    expect(await outboxCount()).toBe(0);
  });
});

describe('a markup drawn on a photo that is still on the phone', () => {
  it('queues behind the photo even online, and lands after it', async () => {
    onlineManager.setOnline(false);
    await addProjectPhoto('p1', { id: 'ph1', file: shot(), source: 'MANUAL', folder: null });
    onlineManager.setOnline(true);

    // Online now, but the photo is not on the server yet: a PUT first would be a 404.
    expect(await savePhotoMarkup(markup('ph1'))).toEqual({ queued: true });
    expect(photoMarkupApi.save).not.toHaveBeenCalled();
    expect((await listOutbox()).map((o) => o.entity)).toEqual([PROJECT_PHOTO_ENTITY, PHOTO_MARKUP_ENTITY]);

    const order: string[] = [];
    vi.mocked(photosApi.upload).mockImplementation(async () => { order.push('photo'); return landed('ph1'); });
    vi.mocked(photoMarkupApi.save).mockImplementation(async () => { order.push('markup'); return {} as PhotoMarkupResponse; });
    await flushOutbox();
    expect(order).toEqual(['photo', 'markup']);
  });

  it('waits while the photo cannot get through', async () => {
    onlineManager.setOnline(false);
    await addProjectPhoto('p1', { id: 'ph1', file: shot(), source: 'MANUAL', folder: null });
    await savePhotoMarkup(markup('ph1'));
    onlineManager.setOnline(true);

    vi.mocked(photosApi.upload).mockRejectedValue(new axios.AxiosError('Network Error', 'ERR_NETWORK'));
    await flushOutbox();
    expect(photoMarkupApi.save).not.toHaveBeenCalled();
    expect(await outboxCount()).toBe(2);
  });

  it('deleting the queued photo takes its queued markup with it', async () => {
    onlineManager.setOnline(false);
    await addProjectPhoto('p1', { id: 'ph1', file: shot(), source: 'MANUAL', folder: null });
    await savePhotoMarkup(markup('ph1'));

    expect(await dropQueuedPhoto('ph1')).toBe(true);
    expect(await outboxCount()).toBe(0);
  });
});
