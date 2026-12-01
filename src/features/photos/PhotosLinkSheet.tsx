import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/Modal.tsx';
import { Button } from '@/components/Button.tsx';
import { Input } from '@/components/Input.tsx';
import { ConfirmDialog } from '@/components/ConfirmDialog.tsx';
import { toast } from '@/hooks/useToast.ts';
import { toAppError } from '@/api/errors.ts';
import { photosLinkApi } from '@/api/photosLink.ts';
import { useOnline } from '@/lib/useOnline.ts';
import { copyWhenReady } from '@/lib/asyncClipboard.ts';
import { canShareNatively, shareNatively } from '@/lib/shareLink.ts';
import { useProjectReceipts } from '@/features/receipts/useProjectReceipts.ts';
import { usePhotos } from './usePhotos.ts';

const linkKey = (projectId: string) => ['photos-link', projectId] as const;

/** Each messenger's own «share a link» address, with the link and a line of text filled in. */
export function messengers(url: string, text: string): { name: string; href: string }[] {
  const both = encodeURIComponent(`${text} ${url}`);
  return [
    { name: 'Telegram', href: `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}` },
    { name: 'Viber', href: `viber://forward?text=${both}` },
    { name: 'WhatsApp', href: `https://wa.me/?text=${both}` },
  ];
}

/**
 * «Поділитися фото» — the object's photos link (V231). A master asked to send the client photos
 * «просто окремо»: the portal always carries its estimates, so this link shows only the photos and
 * receipts marked «Показати клієнту», and nothing else.
 *
 * <p>No picking here: what the client sees is decided by the switch already on every photo and every
 * receipt, so there is one place to decide it. The sheet only says how many are marked — zero is said
 * out loud, because an empty page sent to a client reads as «майстер нічого не зробив».</p>
 *
 * <p>The URL is fetched when the sheet opens, so «Надіслати» calls the system share inside the tap
 * itself — an await before `navigator.share` spends the tap and the browser refuses.</p>
 */
export function PhotosLinkSheet({
  open,
  onClose,
  projectId,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const online = useOnline();
  const nativeShare = canShareNatively();
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [copying, setCopying] = useState(false);
  const [showUrl, setShowUrl] = useState(false);

  const link = useQuery({
    queryKey: linkKey(projectId),
    queryFn: () => photosLinkApi.state(projectId),
    enabled: open && online,
    staleTime: Infinity,
  });
  const photos = usePhotos(projectId);
  const receipts = useProjectReceipts(projectId);
  const sharedCount =
    (photos.data ?? []).filter((p) => p.visibility === 'SHARED').length +
    (receipts.data?.items ?? []).filter((r) => r.visibility === 'SHARED' && r.hasPhoto).length;
  const counted = photos.data !== undefined && receipts.data !== undefined;

  const onShare = async () => {
    const url = link.data?.url;
    if (!url) return;
    const outcome = await shareNatively(url, t('photosLink.shareText'));
    if (outcome === 'shared') {
      onClose();
    } else if (outcome === 'blocked') {
      // As the estimate's sheet: show the link and let him tap once more.
      setShowUrl(true);
      toast.info(t('portal.shareTapAgain'));
    }
  };

  const onCopy = async () => {
    if (!online) {
      toast.error(t('messageLink.needConnection'));
      return;
    }
    setCopying(true);
    try {
      // Never claim «скопійовано» unless it landed — the clipboard may refuse while the link is fine.
      const { copied, value: url } = await copyWhenReady(async () =>
        link.data?.url ?? (await photosLinkApi.state(projectId)).url);
      if (copied) {
        toast.success(t('messageLink.copied'));
        onClose();
      } else {
        toast.error(t('messageLink.copyFailed', { url }));
      }
    } catch (err) {
      toast.error(toAppError(err).message);
    } finally {
      setCopying(false);
    }
  };

  const onRevoke = async () => {
    setRevoking(true);
    try {
      await photosLinkApi.revoke(projectId);
      qc.removeQueries({ queryKey: linkKey(projectId) });
      toast.success(t('messageLink.revoked'));
      setConfirmRevoke(false);
      onClose();
    } catch (err) {
      toast.error(toAppError(err).message);
    } finally {
      setRevoking(false);
    }
  };

  return (
    <>
      <Modal open={open} onClose={onClose} title={t('photosLink.title')}>
        <div className="space-y-3">
          <p className="text-sm text-muted">{t('photosLink.hint')}</p>
          {counted && (
            sharedCount === 0 ? (
              <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">
                {t('photosLink.noneMarked')}
              </p>
            ) : (
              <p className="text-sm font-semibold text-primary">
                {t('photosLink.markedCount', { count: sharedCount })}
              </p>
            )
          )}
          {!online && <p className="text-sm text-muted">{t('messageLink.needConnection')}</p>}
          {showUrl && link.data && (
            <Input readOnly value={link.data.url} onFocus={(e) => e.currentTarget.select()} />
          )}
          {/* Same buttons as the estimate's share sheet: on a phone the system share (Viber /
              Telegram / SMS) leads and copy is the fallback; a desktop copies (review P1-8). */}
          {nativeShare && (
            <Button fullWidth disabled={!online || !link.data} loading={online && link.isPending}
              onClick={() => void onShare()}>
              {t('estimate.shareNative')}
            </Button>
          )}
          <Button fullWidth variant={nativeShare ? 'secondary' : 'primary'} disabled={!online}
            loading={copying} onClick={() => void onCopy()}>
            {t('estimate.copyLink')}
          </Button>
          {/* Straight into a messenger — on a desktop too, where there is no system share (owner,
              2026-12-01: «щоб можна було зразу скинути на месенджери»). Each opens the messenger's
              own share with the link filled in; nothing is sent until the master picks the chat. */}
          {link.data && (
            <div className="grid grid-cols-3 gap-2">
              {messengers(link.data.url, t('photosLink.shareText')).map((m) => (
                <a
                  key={m.name}
                  href={m.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-11 touch-manipulation select-none items-center justify-center rounded-lg border border-gray-300 bg-white px-2 text-sm font-semibold text-gray-900 hover:bg-gray-50"
                >
                  {m.name}
                </a>
              ))}
            </div>
          )}
          <button
            type="button"
            className="min-h-[44px] w-full text-sm font-semibold text-danger"
            onClick={() => setConfirmRevoke(true)}
          >
            {t('messageLink.revoke')}
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmRevoke}
        title={t('messageLink.revokeTitle')}
        message={t('photosLink.revokeMessage')}
        confirmLabel={t('messageLink.revoke')}
        loading={revoking}
        onConfirm={() => void onRevoke()}
        onClose={() => setConfirmRevoke(false)}
      />
    </>
  );
}
