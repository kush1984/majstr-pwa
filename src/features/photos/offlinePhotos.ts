import { useCallback, useEffect, useState } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { photosApi } from '@/api/photos.ts';
import { isNetworkError } from '@/lib/outbox/offlineMutation.ts';
import { dropPendingCreate, enqueue, listOutbox } from '@/lib/outbox/outbox.ts';
import { outboxDb } from '@/lib/outbox/db.ts';
import { fromQueuedFile, toQueuedFile, type QueuedFile } from '@/lib/outbox/queuedFile.ts';
import { useSyncStatus } from '@/lib/useOnline.ts';
import type { PhotoSource, ProjectPhotoResponse } from '@/api/types.ts';
import type { OutboxOp } from '@/lib/outbox/types.ts';

/**
 * A photo of the object taken with no signal (O6) — the basement, the new block with no mast yet: just
 * where the walls are open and the hidden works have to be photographed before they are closed.
 *
 * <p>The photo goes over the wire when it can; otherwise it waits in the outbox as a CREATE carrying
 * its bytes, under an id the PHONE chose (the server keeps it, X-Entity-Uuid). Knowing the id before the
 * server does is what lets the master draw on it at once: a markup saved for it queues behind it
 * ({@link PHOTO_MARKUP_ENTITY}'s op names the photo in `deps`) and lands after it.</p>
 *
 * <p>Like a queued act receipt, a queued photo is changed in the QUEUE: deleting it drops the op (and a
 * markup waiting on it); there is no server row to address yet.</p>
 */
export const PROJECT_PHOTO_ENTITY = 'projectPhoto';

/** What a queued photo carries — the outbox handler's contract (outbox/init.ts). */
export interface ProjectPhotoOpPayload {
  projectId: string;
  source: PhotoSource;
  /** As the upload says it: '' / null = «Інше», 'RECEIPTS' = «Чеки», else a folder name. */
  folder: string | null;
  file: QueuedFile;
  /** When it was taken — the tile's order until the server gives it its own time. */
  takenAt: string;
}

/** A photo still on the phone, with its bytes as a File the UI can show. */
export interface QueuedPhoto {
  id: string;
  payload: ProjectPhotoOpPayload;
  file: File;
  /** The server refused it (a cap, a view-only object): it will not move on its own. */
  refused: boolean;
}

/**
 * Save one photo — over the network when there is one, into the outbox when there is not. `file` is
 * already downscaled (what would be uploaded is what is kept on the phone).
 */
export async function addProjectPhoto(
  projectId: string,
  req: { id: string; file: File; source: PhotoSource; folder: string | null },
): Promise<{ row: ProjectPhotoResponse; queued: boolean }> {
  if (onlineManager.isOnline()) {
    try {
      return { row: await photosApi.upload(projectId, req.file, { source: req.source, folder: req.folder }, req.id), queued: false };
    } catch (e) {
      if (!isNetworkError(e)) throw e; // a real refusal (the cap, a bad file) must surface
    }
  }
  const payload: ProjectPhotoOpPayload = {
    projectId,
    source: req.source,
    folder: req.folder,
    file: await toQueuedFile(req.file),
    takenAt: new Date().toISOString(),
  };
  // `deps: [projectId]` — an object created offline too is sent first; otherwise it is not in the queue.
  await enqueue({ entityId: req.id, entity: PROJECT_PHOTO_ENTITY, type: 'create', payload, deps: [projectId] });
  return { row: queuedPhotoRow(req.id, payload), queued: true };
}

/** Replay of a queued photo — registered in outbox/init.ts. The op's id is the photo's. */
export async function replayProjectPhoto(id: string, p: ProjectPhotoOpPayload): Promise<void> {
  await photosApi.upload(p.projectId, fromQueuedFile(p.file), { source: p.source, folder: p.folder }, id);
}

/** The row a queued photo stands for until it lands. `fileUrl` is empty: it is on the phone, not ours. */
export function queuedPhotoRow(id: string, p: ProjectPhotoOpPayload): ProjectPhotoResponse {
  return {
    id,
    source: p.source,
    visibility: 'PRIVATE',
    folder: p.folder === '' ? null : p.folder,
    fileUrl: '',
    createdAt: p.takenAt,
  };
}

/** Is this photo still only on the phone? Then a markup for it must queue behind it, never go first. */
export async function isPhotoQueued(photoId: string): Promise<boolean> {
  const n = await outboxDb.ops
    .where('entityId')
    .equals(photoId)
    .filter((o) => o.entity === PROJECT_PHOTO_ENTITY && o.type === 'create')
    .count();
  return n > 0;
}

/** The queued photo's bytes — what the markup editor draws on while the photo is not on the server. */
export async function queuedPhotoFile(photoId: string): Promise<File | null> {
  const op = await outboxDb.ops
    .where('entityId')
    .equals(photoId)
    .filter((o) => o.entity === PROJECT_PHOTO_ENTITY && o.type === 'create')
    .first();
  return op ? fromQueuedFile((op.payload as ProjectPhotoOpPayload).file) : null;
}

/**
 * Delete a photo that has not synced yet: dropping the op IS deleting it, and a markup waiting on it
 * goes too (it would answer 404 for a photo that never reached the server).
 */
export async function dropQueuedPhoto(photoId: string): Promise<boolean> {
  const dropped = await dropPendingCreate(PROJECT_PHOTO_ENTITY, photoId);
  if (dropped) {
    await outboxDb.ops.where('entityId').equals(photoId).filter((o) => o.entity === 'photoMarkup').delete();
  }
  return dropped;
}

/**
 * One object's photos still on the phone, newest first. Re-read whenever the queue moves (an enqueue,
 * a flush, a block); a File already handed out is reused so a tile does not blink.
 */
export function useQueuedPhotos(projectId: string): { photos: QueuedPhoto[]; ready: boolean; refresh: () => void } {
  const { pending, blocked } = useSyncStatus();
  const [version, setVersion] = useState(0);
  const [photos, setPhotos] = useState<QueuedPhoto[]>([]);
  // False until the queue was read once — «not in the queue» is not known before that.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    void listOutbox().then((ops) => {
      if (!alive) return;
      const mine = ops.filter((op: OutboxOp) => op.entity === PROJECT_PHOTO_ENTITY && op.type === 'create'
        && (op.payload as ProjectPhotoOpPayload).projectId === projectId);
      setPhotos((prev) => mine
        .map((op) => {
          const payload = op.payload as ProjectPhotoOpPayload;
          const before = prev.find((q) => q.id === op.entityId);
          return {
            id: op.entityId,
            payload,
            file: before?.file ?? fromQueuedFile(payload.file),
            refused: op.status === 'blocked' && op.blockReason !== 'stuck',
          };
        })
        .sort((a, b) => b.payload.takenAt.localeCompare(a.payload.takenAt)));
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, [projectId, pending, blocked, version]);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  return { photos, ready, refresh };
}
