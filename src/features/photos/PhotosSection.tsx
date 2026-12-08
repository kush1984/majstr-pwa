import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Spinner } from '@/components/Spinner.tsx';
import { Fab } from '@/components/Fab.tsx';
import { EmptyState } from '@/components/EmptyState.tsx';
import { ConfirmDialog } from '@/components/ConfirmDialog.tsx';
import { Modal } from '@/components/Modal.tsx';
import { Input } from '@/components/Input.tsx';
import { Button } from '@/components/Button.tsx';
import { UpgradeBanner } from '@/components/UpgradeBanner.tsx';
import { usePlanLimits, isAtLimit, objectCaps } from '@/features/plan/usePlanLimits.ts';
import { toast } from '@/hooks/useToast.ts';
import { toAppError } from '@/api/errors.ts';
import { downscaleImage } from '@/lib/image.ts';
import { cn } from '@/lib/cn.ts';
import {
  usePhotos, useUploadPhoto, useSetPhotoVisibility, useDeletePhoto,
  usePhotoFolders, useCreatePhotoFolder, useDeletePhotoFolder, useSetPhotoFolder,
} from './usePhotos.ts';
import { AuthPhoto, PhotoLightbox } from './PhotoView.tsx';
import { PhotosLinkSheet } from './PhotosLinkSheet.tsx';
import { useMe } from '@/features/auth/useMe.ts';
import { dropQueuedPhoto, type QueuedPhoto, useQueuedPhotos } from './offlinePhotos.ts';
import { takenSteps } from './markup/markupTaken.ts';
import type { ProjectPhotoResponse } from '@/api/types.ts';

const MAX_BYTES = 10 * 1024 * 1024; // pre-check on the original; downscale shrinks it further

/** Touch = a device that plausibly has a camera; a desktop file dialog ignores `capture` anyway. */
const canCapture = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;

/** The reserved «Чеки» value; `null` is «Інше». Anything else is a master-invented folder name. */
const RECEIPTS = 'RECEIPTS';

/** A folder key as the API spells it: `null` = «Інше», 'RECEIPTS' = «Чеки», else a custom name. */
type FolderKey = string | null;

/**
 * «Фото» tab — a real folder tree, not one long scroll (master feedback: «папочки такі як у
 * віндовз, щоб файл, який туди перемістили, більше не було видно»). The tab shows EITHER the list
 * of folders OR the inside of one; a photo lives in exactly one folder and is never also loose at
 * some root, because there is no root to be loose in.
 *
 * Two folders always exist and are virtual (never rows in `project_photo_folder`): «Чеки»
 * (`folder = 'RECEIPTS'`) and «Інше» (`folder = null`, where a progress photo lands). Custom
 * folders are persisted, so an empty one the master created ahead of its photos survives a reload.
 *
 * Uploading happens INSIDE a folder and lands there (the `folder` upload param) — a photo added in
 * «Чеки» is a RECEIPT, anywhere else a MANUAL progress photo, so the two per-object budgets keep
 * their meaning. Every receipt of the object shows up in «Чеки», estimate-linked ones included:
 * a folder that quietly hides part of its contents is exactly what the master was complaining
 * about. Either source can be shown to the client (SHARED → appears on the portal). Files come
 * from an authenticated stream, so each tile fetches its blob with the bearer token (`AuthPhoto`).
 */
/** `readOnly`: a view-only object (iteration-read-only-objects) — its photos are shown, none added. */
export function PhotosSection({ projectId, paid, readOnly = false }: { projectId: string; paid?: boolean; readOnly?: boolean }) {
  const { t } = useTranslation();
  const [linkOpen, setLinkOpen] = useState(false);
  const photos = usePhotos(projectId);
  const upload = useUploadPhoto(projectId);
  // Photos taken with no signal (O6): on the phone, shown in their folder until they land.
  const queued = useQueuedPhotos(projectId);
  const limits = usePlanLimits();
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  // The «＋» on the folder list: there is no folder to stand in, so the photo goes to «Інше».
  const otherRef = useRef<HTMLInputElement>(null);
  const [deleting, setDeleting] = useState<ProjectPhotoResponse | null>(null);
  const [viewIndex, setViewIndex] = useState<number | null>(null);
  const [moving, setMoving] = useState<ProjectPhotoResponse | null>(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  // `null` = the folder list; an object = standing inside that folder.
  const [open, setOpen] = useState<{ key: FolderKey } | null>(null);
  const del = useDeletePhoto(projectId);
  const folders = usePhotoFolders(projectId);
  const createFolder = useCreatePhotoFolder(projectId);
  const deleteFolder = useDeletePhotoFolder(projectId);
  const setFolder = useSetPhotoFolder(projectId);
  // «Розмітка на фото» (V233): PRO/TEAM or the admin's beta flag (`/me`); for everyone else this tab
  // is exactly what it was. Not on a view-only object: drawing is a content write. Not on a receipt
  // either — a till slip has nothing to measure (owner, 2026-12-07).
  const me = useMe();
  const markup = Boolean(me.data?.betaPhotoMarkup) && !readOnly;
  const navigate = useNavigate();
  const openMarkup = (photoId: string) => { void navigate(`/projects/${projectId}/photos/${photoId}/markup`); };

  const all = photos.data ?? [];
  const waiting = queued.photos.filter((q) => !all.some((p) => p.id === q.id));
  // Which folder a photo sits in decides nothing about the CAP: that stays per source across the
  // whole object, because that is what the server counts — the queued ones included, which it will.
  const manualCount = all.filter((p) => p.source === 'MANUAL').length
    + waiting.filter((q) => q.payload.source === 'MANUAL').length;
  const receiptCount = all.filter((p) => p.source === 'RECEIPT').length
    + waiting.filter((q) => q.payload.source === 'RECEIPT').length;
  // A one-off paid object (V214) takes PRO's caps.
  const caps = objectCaps(limits.data, paid);
  const atPhotoLimit = isAtLimit(manualCount, caps.maxPhotosPerObject);
  const atReceiptLimit = isAtLimit(receiptCount, caps.maxReceiptPhotosPerObject);

  const inFolder = (key: FolderKey) => all.filter((p) => (p.folder ?? null) === key);
  const queuedIn = (key: FolderKey) => waiting.filter((q) => (q.payload.folder || null) === key);
  // Every folder wears the same plain folder icon — «Чеки» is a folder, not a special widget.
  const folderList: { key: FolderKey; label: string; folderId?: string }[] = [
    { key: RECEIPTS, label: t('photos.receiptsFolderTitle') },
    { key: null, label: t('photos.folderOther') },
    ...(folders.data ?? []).map((f) => ({ key: f.name, label: f.name, folderId: f.id })),
  ];

  const current = open ? folderList.find((f) => f.key === open.key) ?? null : null;
  const currentPhotos = open ? inFolder(open.key) : [];
  const currentQueued = open ? queuedIn(open.key) : [];
  const uploadsAreReceipts = open?.key === RECEIPTS;
  const atLimit = uploadsAreReceipts ? atReceiptLimit : atPhotoLimit;

  // A gallery pick is SEVERAL photos at once (masters: ten one-by-one trips to the gallery «це
  // капець як не зручно»). They go up one after another — one request in flight, so a phone on
  // site does not push ten full images through a weak link in parallel — and the batch ends in ONE
  // toast, not ten.
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const busy = progress !== null || upload.isPending;

  /** A reason the photo was refused, or the downscaled file to send. */
  const prepare = async (file: File): Promise<File | string> => {
    if (!/^image\/(png|jpeg|jpg|webp)$/.test(file.type)) return t('photos.badType');
    // Size-check AFTER downscaling — a raw camera shot can exceed 10 MB and still
    // compress to a few hundred KB; rejecting it up front would break the
    // take-a-photo-on-site flow on modern phones.
    const compact = await downscaleImage(file);
    return compact.size > MAX_BYTES ? t('photos.tooLarge') : compact;
  };

  /**
   * Upload the picked files into `folder`. Only as many as the plan's cap still allows are sent —
   * the server would refuse the rest one by one anyway — and the master is told the remainder was
   * left out rather than finding fewer photos than he picked.
   */
  const uploadAll = async (
    list: FileList | null,
    target: { source: 'MANUAL' | 'RECEIPT'; folder: FolderKey },
    onDone: (added: ProjectPhotoResponse[]) => void,
  ) => {
    const picked = Array.from(list ?? []);
    if (picked.length === 0) return;
    const used = target.source === 'RECEIPT' ? receiptCount : manualCount;
    const cap = target.source === 'RECEIPT' ? caps.maxReceiptPhotosPerObject : caps.maxPhotosPerObject;
    const room = cap == null ? picked.length : Math.max(0, cap - used);
    if (room === 0) {
      toast.error(t('photos.limitReached'));
      return;
    }
    const files = picked.slice(0, room);
    const added: ProjectPhotoResponse[] = [];
    let kept = 0; // on the phone, waiting for a signal
    let failed = 0;
    let lastError = '';
    setProgress({ done: 0, total: files.length });
    try {
      for (const [i, file] of files.entries()) {
        const ready = await prepare(file);
        if (typeof ready === 'string') {
          failed++;
          lastError = ready;
        } else {
          try {
            const saved = await upload.mutateAsync({ file: ready, ...target });
            added.push(saved.row);
            if (saved.queued) kept++;
          } catch (err) {
            failed++;
            lastError = toAppError(err).message;
          }
        }
        setProgress({ done: i + 1, total: files.length });
      }
    } finally {
      setProgress(null);
    }
    if (kept > 0) {
      queued.refresh();
      // Said once, plainly: the photo is safe, and it goes by itself.
      if (added.length === 1 && markup && target.source === 'MANUAL') {
        toast.success(t('photos.keptOnPhone', { count: kept }), {
          action: { label: t('markup.addAction'), onClick: () => openMarkup(added[0].id) },
        });
      } else {
        toast.success(t('photos.keptOnPhone', { count: kept }));
      }
    } else if (added.length > 0) {
      onDone(added);
    }
    if (failed > 0) {
      toast.error(files.length === 1 ? lastError : t('photos.someFailed', { count: failed, reason: lastError }));
    }
    if (picked.length > files.length) {
      toast.info(t('photos.limitPartial', { count: files.length, max: cap }));
    }
  };

  /** Upload into the folder the master is standing in — there is no root to fall back to. */
  const onPick = (list: FileList | null) => {
    if (!open) return;
    void uploadAll(list, { source: uploadsAreReceipts ? 'RECEIPT' : 'MANUAL', folder: open.key }, (added) => {
      // Straight after the photo: «Додати розміри?» — one button in the toast, gone if ignored.
      if (markup && added.length === 1 && !uploadsAreReceipts) {
        toast.success(t('markup.addPrompt'), { action: { label: t('markup.addAction'), onClick: () => openMarkup(added[0].id) } });
        return;
      }
      toast.success(added.length === 1 ? t('photos.uploaded') : t('photos.uploadedMany', { count: added.length }));
    });
  };

  /** From the folder list (object-first «＋»): into «Інше», said so, with a way to re-file it. */
  const onPickToOther = (list: FileList | null) => {
    void uploadAll(list, { source: 'MANUAL', folder: null }, (added) => {
      // «Перемістити» re-files ONE photo; for a batch the way on is the folder itself.
      if (added.length === 1 && markup) {
        toast.success(t('markup.addPrompt'), { action: { label: t('markup.addAction'), onClick: () => openMarkup(added[0].id) } });
      } else if (added.length === 1) {
        toast.success(t('photos.addedToOther'), {
          action: { label: t('photos.moveToFolder'), onClick: () => setMoving(added[0]) },
        });
      } else {
        toast.success(t('photos.addedToOtherMany', { count: added.length }));
      }
    });
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await del.mutateAsync(deleting.id);
      setDeleting(null);
      toast.success(t('photos.deleted'));
    } catch (err) {
      toast.error(toAppError(err).message);
    }
  };

  if (photos.isPending) {
    return (
      <section className="py-8 text-center">
        <Spinner />
      </section>
    );
  }

  return (
    <section>
      {/* «＋» (object-first): inside a folder it is exactly that folder's own «add» button — the
          same input, the same source (a «Чеки» upload stays a receipt); on the list, into «Інше». */}
      {!readOnly && (
        <Fab
          ariaLabel={t('photos.addPhotoFab')}
          onClick={() => {
            if (busy) return; // one batch at a time — the bar under the folder says how far it is
            (open === null ? otherRef : galleryRef).current?.click();
          }}
        />
      )}
      {open === null ? (
        <>
          <ul className="space-y-2">
            {folderList.map((f) => (
              <li key={f.key ?? '·'}>
                <button
                  type="button"
                  onClick={() => setOpen({ key: f.key })}
                  className="flex min-h-[56px] w-full items-center gap-3 rounded-card border border-border bg-surface px-3 py-2.5 text-left"
                >
                  <span className="text-xl leading-none">📁</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-primary">{f.label}</span>
                    <span className="block text-[12px] text-muted">
                      {t('photos.folderCount', { n: inFolder(f.key).length + queuedIn(f.key).length })}
                    </span>
                  </span>
                  <span className="text-faint" aria-hidden="true">›</span>
                </button>
              </li>
            ))}
          </ul>

          <button
            type="button"
            onClick={() => setNewFolderOpen(true)}
            className="mt-4 text-[13px] font-semibold text-brand"
          >
            + {t('photos.newFolder')}
          </button>
        </>
      ) : (
        <>
          <div className="mb-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOpen(null)}
              aria-label={t('common.back')}
              className="-ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-lg text-muted"
            >
              ‹
            </button>
            <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-primary">
              📁 {current?.label}
            </h3>
            {/* Deletable only while empty — the server enforces the same, because photos
                reference folders by NAME and a delete must never silently re-file them. */}
            {current?.folderId && currentPhotos.length === 0 && (
              <button
                type="button"
                className="text-[13px] font-semibold text-danger"
                onClick={() => deleteFolder.mutate(current.folderId as string, {
                  onSuccess: () => setOpen(null),
                  onError: (err) => toast.error(toAppError(err).message),
                })}
              >
                {t('common.delete')}
              </button>
            )}
          </div>

          {/* Two explicit paths: `capture` guarantees the camera opens on the object; a plain
              picker with a concrete MIME list often shows no camera option on Android. On a
              desktop (no touch) the camera button is meaningless — gallery goes full-width. */}
          <div className={cn('mb-3 grid gap-2', canCapture ? 'grid-cols-2' : 'grid-cols-1')}>
            {canCapture && (
              <button
                type="button"
                onClick={() => cameraRef.current?.click()}
                disabled={busy || atLimit}
                title={atLimit ? t('photos.limitReached') : undefined}
                className="min-h-[44px] rounded-xl border border-border bg-surface px-3 text-[13px] font-semibold text-brand disabled:opacity-60"
              >
                📷 {t('photos.takePhoto')}
              </button>
            )}
            <button
              type="button"
              onClick={() => galleryRef.current?.click()}
              disabled={busy || atLimit}
              title={atLimit ? t('photos.limitReached') : undefined}
              className="min-h-[44px] rounded-xl border border-border bg-surface px-3 text-[13px] font-semibold text-brand disabled:opacity-60"
            >
              {progress && progress.total > 1
                ? t('photos.uploadingProgress', progress)
                : busy
                ? t('photos.uploading')
                : <>🖼 {canCapture ? t('photos.fromGallery') : t('photos.addFile')}</>}
            </button>
            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                onPick(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={galleryRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              className="hidden"
              onChange={(e) => {
                onPick(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {atLimit && (
            <div className="mb-3">
              <UpgradeBanner
                text={t('photos.limitHint', {
                  max: uploadsAreReceipts
                    ? caps.maxReceiptPhotosPerObject
                    : caps.maxPhotosPerObject,
                })}
                trigger="PHOTO_LIMIT"
              />
            </div>
          )}

          {currentPhotos.length === 0 && currentQueued.length === 0 ? (
            <EmptyState icon="📷" title={t('photos.emptyTitle')} text={t('photos.folderEmpty')} />
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {currentQueued.map((q) => (
                <QueuedPhotoTile
                  key={q.id}
                  photo={q}
                  onMarkup={markup && !uploadsAreReceipts ? () => openMarkup(q.id) : undefined}
                  onDelete={() => { void dropQueuedPhoto(q.id).then(() => queued.refresh()); }}
                />
              ))}
              {currentPhotos.map((photo, i) => (
                <PhotoTile
                  key={photo.id}
                  projectId={projectId}
                  photo={photo}
                  onView={() => setViewIndex(i)}
                  onDelete={() => setDeleting(photo)}
                  onMove={() => setMoving(photo)}
                  onMarkup={markup && !uploadsAreReceipts && photo.source !== 'RECEIPT' ? () => openMarkup(photo.id) : undefined}
                />
              ))}
            </div>
          )}
        </>
      )}

      {/* The photos link (V231): photos and receipts marked «Показати клієнту», without the quote.
          Under the folders, and under the photos inside a folder — a photo is marked inside its folder,
          and that is where the master then looks for «send» (owner: an ordinary button, not a
          full-width one, centred like «Створити кошторис»). Open on a view-only object too: sharing is
          never a content write. */}
      <div className="mt-4 flex justify-center">
        <Button onClick={() => setLinkOpen(true)}>
          {t('photosLink.open')}
        </Button>
      </div>

      <NewFolderModal
        open={newFolderOpen}
        busy={createFolder.isPending}
        onCreate={(name) => createFolder.mutate(name, {
          onSuccess: () => setNewFolderOpen(false),
          onError: (err) => toast.error(toAppError(err).message),
        })}
        onClose={() => setNewFolderOpen(false)}
      />

      <MovePhotoSheet
        photo={moving}
        folders={(folders.data ?? []).map((f) => f.name)}
        busy={setFolder.isPending}
        onMove={(folder) => {
          if (!moving) return;
          setFolder.mutate({ photoId: moving.id, folder }, {
            onSuccess: () => setMoving(null),
            onError: (err) => toast.error(toAppError(err).message),
          });
        }}
        onClose={() => setMoving(null)}
      />

      {viewIndex !== null && currentPhotos[viewIndex] && (
        <PhotoLightbox
          // A drawn-on photo is looked at as drawn — the same picture the client gets.
          list={currentPhotos.map((p) => (p.markupUrl ? { ...p, fileUrl: p.markupUrl } : p))}
          index={viewIndex}
          onIndex={setViewIndex}
          onClose={() => setViewIndex(null)}
        />
      )}

      {/* Mounted only while open: it reads the link and the receipts, which the tab itself never needs. */}
      {linkOpen && <PhotosLinkSheet open onClose={() => setLinkOpen(false)} projectId={projectId} />}

      <ConfirmDialog
        open={deleting !== null}
        title={t('photos.deleteTitle')}
        message={t('photos.deleteMessage')}
        confirmLabel={t('common.delete')}
        loading={del.isPending}
        onConfirm={confirmDelete}
        onClose={() => setDeleting(null)}
      />
      {open === null && (
        <input
          ref={otherRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          className="hidden"
          data-testid="photo-fab-input"
          onChange={(e) => {
            onPickToOther(e.target.files);
            e.target.value = '';
          }}
        />
      )}
    </section>
  );
}

function PhotoTile({
  projectId,
  photo,
  onView,
  onDelete,
  onMove,
  onMarkup,
}: {
  projectId: string;
  photo: ProjectPhotoResponse;
  onView: () => void;
  onDelete: () => void;
  onMove: () => void;
  /** The beta's door; absent = no markup for this master. */
  onMarkup?: () => void;
}) {
  const { t } = useTranslation();
  const setVisibility = useSetPhotoVisibility(projectId);
  const shared = photo.visibility === 'SHARED';
  const isReceipt = photo.source === 'RECEIPT';

  const toggleShare = () => {
    setVisibility.mutate(
      { photoId: photo.id, visibility: shared ? 'PRIVATE' : 'SHARED' },
      { onError: (err) => toast.error(toAppError(err).message) },
    );
  };

  return (
    <div className="overflow-hidden rounded-card border border-border bg-surface">
      <div className="relative">
        <AuthPhoto fileUrl={photo.markupUrl ?? photo.fileUrl} alt={photo.caption ?? t('photos.title')} onView={onView} />
        {photo.markupUrl && (
          <span className="pointer-events-none absolute left-1.5 top-1.5 rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-semibold text-white">
            {photo.hiddenWorks ? `🔒 ${t('markup.hiddenBadge')}` : `📐 ${t('markup.hasMarkup')}`}
          </span>
        )}
        {photo.markupUrl && <TakenBadge photoId={photo.id} />}
      </div>
      <div className="p-2">
        {isReceipt && (
          <p className="truncate text-[11px] text-muted">
            🧾 {photo.estimateName ? t('photos.receiptOf', { name: photo.estimateName }) : t('photos.receipt')}
          </p>
        )}
        {!isReceipt && photo.caption && <p className="truncate text-[11px] text-primary">{photo.caption}</p>}
        <button
          type="button"
          onClick={toggleShare}
          disabled={setVisibility.isPending}
          className={cn(
            'mt-1 w-full rounded-lg px-2 py-1 text-[11px] font-semibold disabled:opacity-60',
            shared ? 'bg-brand-soft text-brand' : 'bg-surface-sunken text-muted',
          )}
        >
          {shared ? t('photos.shownToClient') : t('photos.showToClient')}
        </button>
        {onMarkup && (
          <button
            type="button"
            onClick={onMarkup}
            className="mt-1 w-full rounded-lg bg-surface-sunken px-2 py-1.5 text-[12px] font-semibold text-primary"
          >
            📐 {t('markup.open')}
          </button>
        )}
        <button
          type="button"
          onClick={onMove}
          className="mt-1 w-full text-[11px] text-faint hover:text-brand"
        >
          📁 {t('photos.moveToFolder')}
        </button>
        <button
          type="button"
          onClick={onDelete}
          aria-label={t('common.delete')}
          className="mt-1 w-full text-[11px] text-faint hover:text-danger"
        >
          🗑 {t('common.delete')}
        </button>
      </div>
    </div>
  );
}

/**
 * A photo still on the phone (O6). Its own picture from the queue, a plain «waiting» badge, and only
 * what works before it lands: drawing on it, and deleting it (which drops it from the queue).
 */
function QueuedPhotoTile({ photo, onMarkup, onDelete }: {
  photo: QueuedPhoto;
  onMarkup?: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const u = URL.createObjectURL(photo.file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [photo.file]);
  return (
    <div className="overflow-hidden rounded-card border border-border bg-surface">
      <div className="relative">
        {url
          ? <img src={url} alt={t('photos.title')} className="aspect-square w-full object-cover" />
          : <div className="aspect-square bg-surface-sunken" />}
        <span className={cn('pointer-events-none absolute left-1.5 top-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold text-white',
          photo.refused ? 'bg-danger' : 'bg-black/65')}>
          {photo.refused ? `⚠️ ${t('photos.queuedRefused')}` : `⏳ ${t('photos.queuedBadge')}`}
        </span>
      </div>
      <div className="p-2">
        {onMarkup && (
          <button
            type="button"
            onClick={onMarkup}
            className="mt-1 w-full rounded-lg bg-surface-sunken px-2 py-1.5 text-[12px] font-semibold text-primary"
          >
            📐 {t('markup.open')}
          </button>
        )}
        <button
          type="button"
          onClick={onDelete}
          aria-label={t('common.delete')}
          className="mt-1 w-full text-[11px] text-faint hover:text-danger"
        >
          🗑 {t('common.delete')}
        </button>
      </div>
    </div>
  );
}

/** Create an EMPTY folder ahead of its photos (master decision). */
function NewFolderModal({ open, busy, onCreate, onClose }: {
  open: boolean;
  busy: boolean;
  onCreate: (name: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setName('');
  }
  return (
    <Modal open={open} onClose={onClose} title={t('photos.newFolder')}>
      <div className="space-y-3">
        <Input value={name} placeholder={t('photos.folderNameHint')}
          onChange={(e) => setName(e.target.value)} />
        <Button fullWidth loading={busy} disabled={name.trim() === ''}
          onClick={() => onCreate(name.trim())}>
          {t('photos.createFolder')}
        </Button>
      </div>
    </Modal>
  );
}

/** Move one photo: the two virtual defaults, every custom folder, and a new name in one sheet —
 *  moving into a new name creates the folder (the server persists it). */
function MovePhotoSheet({ photo, folders, busy, onMove, onClose }: {
  photo: ProjectPhotoResponse | null;
  folders: string[];
  busy: boolean;
  onMove: (folder: string | null) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [newName, setNewName] = useState('');
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if ((photo?.id ?? null) !== openedFor) {
    setOpenedFor(photo?.id ?? null);
    setNewName('');
  }
  const current = photo?.folder ?? null;
  const options: { value: string | null; label: string }[] = [
    { value: null, label: t('photos.folderOther') },
    { value: RECEIPTS, label: t('photos.receiptsFolderTitle') },
    ...folders.map((f): { value: string | null; label: string } => ({ value: f, label: f })),
  ];
  return (
    <Modal open={photo !== null} onClose={onClose} title={t('photos.moveToFolder')}>
      <div className="space-y-2">
        {options.map((o) => (
          <button key={o.value ?? '·'} type="button" disabled={busy || o.value === current}
            onClick={() => onMove(o.value)}
            className="block w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-left text-sm font-medium text-primary disabled:opacity-50">
            {o.label}{o.value === current ? ` · ${t('photos.currentFolder')}` : ''}
          </button>
        ))}
        <div className="flex gap-2 pt-1">
          <Input value={newName} placeholder={t('photos.folderNameHint')}
            onChange={(e) => setNewName(e.target.value)} />
          <Button variant="secondary" disabled={busy || newName.trim() === ''}
            onClick={() => onMove(newName.trim())}>
            {t('photos.moveToNew')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** What this photo already gave on this phone — «✅ У кошторисі» / «✅ В обмірах» (markupTaken). */
function TakenBadge({ photoId }: { photoId: string }) {
  const { t } = useTranslation();
  const steps = takenSteps(photoId);
  if (!steps.length) return null;
  return (
    <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-full bg-success px-2 py-0.5 text-[11px] font-semibold text-white">
      ✅ {steps.length === 2 ? t('markup.takenBoth') : t(`markup.taken.${steps[0]}`)}
    </span>
  );
}
