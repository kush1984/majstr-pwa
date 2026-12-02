import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/Button.tsx';
import { Input } from '@/components/Input.tsx';
import { Modal } from '@/components/Modal.tsx';
import { Spinner } from '@/components/Spinner.tsx';
import { OfflineNotCached } from '@/components/OfflineNotCached.tsx';
import { useOnline } from '@/lib/useOnline.ts';
import { ConfirmDialog } from '@/components/ConfirmDialog.tsx';
import { toast } from '@/hooks/useToast.ts';
import { toAppError } from '@/api/errors.ts';
import { useNotes, useNoteActions } from './useNotes.ts';
import type { NoteResponse } from '@/api/types.ts';

/**
 * «Нотатки» — object-scoped free-text notes with an optional title + phone (phone → one-tap tel:
 * call). A retention utility — no PRO gate, available on every plan. PRIVATE: never reaches the
 * client portal / PDF / share. Mobile-first (the master is on site).
 *
 * <p>The lower half of the object's «Задачі й нотатки» sheet (`TasksNotesSheet`): tasks are what
 * to DO, a note is what to KNOW (a contact, where the keys are). Two menu entries for them read as
 * the same thing twice, so they share one sheet; each half keeps its own list and editor.</p>
 *
 * <p>{@code readOnly} (a terminal object stage) hides creating/editing/deleting but keeps viewing —
 * the golden rule is «limit creating new, never take away access to what already exists».
 * {@code quiet}: the sheet says one word for both halves when both are empty, so this one stays
 * silent then.</p>
 */
export function NotesSection({
  objectId,
  readOnly = false,
  quiet = false,
}: {
  objectId: string;
  readOnly?: boolean;
  quiet?: boolean;
}) {
  const { t } = useTranslation();
  const online = useOnline();
  const notes = useNotes(objectId);
  const actions = useNoteActions(objectId);

  const [editing, setEditing] = useState<NoteResponse | 'new' | null>(null);
  const [removing, setRemoving] = useState<NoteResponse | null>(null);

  return (
    <section>
      <div className="mb-2 flex min-h-11 items-center justify-between gap-2">
        <h3 className="text-[13px] font-bold uppercase tracking-wide text-muted">📝 {t('notes.title')}</h3>
        {!readOnly && notes.data && (
          <button type="button" onClick={() => setEditing('new')}
            className="-mr-2 min-h-11 px-2 text-[13px] font-semibold text-brand">
            {t('notes.add')}
          </button>
        )}
      </div>
      {notes.isPending ? (
        <div className="py-4 text-center text-brand"><Spinner /></div>
      ) : !notes.data && !online ? (
        // Data first: offline the refetch fails but cached notes are still usable; with nothing
        // cached, offline is its own state — a retry there can only fail again.
        <OfflineNotCached compact what={t('offline.dataNotes')} />
      ) : !notes.data ? (
        <div className="py-4 text-center">
          <p className="mb-2 text-sm text-muted">{t('notes.loadError')}</p>
          <Button variant="secondary" onClick={() => void notes.refetch()}>{t('common.retry')}</Button>
        </div>
      ) : notes.data.length === 0 ? (
        quiet ? null : <p className="text-sm text-muted">{t('notes.emptyText')}</p>
      ) : (
        <div className="space-y-3">
          {notes.data.map((note) => (
            // `ph-mask`: a note is «ключі в консьєржа», a gate code and a phone number —
            // somebody else's personal data, kept on the master's device (review P-25).
            <div key={note.id} className="ph-mask rounded-card border border-border bg-surface p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  {note.title && (
                    <h3 className="mb-1 truncate text-sm font-bold text-primary">{note.title}</h3>
                  )}
                  {/* pre-wrap keeps the master's line breaks ("ключі в консьєржа\nстояк до 9:00"). */}
                  <p className="whitespace-pre-wrap break-words text-sm text-secondary">{note.body}</p>
                </div>
                {!readOnly && (
                  <div className="flex flex-shrink-0 items-center gap-2 text-muted">
                    <button type="button" aria-label={t('common.edit')} onClick={() => setEditing(note)}>✏️</button>
                    <button type="button" aria-label={t('common.delete')} onClick={() => setRemoving(note)}>🗑</button>
                  </div>
                )}
              </div>
              {note.phone && (
                <a
                  href={`tel:${note.phone.replace(/\s/g, '')}`}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-3 py-1.5 text-sm font-semibold text-brand"
                >
                  📞 {note.phone}
                </a>
              )}
            </div>
          ))}
        </div>
      )}

      <NoteSheet
        open={editing !== null}
        initial={editing === 'new' ? null : editing}
        saving={actions.add.isPending || actions.update.isPending}
        onClose={() => setEditing(null)}
        onSave={(req) => {
          const opts = {
            onSuccess: () => setEditing(null),
            onError: (err: unknown) => toast.error(toAppError(err).message),
          };
          if (editing && editing !== 'new') {
            actions.update.mutate({ noteId: editing.id, req }, opts);
          } else {
            actions.add.mutate(req, opts);
          }
        }}
      />

      <ConfirmDialog
        open={removing !== null}
        title={t('notes.deleteTitle')}
        message={t('notes.deleteConfirm')}
        confirmLabel={t('common.delete')}
        loading={actions.remove.isPending}
        onConfirm={() => {
          if (!removing) return;
          actions.remove.mutate(removing.id, {
            onSuccess: () => setRemoving(null),
            onError: (err) => toast.error(toAppError(err).message),
          });
        }}
        onClose={() => setRemoving(null)}
      />
    </section>
  );
}

/** Add / edit sheet — the ONLY required field is the body; title & phone are optional. */
function NoteSheet({
  open,
  initial,
  saving,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: NoteResponse | null;
  saving: boolean;
  onClose: () => void;
  onSave: (req: { title: string | null; phone: string | null; body: string }) => void;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = useState('');
  const [phone, setPhone] = useState('');
  const [body, setBody] = useState('');
  const [ready, setReady] = useState(false);

  // Seed the fields once each time the sheet opens (keyed off open + note id).
  const seedKey = `${open}:${initial?.id ?? 'new'}`;
  const [lastSeed, setLastSeed] = useState('');
  if (open && seedKey !== lastSeed) {
    setLastSeed(seedKey);
    setTitle(initial?.title ?? '');
    setPhone(initial?.phone ?? '');
    setBody(initial?.body ?? '');
    setReady(true);
  }
  if (!open && ready) setReady(false);

  const canSave = body.trim().length > 0;

  return (
    <Modal open={open} onClose={onClose} title={initial ? t('notes.editTitle') : t('notes.addTitle')}>
      <div className="space-y-3">
        <Input
          placeholder={t('notes.titlePlaceholder')}
          value={title}
          maxLength={255}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Input
          type="tel"
          inputMode="tel"
          placeholder={t('notes.phonePlaceholder')}
          value={phone}
          maxLength={40}
          onChange={(e) => setPhone(e.target.value)}
        />
        <textarea
          rows={5}
          maxLength={2000}
          autoFocus
          placeholder={t('notes.bodyPlaceholder')}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className="w-full resize-y rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
        />
        <Button
          fullWidth
          loading={saving}
          disabled={!canSave}
          onClick={() =>
            onSave({ title: title.trim() || null, phone: phone.trim() || null, body: body.trim() })
          }
        >
          {t('common.save')}
        </Button>
      </div>
    </Modal>
  );
}
