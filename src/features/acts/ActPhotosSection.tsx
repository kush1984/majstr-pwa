import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Section } from '@/components/Section.tsx';
import { Modal } from '@/components/Modal.tsx';
import { Button } from '@/components/Button.tsx';
import { Spinner } from '@/components/Spinner.tsx';
import { toast } from '@/hooks/useToast.ts';
import { useOnlineGuard } from '@/hooks/useOnlineGuard.ts';
import { toAppError } from '@/api/errors.ts';
import { actsApi } from '@/api/acts.ts';
import { cn } from '@/lib/cn.ts';
import { usePhotos } from '@/features/photos/usePhotos.ts';
import { actKey } from './useActs.ts';
import { usePhotoBlobUrl } from '@/features/photos/PhotoView.tsx';
import type { ProjectPhotoResponse, WorkActPhotoResponse } from '@/api/types.ts';

export const actPhotosKey = (actId: string) => ['act-photos', actId] as const;

/**
 * The picker's order: «Приховані роботи» first — they are why a photo goes with an act — then newest.
 * Receipts are not offered: they have their own block («Чеки та рахунки»).
 */
export function pickable(photos: ProjectPhotoResponse[]): ProjectPhotoResponse[] {
  return photos
    .filter((p) => p.folder !== 'RECEIPTS')
    .map((p, i) => ({ p, i }))
    .sort((a, b) => Number(Boolean(b.p.hiddenWorks)) - Number(Boolean(a.p.hiddenWorks)) || a.i - b.i)
    .map(({ p }) => p);
}

/**
 * The list to save: what was already on the act keeps its place, a newly ticked photo goes after it
 * in the picker's order, and an unticked one leaves.
 */
export function nextOrder(current: string[], ticked: Set<string>, pickerOrder: string[]): string[] {
  const kept = current.filter((id) => ticked.has(id));
  const added = pickerOrder.filter((id) => ticked.has(id) && !current.includes(id));
  return [...kept, ...added];
}

/**
 * «Фото до акта» (V234): object photos the master puts with the act — above all the «Приховані роботи»
 * ones, so the client accepts the work together with what was closed in the wall. They show on the
 * act's page and in its PDF; the signature keeps its own copy. Choosing needs the network.
 */
export function ActPhotosSection({ actId, projectId, locked, offer }: {
  actId: string;
  projectId: string;
  /** Signed, or the object is view-only: the photos show, nothing changes them. */
  locked: boolean;
  /** Offer the block on an act that has no photos yet (the beta's door). */
  offer: boolean;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { guard } = useOnlineGuard();
  const [picking, setPicking] = useState(false);
  const list = useQuery({ queryKey: actPhotosKey(actId), queryFn: () => actsApi.photos(actId) });
  const photos = list.data ?? [];

  const save = useMutation({
    mutationFn: (ids: string[]) => actsApi.setPhotos(actId, ids),
    onSuccess: (data) => {
      qc.setQueryData(actPhotosKey(actId), data);
      // The act's version moved: its own query must not hold a stale one for the next save.
      void qc.invalidateQueries({ queryKey: actKey(actId) });
      setPicking(false);
    },
    onError: (e) => toast.error(toAppError(e).message),
  });

  if (photos.length === 0 && (!offer || locked)) return null;

  return (
    <Section title={t('acts.photosTitle')} info={t('acts.photosInfo')}>
      {list.isLoading ? (
        <div className="flex justify-center py-3"><Spinner size="sm" /></div>
      ) : photos.length === 0 ? (
        <p className="text-sm text-muted">{t('acts.photosEmpty')}</p>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {photos.map((p) => <ActPhotoTile key={p.photoId} photo={p} />)}
        </div>
      )}
      {!locked && (
        <Button variant="secondary" fullWidth className="mt-3 min-h-12"
          onClick={guard(() => setPicking(true))}>
          {photos.length === 0 ? t('acts.photosAdd') : t('acts.photosChange')}
        </Button>
      )}
      {picking && (
        <PhotoPicker projectId={projectId} current={photos.map((p) => p.photoId)}
          busy={save.isPending}
          onClose={() => setPicking(false)}
          onSave={guard((ids: string[]) => { save.mutate(ids); })} />
      )}
    </Section>
  );
}

function ActPhotoTile({ photo }: { photo: WorkActPhotoResponse }) {
  const { t } = useTranslation();
  const { url, failed } = usePhotoBlobUrl(photo.fileUrl);
  return (
    <figure className="m-0 overflow-hidden rounded-lg border border-border">
      {url ? (
        <img src={url} alt={photo.caption ?? t('acts.photosTitle')} className="aspect-square w-full object-cover" />
      ) : (
        <div className="flex aspect-square items-center justify-center bg-surface-sunken text-faint">
          {failed ? '⚠️' : <Spinner size="sm" />}
        </div>
      )}
      {(photo.hiddenWorks || photo.caption) && (
        <figcaption className="truncate px-1.5 py-1 text-[11px] text-secondary">
          {photo.hiddenWorks ? `🔒 ${t('acts.photosHidden')}` : photo.caption}
        </figcaption>
      )}
    </figure>
  );
}

function PhotoPicker({ projectId, current, busy, onClose, onSave }: {
  projectId: string;
  current: string[];
  busy: boolean;
  onClose: () => void;
  onSave: (ids: string[]) => void;
}) {
  const { t } = useTranslation();
  const all = usePhotos(projectId);
  const options = useMemo(() => pickable(all.data ?? []), [all.data]);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(current));
  const toggle = (id: string) => setTicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  return (
    <Modal open onClose={onClose} title={t('acts.photosPickTitle')} size="lg">
      {all.isLoading ? (
        <div className="flex justify-center py-6"><Spinner /></div>
      ) : options.length === 0 ? (
        <p className="py-4 text-sm text-muted">{t('acts.photosNone')}</p>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {options.map((p) => (
            <PickTile key={p.id} photo={p} on={ticked.has(p.id)} onToggle={() => toggle(p.id)} />
          ))}
        </div>
      )}
      <div className="sticky bottom-0 mt-3 bg-surface pt-2">
        <Button fullWidth className="min-h-12" loading={busy} disabled={busy || all.isLoading}
          onClick={() => onSave(nextOrder(current, ticked, options.map((p) => p.id)))}>
          {t('acts.photosSave', { count: ticked.size })}
        </Button>
      </div>
    </Modal>
  );
}

function PickTile({ photo, on, onToggle }: { photo: ProjectPhotoResponse; on: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  const { url, failed } = usePhotoBlobUrl(photo.markupUrl ?? photo.fileUrl);
  return (
    <button type="button" onClick={onToggle} aria-pressed={on}
      className={cn('relative block overflow-hidden rounded-lg border-2 text-left',
        on ? 'border-brand-600' : 'border-transparent')}>
      {url ? (
        <img src={url} alt={photo.caption ?? ''} className="aspect-square w-full object-cover" />
      ) : (
        <div className="flex aspect-square items-center justify-center bg-surface-sunken text-faint">
          {failed ? '⚠️' : <Spinner size="sm" />}
        </div>
      )}
      <span className={cn('absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full border-2 text-sm font-bold',
        on ? 'border-brand-600 bg-brand-600 text-white' : 'border-white bg-black/30 text-transparent')}>✓</span>
      {photo.hiddenWorks && (
        <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1.5 py-0.5 text-[11px] text-white">
          🔒 {t('acts.photosHidden')}
        </span>
      )}
    </button>
  );
}
