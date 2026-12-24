import { useTranslation } from 'react-i18next';
import { Modal } from './Modal.tsx';
import { Button } from './Button.tsx';

/** Confirmation before destructive actions (delete). */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  loading = false,
  onConfirm,
  onClose,
  history,
  tone = 'danger',
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  /** See `Modal`'s `history` — off for the question a blocked «Назад» raises. */
  history?: boolean;
  /** `danger` (the default — deleting) or `primary` for a confirmation that destroys nothing («Так, погодив»). */
  tone?: 'danger' | 'primary';
}) {
  const { t } = useTranslation();
  return (
    <Modal open={open} onClose={onClose} title={title} history={history}>
      <p className="mb-5 text-sm text-muted">{message}</p>
      <div className="flex gap-2">
        <Button variant="secondary" fullWidth onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button
          fullWidth
          loading={loading}
          onClick={onConfirm}
          className={tone === 'danger' ? 'bg-danger text-white hover:bg-danger focus-visible:ring-danger' : undefined}
        >
          {confirmLabel ?? t('common.delete')}
        </Button>
      </div>
    </Modal>
  );
}
