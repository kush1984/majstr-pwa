import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/Modal.tsx';
import { Button } from '@/components/Button.tsx';
import { Spinner } from '@/components/Spinner.tsx';
import { projectReceiptsApi } from '@/api/projectReceipts.ts';
import { formatDate, formatMoneyExact } from '@/lib/format.ts';
import { cn } from '@/lib/cn.ts';
import { ReceiptPhoto } from '@/features/photos/ReceiptPhoto.tsx';
import type { ProjectReceiptResponse } from '@/api/types.ts';

/**
 * «Взяти з чеків обʼєкта» (V235): the object's receipts that can still go on an act, ticked by tap; one
 * «Додати» takes them all. The act gets a copy of each, with its own photo, linked by id — so a paper
 * WITHOUT a QR is still one paper at the signature (no second bill to the client, no second cost).
 */
export function ActReceiptFromObjectSheet({ open, projectId, receipts, loading, busy, onClose, onTake }: {
  open: boolean;
  projectId: string;
  receipts: ProjectReceiptResponse[];
  loading: boolean;
  busy: boolean;
  onClose: () => void;
  onTake: (ids: string[]) => void;
}) {
  const { t } = useTranslation();
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setTicked(new Set());
  }
  const toggle = (id: string) => setTicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  return (
    <Modal open={open} onClose={onClose} title={t('acts.fromObjectTitle')} size="lg">
      {loading ? (
        <div className="flex justify-center py-6"><Spinner /></div>
      ) : receipts.length === 0 ? (
        <p className="py-4 text-sm text-muted">{t('acts.fromObjectEmpty')}</p>
      ) : (
        <ul className="space-y-2">
          {receipts.map((r) => {
            const on = ticked.has(r.id);
            return (
              <li key={r.id}>
                <button type="button" aria-pressed={on} onClick={() => toggle(r.id)}
                  className={cn('flex w-full items-center gap-3 rounded-card border-2 bg-surface p-2.5 text-left',
                    on ? 'border-brand-600' : 'border-border')}>
                  {r.hasPhoto ? (
                    <ReceiptPhoto variant="thumb" title={r.label}
                      source={{ kind: 'stored', fileUrl: projectReceiptsApi.fileUrl(projectId, r.id) }} />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-surface-sunken text-xl">🧾</div>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-primary">{r.label}</span>
                    <span className="block text-xs text-muted">
                      {r.issuedAt ? formatDate(r.issuedAt) : ''}
                      {r.issuedAt ? ' · ' : ''}
                      {r.reimbursable ? t('acts.fromObjectReimbursable') : t('acts.fromObjectOwn')}
                    </span>
                  </span>
                  <span className={cn('whitespace-nowrap text-sm font-semibold',
                    r.amount > 0 ? 'text-primary' : 'text-warning')}>
                    {r.amount > 0 ? formatMoneyExact(r.amount) : t('acts.fromObjectNoAmount')}
                  </span>
                  <span aria-hidden className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold',
                    on ? 'border-brand-600 bg-brand-600 text-white' : 'border-border text-transparent')}>✓</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {receipts.length > 0 && (
        <div className="sticky bottom-0 mt-3 bg-surface pt-2">
          <Button fullWidth className="min-h-12" loading={busy} disabled={busy || ticked.size === 0}
            onClick={() => onTake(receipts.filter((r) => ticked.has(r.id)).map((r) => r.id))}>
            {t('acts.fromObjectAdd', { count: ticked.size })}
          </Button>
        </div>
      )}
    </Modal>
  );
}
