import { onlineManager } from '@tanstack/react-query';
import { photoMarkupApi } from '@/api/photoMarkup.ts';
import { photosApi } from '@/api/photos.ts';
import { outboxDb } from '@/lib/outbox/db.ts';
import { replaceQueued } from '@/lib/outbox/outbox.ts';
import { isNetworkError } from '@/lib/outbox/offlineMutation.ts';
import { type QueuedFile, fromQueuedFile } from '@/lib/outbox/queuedFile.ts';
import { type MarkupLayer, parseLayer } from './markupModel.ts';
import { MARKUP_PHOTO_CACHE } from '@/lib/offlinePersist.ts';
import { isPhotoQueued } from '../offlinePhotos.ts';

/**
 * «Розмітка на фото» works where the master is: on site, often with no signal.
 *
 * <p>A save goes over the wire when it can; otherwise it waits in the outbox as ONE op per photo
 * ({@link enqueueLatest}): a markup is a whole document, so three offline saves of one photo are
 * three drafts of the same thing and only the last is worth sending. The op carries the layer AND the
 * composite's bytes, because the composite is drawn on the device and the server cannot draw it.</p>
 *
 * <p>Opening the editor offline needs the photo itself. The first time a photo is opened online its
 * bytes are kept in the Cache API ({@link loadPhotoForMarkup}), so the next offline open works; a photo
 * TAKEN offline is drawn on from its bytes in the queue (offlinePhotos.ts). Only a photo that is in
 * neither — taken on another device, never opened here online — cannot be drawn on offline.</p>
 */
export const PHOTO_MARKUP_ENTITY = 'photoMarkup';

/** What a queued markup carries — the outbox handler's contract (outbox/init.ts). */
export interface PhotoMarkupOpPayload {
  projectId: string;
  photoId: string;
  layer: string;
  hiddenWorks: boolean;
  composite: QueuedFile;
}

export async function savePhotoMarkup(req: {
  projectId: string;
  photoId: string;
  layer: MarkupLayer;
  hiddenWorks: boolean;
  composite: Blob;
}): Promise<{ queued: boolean }> {
  const layer = JSON.stringify(req.layer);
  // A photo taken offline is not on the server yet: its markup waits in the queue behind it (the
  // outbox replays one entity's ops in order, and the photo's op carries the same id).
  if (onlineManager.isOnline() && !(await isPhotoQueued(req.photoId))) {
    try {
      await photoMarkupApi.save(req.projectId, req.photoId, { layer, hiddenWorks: req.hiddenWorks, composite: req.composite });
      // A save still queued from offline is OLDER than this one: left there, it would replay over it.
      await replaceQueued(PHOTO_MARKUP_ENTITY, req.photoId, null);
      return { queued: false };
    } catch (e) {
      if (!isNetworkError(e)) throw e; // a refusal (beta off, read-only object) must surface
    }
  }
  const payload: PhotoMarkupOpPayload = {
    projectId: req.projectId,
    photoId: req.photoId,
    layer,
    hiddenWorks: req.hiddenWorks,
    composite: { bytes: await req.composite.arrayBuffer(), fileName: 'markup.jpg', mimeType: 'image/jpeg' },
  };
  await replaceQueued(PHOTO_MARKUP_ENTITY, req.photoId,
    { entityId: req.photoId, entity: PHOTO_MARKUP_ENTITY, type: 'update', payload, deps: [] });
  return { queued: true };
}

/** What a queued removal carries. */
export interface PhotoMarkupRemoveOpPayload {
  projectId: string;
  photoId: string;
}

/**
 * Take the markup off — online, or queued as a removal that replaces any save still waiting (a queued
 * save replayed after an online removal used to bring the drawing back). A photo still on the phone
 * has no markup on the server: dropping what is queued for it is the whole removal.
 */
export async function removePhotoMarkup(projectId: string, photoId: string): Promise<{ queued: boolean }> {
  if (await isPhotoQueued(photoId)) {
    await replaceQueued(PHOTO_MARKUP_ENTITY, photoId, null);
    return { queued: false };
  }
  if (onlineManager.isOnline()) {
    try {
      await photoMarkupApi.remove(projectId, photoId);
      await replaceQueued(PHOTO_MARKUP_ENTITY, photoId, null);
      return { queued: false };
    } catch (e) {
      if (!isNetworkError(e)) throw e;
    }
  }
  const payload: PhotoMarkupRemoveOpPayload = { projectId, photoId };
  await replaceQueued(PHOTO_MARKUP_ENTITY, photoId,
    { entityId: photoId, entity: PHOTO_MARKUP_ENTITY, type: 'delete', payload, deps: [] });
  return { queued: true };
}

/** Replay of a queued save — registered in outbox/init.ts. */
export async function replayPhotoMarkup(payload: PhotoMarkupOpPayload): Promise<void> {
  await photoMarkupApi.save(payload.projectId, payload.photoId, {
    layer: payload.layer,
    hiddenWorks: payload.hiddenWorks,
    composite: fromQueuedFile(payload.composite),
  });
}

/**
 * What is still waiting in the queue — newer than anything the server has, so the editor opens it. A
 * queued REMOVAL reads as `layer: null`: the editor opens clean, not on the server's old drawing.
 */
export async function queuedMarkup(photoId: string): Promise<{ layer: MarkupLayer | null; hiddenWorks: boolean } | null> {
  try {
    const ops = await outboxDb.ops
      .where('entityId')
      .equals(photoId)
      .filter((o) => o.entity === PHOTO_MARKUP_ENTITY)
      .toArray();
    const last = ops.at(-1);
    if (!last) return null;
    if (last.type === 'delete') return { layer: null, hiddenWorks: false };
    const p = last.payload as PhotoMarkupOpPayload;
    const layer = parseLayer(JSON.parse(p.layer));
    return layer ? { layer, hiddenWorks: p.hiddenWorks } : null;
  } catch {
    return null;
  }
}

const PHOTO_CACHE = MARKUP_PHOTO_CACHE;
/** At most this many originals stay on the phone; the oldest go first. A cache with no bound grows
 *  with every photo ever opened in the editor. */
export const PHOTO_CACHE_MAX = 50;
const cacheKey = (fileUrl: string) => `https://markup.cache${fileUrl.split('?')[0]}`;

/**
 * The ORIGINAL photo for the editor — never the composite, so a second markup is drawn on the clean
 * picture. Network first (the freshest copy), the Cache API when there is no network.
 */
export async function loadPhotoForMarkup(fileUrl: string): Promise<Blob | null> {
  const cache = await openCache();
  try {
    const blob = await photosApi.fetchBlob(fileUrl);
    try {
      await cache?.put(cacheKey(fileUrl), new Response(blob));
      if (cache) await trimCache(cache);
    } catch {
      /* quota or a private window: the editor still works, just not offline next time */
    }
    return blob;
  } catch (e) {
    const hit = await cache?.match(cacheKey(fileUrl));
    if (hit) return hit.blob();
    if (isNetworkError(e)) return null;
    throw e;
  }
}

/** Drop the oldest originals past {@link PHOTO_CACHE_MAX} — `keys()` lists them in the order they were put. */
export async function trimCache(cache: Cache): Promise<void> {
  const keys = await cache.keys();
  for (const old of keys.slice(0, Math.max(0, keys.length - PHOTO_CACHE_MAX))) {
    await cache.delete(old);
  }
}

// ---- the unsaved drawing, kept on the phone ---------------------------------------------------

const DRAFT_PREFIX = 'majstr.markupDraft.';

/**
 * The drawing the master has not saved yet. A phone call can make Android close the app in the
 * middle of a markup; the work is then waiting here when the editor opens again. The master's own
 * work, like a queued op — kept across a logout, read only for a photo his account can open.
 */
export function writeMarkupDraft(photoId: string, layer: MarkupLayer, hiddenWorks: boolean): void {
  try {
    localStorage.setItem(DRAFT_PREFIX + photoId, JSON.stringify({ layer, hiddenWorks }));
  } catch {
    /* quota or a private window: the leave guard still asks before anything is lost */
  }
}

export function readMarkupDraft(photoId: string): { layer: MarkupLayer; hidden: boolean } | null {
  try {
    const raw = localStorage.getItem(DRAFT_PREFIX + photoId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { layer?: unknown; hiddenWorks?: unknown };
    const layer = parseLayer(parsed.layer);
    return layer ? { layer, hidden: parsed.hiddenWorks === true } : null;
  } catch {
    return null;
  }
}

export function clearMarkupDraft(photoId: string): void {
  try {
    localStorage.removeItem(DRAFT_PREFIX + photoId);
  } catch {
    /* nothing to clear */
  }
}

async function openCache(): Promise<Cache | null> {
  try {
    return typeof caches === 'undefined' ? null : await caches.open(PHOTO_CACHE);
  } catch {
    return null;
  }
}
