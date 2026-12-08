import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { QueryClient, onlineManager } from '@tanstack/react-query';
import axios from 'axios';
import { clearOutbox, flushOutbox, listOutbox, outboxCount } from '@/lib/outbox/outbox.ts';
import { initOutbox } from '@/lib/outbox/init.ts';
import { photoMarkupApi } from '@/api/photoMarkup.ts';
import { tokens } from '@/lib/tokens.ts';
import { aSessionToken } from '@/test/factories.ts';
import {
  PHOTO_MARKUP_ENTITY, PHOTO_CACHE_MAX, clearMarkupDraft, queuedMarkup, readMarkupDraft, removePhotoMarkup,
  savePhotoMarkup, trimCache, writeMarkupDraft, type PhotoMarkupOpPayload,
} from './offlineMarkup.ts';
import { emptyLayer, type MarkupLayer } from './markupModel.ts';
import type { PhotoMarkupResponse } from '@/api/types.ts';

vi.mock('@/api/photoMarkup.ts', () => ({
  photoMarkupApi: { save: vi.fn(), get: vi.fn(), remove: vi.fn() },
  betaFeedbackApi: { send: vi.fn() },
}));

const composite = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' });
const layer = (mm: number): MarkupLayer => ({
  ...emptyLayer(2000, 1500),
  items: [{ id: 'd1', kind: 'dim', a: { x: 0, y: 0 }, b: { x: 900, y: 0 }, mm, source: 'manual', color: 'green' }],
});
const req = (mm: number) => ({ projectId: 'p1', photoId: 'ph1', layer: layer(mm), hiddenWorks: true, composite: composite() });

// See offlineReceipts.test.ts: the reconnect subscription is dropped so every flush is explicit.
beforeAll(() => initOutbox(new QueryClient())());

beforeEach(async () => {
  vi.clearAllMocks();
  tokens.set(aSessionToken(), 'r');
  await clearOutbox();
  onlineManager.setOnline(true);
});

describe('savePhotoMarkup — on site, often without signal', () => {
  it('online: straight to the server, nothing queued', async () => {
    vi.mocked(photoMarkupApi.save).mockResolvedValue({} as PhotoMarkupResponse);
    expect(await savePhotoMarkup(req(2450))).toEqual({ queued: false });
    expect(await outboxCount()).toBe(0);
    const sent = vi.mocked(photoMarkupApi.save).mock.calls[0];
    expect(sent[0]).toBe('p1');
    expect(JSON.parse(sent[2].layer).items[0].mm).toBe(2450);
    expect(sent[2].hiddenWorks).toBe(true);
  });

  it('offline: the layer AND the composite wait in the outbox, and the editor reopens the queued one', async () => {
    onlineManager.setOnline(false);
    expect(await savePhotoMarkup(req(2450))).toEqual({ queued: true });

    expect(photoMarkupApi.save).not.toHaveBeenCalled();
    const [op] = await listOutbox();
    expect(op.entity).toBe(PHOTO_MARKUP_ENTITY);
    expect((op.payload as PhotoMarkupOpPayload).composite.bytes.byteLength).toBe(4);
    expect((await queuedMarkup('ph1'))?.layer?.items[0]).toMatchObject({ mm: 2450 });
  });

  it('three offline saves of one photo are ONE op — the last', async () => {
    onlineManager.setOnline(false);
    await savePhotoMarkup(req(1000));
    await savePhotoMarkup(req(2000));
    await savePhotoMarkup(req(3000));
    expect(await outboxCount()).toBe(1);
    expect((await queuedMarkup('ph1'))?.layer?.items[0]).toMatchObject({ mm: 3000 });
  });

  it('a network drop mid-save queues instead of losing the work', async () => {
    vi.mocked(photoMarkupApi.save).mockRejectedValueOnce(new axios.AxiosError('Network Error', 'ERR_NETWORK'));
    expect(await savePhotoMarkup(req(2450))).toEqual({ queued: true });
    expect(await outboxCount()).toBe(1);
  });

  it('a refusal (the beta switched off) surfaces and queues nothing', async () => {
    const refused = new axios.AxiosError('Forbidden', 'ERR_BAD_REQUEST', undefined, undefined,
      { status: 403, data: { code: 'BETA_NOT_ENABLED' } } as never);
    vi.mocked(photoMarkupApi.save).mockRejectedValueOnce(refused);
    await expect(savePhotoMarkup(req(2450))).rejects.toBe(refused);
    expect(await outboxCount()).toBe(0);
  });

  it('back online, the queued markup is sent with its composite and leaves the queue', async () => {
    onlineManager.setOnline(false);
    await savePhotoMarkup(req(2450));
    onlineManager.setOnline(true);
    vi.mocked(photoMarkupApi.save).mockResolvedValue({} as PhotoMarkupResponse);

    await flushOutbox();

    expect(photoMarkupApi.save).toHaveBeenCalledTimes(1);
    const sent = vi.mocked(photoMarkupApi.save).mock.calls[0];
    expect(sent[1]).toBe('ph1');
    expect(sent[2].composite.size).toBe(4);
    expect(await outboxCount()).toBe(0);
  });
});

describe('a queued markup never outlives a newer one (review)', () => {
  it('an online save drops the older save still queued from offline', async () => {
    onlineManager.setOnline(false);
    await savePhotoMarkup(req(1000));
    onlineManager.setOnline(true);
    vi.mocked(photoMarkupApi.save).mockResolvedValue({} as PhotoMarkupResponse);

    expect(await savePhotoMarkup(req(2000))).toEqual({ queued: false });
    expect(await outboxCount()).toBe(0);
    await flushOutbox();
    expect(photoMarkupApi.save).toHaveBeenCalledTimes(1); // the 1000 never replays over the 2000
  });

  it('an online removal drops the queued save — the drawing does not come back', async () => {
    onlineManager.setOnline(false);
    await savePhotoMarkup(req(1000));
    onlineManager.setOnline(true);
    vi.mocked(photoMarkupApi.remove).mockResolvedValue(undefined);

    expect(await removePhotoMarkup('p1', 'ph1')).toEqual({ queued: false });
    expect(photoMarkupApi.remove).toHaveBeenCalledWith('p1', 'ph1');
    expect(await outboxCount()).toBe(0);
  });

  it('an offline removal replaces the queued save, opens clean, and replays as a removal', async () => {
    onlineManager.setOnline(false);
    await savePhotoMarkup(req(1000));
    expect(await removePhotoMarkup('p1', 'ph1')).toEqual({ queued: true });

    const ops = await listOutbox();
    expect(ops.map((o) => o.type)).toEqual(['delete']);
    expect(await queuedMarkup('ph1')).toEqual({ layer: null, hiddenWorks: false });

    onlineManager.setOnline(true);
    vi.mocked(photoMarkupApi.remove).mockResolvedValue(undefined);
    await flushOutbox();
    expect(photoMarkupApi.remove).toHaveBeenCalledWith('p1', 'ph1');
    expect(photoMarkupApi.save).not.toHaveBeenCalled();
  });

  it('a beta switched off is refused at once, not retried eight times', async () => {
    onlineManager.setOnline(false);
    await savePhotoMarkup(req(1000));
    onlineManager.setOnline(true);
    vi.mocked(photoMarkupApi.save).mockRejectedValue(new axios.AxiosError('Forbidden', 'ERR_BAD_REQUEST', undefined, undefined,
      { status: 403, data: { code: 'BETA_NOT_ENABLED' } } as never));

    await flushOutbox();
    const [op] = await listOutbox();
    expect(op.status).toBe('blocked');
    expect(op.blockReason).toBe('other');
  });
});

describe('the unsaved drawing and the kept originals', () => {
  it('a draft survives the app being closed, and goes once saved or thrown away', () => {
    writeMarkupDraft('ph1', layer(2450), true);
    expect(readMarkupDraft('ph1')).toMatchObject({ hidden: true, layer: { items: [{ mm: 2450 }] } });
    clearMarkupDraft('ph1');
    expect(readMarkupDraft('ph1')).toBeNull();
  });

  it('at most PHOTO_CACHE_MAX originals stay on the phone — the oldest go first', async () => {
    const keys = Array.from({ length: PHOTO_CACHE_MAX + 3 }, (_, i) => new Request(`https://markup.cache/p${i}`));
    const deleted: string[] = [];
    const cache = {
      keys: () => Promise.resolve(keys),
      delete: (r: Request) => { deleted.push(r.url); return Promise.resolve(true); },
    } as unknown as Cache;
    await trimCache(cache);
    expect(deleted).toEqual(['https://markup.cache/p0', 'https://markup.cache/p1', 'https://markup.cache/p2']);
  });
});
