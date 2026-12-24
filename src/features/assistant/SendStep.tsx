import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { assistantApi } from '@/api/assistant.ts';
import { estimateShareApi } from '@/api/portal.ts';
import { estimatesApi } from '@/api/estimates.ts';
import type { AssistantView } from '@/api/types.ts';
import { toAppError } from '@/api/errors.ts';
import { Button } from '@/components/Button.tsx';
import { Spinner } from '@/components/Spinner.tsx';
import { toast } from '@/hooks/useToast.ts';
import { track } from '@/lib/posthog.ts';
import { cn } from '@/lib/cn.ts';
import { routes } from '@/lib/config.ts';
import { markShared } from '@/features/projects/markShared.ts';
import { useSenderGate, isSenderNameRequired } from '@/features/sender/senderGate.ts';
import { AssistantHeader } from './AssistantHeader.tsx';
import { AssistantSteps } from './AssistantSteps.tsx';
import { Bottom } from './TellStep.tsx';

type Format = 'TEXT' | 'PDF';

/**
 * «Клієнту» (iteration-assistant-2a): the price as a short message for Viber or Telegram — built by the server from
 * the estimate, never with a crew price — or the PDF. The signing link is an opt-in tick. Everything the share
 * needs is fetched BEFORE the tap: an await between the tap and `navigator.share` spends the gesture and the
 * browser refuses.
 */
export function SendStep({
  view,
  onSent,
  onBack,
}: {
  view: AssistantView;
  onSent: (view: AssistantView) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const gate = useSenderGate();
  const [format, setFormat] = useState<Format>('TEXT');
  const [withLink, setWithLink] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [pdf, setPdf] = useState<{ url: string; file: File; revoke: () => void } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);

  // Read afresh on every visit to «Клієнту» (he may have changed a price on «Ціна» or «Перевірка»), never from cache.
  // The example never goes to a client (2026-12-24): there is no message to read.
  const text = useQuery({
    enabled: !view.sample,
    queryKey: ['assistant', 'text', view.id],
    queryFn: () => assistantApi.clientText(view.id),
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  });
  // The link goes with the message only while the tick is on: a link minted and then unticked is not sent.
  const linked = format === 'TEXT' && withLink && Boolean(link);
  const message = text.data ? (linked ? `${text.data}\n\n${t('assistant.send.signHere')} ${link}` : text.data) : '';

  useEffect(() => () => pdf?.revoke(), [pdf]);

  /** The link needs his name on it (V190): the name sheet first, then the link is minted — no status changes yet. */
  const toggleLink = async (on: boolean) => {
    setWithLink(on);
    if (!on || link || !view.estimateId) return;
    setPreparing(true);
    try {
      if ((await gate()) === 'cancelled') {
        setWithLink(false);
        return;
      }
      // A name just typed on the sheet signs the message too («Петро, майстер») — read it again.
      void qc.invalidateQueries({ queryKey: ['assistant', 'text', view.id] });
      setLink((await estimateShareApi.create(view.estimateId)).url);
    } catch (err) {
      setWithLink(false);
      if (!isSenderNameRequired(err)) toast.error(toAppError(err).message);
    } finally {
      setPreparing(false);
    }
  };

  const choosePdf = async () => {
    setFormat('PDF');
    if (pdf || !view.estimateId) return;
    setPreparing(true);
    try {
      if ((await gate()) === 'cancelled') {
        setFormat('TEXT');
        return;
      }
      const fetched = await estimatesApi.fetchPdf(view.estimateId);
      // From the Blob itself: fetch(blob:…) is refused by the CSP's connect-src.
      setPdf({ url: fetched.url, revoke: fetched.revoke,
        file: new File([fetched.blob], 'koshtorys.pdf', { type: 'application/pdf' }) });
    } catch (err) {
      setFormat('TEXT');
      if (!isSenderNameRequired(err)) toast.error(toAppError(err).message);
    } finally {
      setPreparing(false);
    }
  };

  const finish = async (via: 'share' | 'copy') => {
    track('assistant_shared', { format, link: linked, via });
    setBusy(true);
    try {
      // SENT only when the link really left: a PDF or a plain text stays DRAFT and is marked «надіслано текстом».
      if (linked && view.estimateId) await markShared(qc, 'estimate', view.estimateId);
      onSent(await assistantApi.sent(view.id, format === 'PDF' ? 'PDF' : linked ? 'LINK' : 'TEXT'));
    } catch (err) {
      toast.error(toAppError(err).message);
      setBusy(false);
    }
  };

  const share = async () => {
    try {
      if (format === 'PDF' && pdf) {
        if (navigator.canShare?.({ files: [pdf.file] })) {
          await navigator.share({ files: [pdf.file] });
        } else {
          window.open(pdf.url, '_blank', 'noopener');
        }
      } else if (navigator.share) {
        await navigator.share({ text: message });
      } else {
        await navigator.clipboard.writeText(message);
        toast.success(t('assistant.send.copied'));
      }
    } catch (err) {
      // He closed the share sheet: nothing left the app.
      if ((err as Error)?.name === 'AbortError') return;
      toast.error(t('assistant.send.shareFailed'));
      return;
    }
    await finish('share');
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      toast.success(t('assistant.send.copied'));
    } catch {
      toast.error(t('assistant.send.shareFailed'));
      return;
    }
    await finish('copy');
  };

  const ready = format === 'PDF' ? Boolean(pdf) : Boolean(text.data) && (!withLink || Boolean(link));

  if (view.sample) {
    // «Спробувати на прикладі»: the price was made in his training sample — nothing here goes to a client.
    return (
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
        <div className="flex flex-1 flex-col px-4 pt-4">
          <AssistantHeader kicker={view.projectName} title={t('assistant.send.title')} onBack={onBack} />
          <AssistantSteps current="send" />
          <div className="rounded-card border border-brand-soft-2 bg-brand-soft p-4">
            <p className="text-[15px] font-bold text-primary">{t('assistant.send.exampleTitle')}</p>
            <p className="mt-1 text-sm leading-snug text-secondary">{t('assistant.send.exampleText')}</p>
          </div>
          <Bottom>
            <Button fullWidth className="py-3.5 text-base shadow-cta" loading={busy} onClick={() => {
              setBusy(true);
              void assistantApi.sent(view.id, 'TEXT').then(
                () => void navigate(routes.assistant, { replace: true }),
                (err: unknown) => {
                  setBusy(false);
                  toast.error(toAppError(err).message);
                },
              );
            }}>
              {t('assistant.send.exampleOwn')}
            </Button>
          </Bottom>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <div className="flex flex-1 flex-col px-4 pt-4">
        <AssistantHeader kicker={view.projectName ?? t('assistant.send.kicker')} title={t('assistant.send.title')} onBack={onBack} />
        <AssistantSteps current="send" />

        <div className="mb-3 flex gap-1.5" role="group" aria-label={t('assistant.send.format')}>
          {(['TEXT', 'PDF'] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={format === f}
              onClick={() => (f === 'PDF' ? void choosePdf() : setFormat('TEXT'))}
              className={cn(
                'whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors',
                format === f ? 'bg-ink text-white' : 'bg-surface-sunken text-muted',
              )}
            >
              {t(`assistant.send.formats.${f}`)}
            </button>
          ))}
        </div>

        {preparing && (
          <div className="mb-3 flex items-center gap-2 text-sm text-muted">
            <Spinner size="sm" /> {t('assistant.send.preparing')}
          </div>
        )}

        {format === 'TEXT' ? (
          text.isPending ? (
            <div className="mb-3 flex justify-center py-6 text-brand"><Spinner /></div>
          ) : (
            <div className="mb-3 ml-auto max-w-[310px] whitespace-pre-line [overflow-wrap:anywhere] rounded-2xl rounded-br-md bg-[#ede9fe] px-3.5 py-3 text-[15px] leading-relaxed text-primary">
              {message}
            </div>
          )
        ) : (
          <div className="mb-3 flex items-center gap-3 rounded-card border border-border bg-surface p-3.5">
            <span className="text-2xl" aria-hidden="true">📄</span>
            <span className="text-sm text-primary">{t('assistant.send.pdfCard')}</span>
          </div>
        )}

        {format === 'TEXT' && (
          <label className="flex cursor-pointer items-start gap-3 rounded-card border border-border bg-surface p-3.5">
            <input
              type="checkbox"
              checked={withLink}
              onChange={(e) => void toggleLink(e.target.checked)}
              className="mt-0.5 h-5 w-5 rounded border-gray-300"
              style={{ accentColor: 'rgb(242, 107, 31)' }}
            />
            <span>
              <span className="block text-sm font-semibold text-primary">{t('assistant.send.linkTitle')}</span>
              <span className="mt-0.5 block text-xs leading-snug text-muted">{t('assistant.send.linkHint')}</span>
            </span>
          </label>
        )}

        <Bottom>
          <div className="space-y-1">
            <Button fullWidth className="py-3.5 text-base shadow-cta" loading={busy} disabled={!ready || preparing} onClick={() => void share()}>
              📤 {t('assistant.send.share')}
            </Button>
            {format === 'TEXT' && (
              <button
                type="button"
                disabled={!ready || busy || preparing}
                onClick={() => void copy()}
                className="w-full py-2 text-center text-sm font-semibold text-muted disabled:opacity-40"
              >
                {t('assistant.send.copy')}
              </button>
            )}
          </div>
        </Bottom>
      </div>
    </div>
  );
}
