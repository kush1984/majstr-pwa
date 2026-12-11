import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient, onlineManager } from '@tanstack/react-query';
import { photoMarkupApi, betaFeedbackApi } from '@/api/photoMarkup.ts';
import { toAppError } from '@/api/errors.ts';
import { useMe } from '@/features/auth/useMe.ts';
import { useProject } from '@/features/projects/useProjects.ts';
import { PHOTOS_KEY, usePhotos, useSetPhotoVisibility } from '@/features/photos/usePhotos.ts';
import { ConfirmDialog } from '@/components/ConfirmDialog.tsx';
import { Spinner } from '@/components/Spinner.tsx';
import { Button } from '@/components/Button.tsx';
import { toast } from '@/hooks/useToast.ts';
import { useLeaveGuard } from '@/hooks/useLeaveGuard.ts';
import { isNetworkError } from '@/lib/outbox/offlineMutation.ts';
import { track } from '@/lib/posthog.ts';
import { MARKUP_COLORS, type MarkupColor, type MarkupLayer, emptyLayer, isNewer, parseLayer, storedVersion } from './markupModel.ts';
import { renderComposite, type SceneLabels, type Stamp } from './markupScene.ts';
import { PhotoToEstimateSheet } from './PhotoToEstimateSheet.tsx';
import { PhotoToMeasurementsSheet } from './PhotoToMeasurementsSheet.tsx';
import { MarkupNextSheet } from './MarkupNextSheet.tsx';
import { markTaken, takenState } from './markupTaken.ts';
import { startingRouteType } from './routePrefs.ts';
import { photoQuantities } from './toEstimate.ts';
import { TEMP_FREE_GETS_MEASUREMENTS_AND_ECONOMY } from '@/features/plan/tempFreeUnlocks.ts';
import {
  clearMarkupDraft, loadPhotoForMarkup, queuedMarkup, readMarkupDraft, removePhotoMarkup, savePhotoMarkup,
  writeMarkupDraft,
} from './offlineMarkup.ts';
import { queuedPhotoRow, useQueuedPhotos } from '../offlinePhotos.ts';
import { PhotoMarkupEditor, type MarkupEditorResult } from './PhotoMarkupEditor.tsx';

/** The editor works on at most this many pixels along the long side — 2560 keeps a 12 Mp camera
 *  original fast on a mid Android and the numbers on the composite crisp. Uploads are 2048 anyway. */
const MAX_EDGE = 2560;

type Loaded =
  | { status: 'loading' }
  | { status: 'offline' }
  | { status: 'error'; message: string }
  | { status: 'ready'; image: CanvasImageSource; layer: MarkupLayer; hidden: boolean; existed: boolean;
      draft: { layer: MarkupLayer; hidden: boolean } | null };

/** dd.MM.yyyy — the stamp is a document line, not a friendly «3 грудня». */
function stampDate(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return Number.isNaN(d.getTime()) ? '' : `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
}

async function decode(blob: Blob): Promise<{ image: CanvasImageSource; w: number; h: number }> {
  const full = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const longest = Math.max(full.width, full.height);
  if (longest <= MAX_EDGE) return { image: full, w: full.width, h: full.height };
  const k = MAX_EDGE / longest;
  const w = Math.round(full.width * k);
  const h = Math.round(full.height * k);
  const small = await createImageBitmap(full, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
  full.close();
  return { image: small, w, h };
}

/**
 * «Розмітка на фото» (V233, beta) — the route `/projects/:projectId/photos/:photoId/markup`. Loads
 * the ORIGINAL photo and the layer (a save still waiting in the outbox wins over the server's copy),
 * hands both to the editor, and on «Готово» renders the composite on the device and saves the two
 * together — over the network, or into the outbox.
 */
export default function PhotoMarkupPage() {
  const { projectId = '', photoId = '' } = useParams();
  // «В кошторис з фото»: the layer as it was on screen when he asked.
  const [toEstimate, setToEstimate] = useState<MarkupLayer | null>(null);
  // «В обміри»: the same, for the object's measurements.
  const [toMeasurements, setToMeasurements] = useState<MarkupLayer | null>(null);
  // «Що далі?» after a save that has something to take on: the saved layer, and which steps are done.
  const [next, setNext] = useState<MarkupLayer | null>(null);
  const [stepsDone, setStepsDone] = useState({ estimate: false, measurements: false });
  // Taken from this photo before, and the photo changed since: taking again adds it all once more.
  const [stepsEarlier, setStepsEarlier] = useState({ estimate: false, measurements: false });
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const me = useMe();
  // Measurements are a PRO feature (temporarily open to FREE) — never offer a write the server refuses.
  const measurementsAllowed = TEMP_FREE_GETS_MEASUREMENTS_AND_ECONOMY || (me.data?.plan ?? 'FREE') !== 'FREE';
  const project = useProject(projectId);
  const photos = usePhotos(projectId);
  const setVisibility = useSetPhotoVisibility(projectId);
  // A photo taken offline (O6) is drawn on from its bytes in the queue until it lands.
  const queuedPhotos = useQueuedPhotos(projectId);
  const queuedPhoto = queuedPhotos.photos.find((p) => p.id === photoId);
  const serverPhoto = photos.data?.find((p) => p.id === photoId);
  const photo = serverPhoto ?? (queuedPhoto ? queuedPhotoRow(queuedPhoto.id, queuedPhoto.payload) : undefined);
  const photoQueued = !serverPhoto && Boolean(queuedPhoto);
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [shared, setShared] = useState(false);
  // Unsaved drawing: Android's «Назад», a swipe or a closed tab must ask first, like the ✕ does
  // (useLeaveGuard), and the drawing is kept on the phone meanwhile — a phone call can make Android
  // close the app, and the work is then waiting when the editor opens again.
  const [dirty, setDirty] = useState(false);
  const leavingOnPurpose = useRef(false);
  const blocker = useLeaveGuard(dirty, leavingOnPurpose);

  const back = `/projects/${projectId}?tab=photos`;
  const leave = useCallback(() => {
    leavingOnPurpose.current = true;
    void navigate(back, { replace: true });
  }, [navigate, back]);
  const onEditorChange = useCallback((s: { layer: MarkupLayer; hiddenWorks: boolean; dirty: boolean }) => {
    setDirty(s.dirty);
    if (s.dirty) writeMarkupDraft(photoId, s.layer, s.hiddenWorks);
    else clearMarkupDraft(photoId);
  }, [photoId]);
  const fileUrl = serverPhoto?.fileUrl;
  const queuedFile = queuedPhoto?.file;
  // Loaded ONCE per photo: a queued photo that lands while the editor is open must not reload it
  // under the master's fingers. Marked when a load FINISHES — a load cut short (StrictMode's second
  // run, a dependency moving mid-load) must start again, or the editor spins forever.
  const loadedFor = useRef<string | null>(null);

  useEffect(() => {
    if (photo) setShared(photo.visibility === 'SHARED');
  }, [photo]);

  useEffect(() => {
    if (!fileUrl && !queuedFile) return;
    if (loadedFor.current === photoId) return;
    let cancelled = false;
    void (async () => {
      try {
        const blob = queuedFile ?? (fileUrl ? await loadPhotoForMarkup(fileUrl) : null);
        if (!blob) {
          if (!cancelled) setLoaded({ status: 'offline' });
          return;
        }
        const { image, w, h } = await decode(blob);
        const queued = await queuedMarkup(photoId);
        let server = null;
        if (!queued && fileUrl) {
          try {
            server = await photoMarkupApi.get(projectId, photoId);
          } catch (e) {
            if (!isNetworkError(e)) throw e;
          }
        }
        // A queued removal (`layer: null`) opens clean, never on the server's old drawing.
        const layer = (queued ? queued.layer : parseLayer(server?.layer)) ?? emptyLayer(w, h);
        const existed = queued ? queued.layer !== null : Boolean(server);
        const draft = readMarkupDraft(photoId);
        track('markup_opened', { hasMarkup: existed && layer.items.length > 0 });
        if (!cancelled) {
          loadedFor.current = photoId;
          if (draft) toast.info(t('markup.draftRestored'));
          setLoaded({ status: 'ready', image, layer, hidden: queued?.hiddenWorks ?? server?.hiddenWorks ?? false, existed, draft });
        }
      } catch (e) {
        if (!cancelled) setLoaded({ status: 'error', message: toAppError(e).message });
      }
    })();
    return () => { cancelled = true; };
  }, [fileUrl, queuedFile, photoId, projectId, t]);

  const labels: SceneLabels = useMemo(() => ({
    colors: Object.fromEntries(MARKUP_COLORS.map((c) => [c, t(`markup.colors.${c}`)])) as Record<MarkupColor, string>,
    pointCount: (type, n) => t(`markup.pointCount.${type}`, { n }),
    routeType: (type) => t(`markup.routeTypes.${type}`),
    missing: '?',
  }), [t]);

  // The stamp goes onto the CLIENT's picture: the master's name or his company, never his login
  // email — with neither, the line is left out. «Додано», not «Знято»: the date is when the photo came
  // into the app (an upload is re-encoded, its camera date is not kept), and a stamp must not claim more.
  const masterName = me.data?.fullName?.trim() || me.data?.companyName?.trim() || '';
  const stamp: Stamp = useMemo(() => ({
    title: t('markup.stamp.title'),
    lines: [
      t('markup.stamp.date', { date: stampDate(photo?.createdAt ?? '') }),
      t('markup.stamp.object', { name: project.data?.name ?? '' }),
      ...(masterName ? [t('markup.stamp.master', { name: masterName })] : []),
    ],
  }), [t, photo?.createdAt, project.data?.name, masterName]);

  // The beta is the admin's switch: without it the route is not there.
  if (me.data && !me.data.betaPhotoMarkup) return <Navigate to={back} replace />;

  const done = async (r: MarkupEditorResult) => {
    if (loaded.status !== 'ready') return;
    setSaving(true);
    try {
      const nothing = r.layer.items.length === 0 && !r.hiddenWorks;
      if (nothing && !loaded.existed) {
        clearMarkupDraft(photoId);
        leave();
        return;
      }
      if (nothing) {
        // Everything taken off is a REMOVAL (online or queued) — saved as an empty drawing, the tile
        // kept saying «📐 Є розмітка».
        const { queued } = await removePhotoMarkup(projectId, photoId);
        toast.success(queued ? t('markup.savedQueued') : t('markup.removed'));
      } else {
        const composite = await renderComposite(loaded.image, r.layer, { labels, stamp: r.hiddenWorks ? stamp : null });
        // Stored as 3 only when it holds a wall reference: a phone on the previous app keeps editing the rest.
        const layer = { ...r.layer, v: storedVersion(r.layer) };
        const { queued } = await savePhotoMarkup({ projectId, photoId, layer, hiddenWorks: r.hiddenWorks, composite });
        track('markup_saved', { elements: r.layer.items.length, queued });
        toast.success(queued ? t('markup.savedQueued') : t('markup.saved'));
      }
      clearMarkupDraft(photoId);
      void qc.invalidateQueries({ queryKey: PHOTOS_KEY(projectId) });
      const countable = photoQuantities(r.layer).length > 0;
      const measured = measurementsAllowed && r.layer.items.some((i) => i.kind === 'dim' && i.mm !== null);
      // A step already taken with these very counts / sizes is not asked about again: with nothing
      // left to offer, «Готово» simply goes back to the photos.
      const taken = takenState(photoId, r.layer);
      const pending = (countable && !taken.estimate.done) || (measured && !taken.measurements.done);
      if (!nothing && pending) {
        // Saved: leaving from here (a toast's «Відкрити», «Назад») asks nothing any more.
        leavingOnPurpose.current = true;
        setDirty(false);
        setStepsDone({ estimate: taken.estimate.done, measurements: taken.measurements.done });
        setStepsEarlier({ estimate: taken.estimate.earlier, measurements: taken.measurements.earlier });
        setNext(r.layer);
      } else {
        leave();
      }
    } catch (e) {
      toast.error(toAppError(e).message || t('markup.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const toggleShare = () => {
    if (photoQueued) {
      toast.info(t('markup.photoStillQueued'));
      return;
    }
    if (!onlineManager.isOnline()) {
      toast.error(t('offline.needConnection'));
      return;
    }
    const next = !shared;
    setShared(next);
    if (next) track('markup_shown_to_client');
    setVisibility.mutate({ photoId, visibility: next ? 'SHARED' : 'PRIVATE' }, {
      onError: (e) => {
        setShared(!next);
        toast.error(toAppError(e).message);
      },
    });
  };

  const removeAll = async () => {
    try {
      const { queued } = await removePhotoMarkup(projectId, photoId);
      clearMarkupDraft(photoId);
      void qc.invalidateQueries({ queryKey: PHOTOS_KEY(projectId) });
      toast.success(queued ? t('markup.savedQueued') : t('markup.removed'));
      leave();
    } catch (e) {
      toast.error(toAppError(e).message);
    }
  };

  const sendFeedback = async (text: string) => {
    try {
      await betaFeedbackApi.send('PHOTO_MARKUP', text);
      track('beta_feedback_sent', { feature: 'PHOTO_MARKUP' });
      toast.success(t('markup.feedback.sent'));
    } catch (e) {
      toast.error(toAppError(e).message);
      throw e;
    }
  };

  if (photos.data && queuedPhotos.ready && !photo) {
    return <Notice text={t('markup.notFound')} onBack={() => { void navigate(back, { replace: true }); }} />;
  }
  if (loaded.status === 'offline') {
    return <Notice text={t('markup.offlineNoPhoto')} onBack={() => { void navigate(back, { replace: true }); }} />;
  }
  if (loaded.status === 'error') {
    return <Notice text={loaded.message || t('markup.loadError')} onBack={() => { void navigate(back, { replace: true }); }} />;
  }
  if (loaded.status === 'loading' || !photo) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b0f14] text-white">
        <Spinner />
      </div>
    );
  }

  return (
    <>
      <PhotoMarkupEditor
        initialRouteType={startingRouteType(me.data?.trades)}
        image={loaded.image}
        initialLayer={loaded.layer}
        initialHidden={loaded.hidden}
        initialDraft={loaded.draft}
        onChange={onEditorChange}
        stamp={stamp}
        shared={shared}
        readOnly={isNewer(loaded.layer)}
        saving={saving}
        onSave={(r) => void done(r)}
        onClose={(changed) => { if (changed) setLeaving(true); else leave(); }}
        onToggleShare={toggleShare}
        onRemoveAll={loaded.existed ? () => void removeAll() : null}
        onFeedback={sendFeedback}
        onToEstimate={setToEstimate}
        onToMeasurements={measurementsAllowed ? setToMeasurements : undefined}
      />
      {next && (
        <MarkupNextSheet
          open={!toEstimate && !toMeasurements}
          layer={next}
          measurementsAllowed={measurementsAllowed}
          done={stepsDone}
          earlier={stepsEarlier}
          onEstimate={() => setToEstimate(next)}
          onMeasurements={() => setToMeasurements(next)}
          onLeave={leave}
        />
      )}
      {toMeasurements && (
        <PhotoToMeasurementsSheet open projectId={projectId} layer={toMeasurements} onClose={() => setToMeasurements(null)}
          onSaved={() => {
            markTaken(photoId, 'measurements', toMeasurements);
            setStepsDone((d) => ({ ...d, measurements: true }));
          }} />
      )}
      {toEstimate && (
        <PhotoToEstimateSheet open projectId={projectId} photoId={photoId} layer={toEstimate} onClose={() => setToEstimate(null)}
          onAdded={() => {
            markTaken(photoId, 'estimate', toEstimate);
            setStepsDone((d) => ({ ...d, estimate: true }));
          }} />
      )}
      {/* One question for every way out: the ✕, and Android's «Назад» / a swipe (the blocker). */}
      <ConfirmDialog
        open={leaving || blocker.state === 'blocked'}
        history={blocker.state !== 'blocked'}
        title={t('markup.leaveTitle')}
        message={t('markup.leaveMessage')}
        confirmLabel={t('markup.leaveConfirm')}
        onConfirm={() => {
          clearMarkupDraft(photoId);
          if (blocker.state === 'blocked') blocker.proceed();
          else leave();
        }}
        onClose={() => {
          setLeaving(false);
          if (blocker.state === 'blocked') blocker.reset();
        }}
      />
    </>
  );
}

function Notice({ text, onBack }: { text: string; onBack: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-[#0b0f14] px-6 text-center text-white">
      <p className="max-w-sm text-base">{text}</p>
      <Button onClick={onBack}>{t('common.back')}</Button>
    </div>
  );
}
