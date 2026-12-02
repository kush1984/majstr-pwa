import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/Modal.tsx';
import { NotesSection } from '@/features/notes/NotesSection.tsx';
import { useNotes } from '@/features/notes/useNotes.ts';
import { TasksSection } from './TasksSection.tsx';
import { useTasks } from './useTasks.ts';

/**
 * «Задачі й нотатки» — ONE sheet from the object's ⋮ (2026-12-02). It used to be two entries,
 * «Що треба зробити» and «Нотатки», next to the home screen's «Швидкий запис: що треба зробити?» —
 * three names for what read as one thing (owner). Tasks are what to DO, notes what to KNOW; both
 * halves keep their own list and editor. With both empty the sheet says one word for both, so a
 * first open is a hint and a task field, not two empty states.
 */
export function TasksNotesSheet({
  open,
  onClose,
  objectId,
  readOnly = false,
}: {
  open: boolean;
  onClose: () => void;
  objectId: string;
  readOnly?: boolean;
}) {
  const { t } = useTranslation();
  // The same cached queries the halves read — no extra request.
  const tasks = useTasks(objectId);
  const notes = useNotes(objectId);
  const bothEmpty = tasks.data?.length === 0 && notes.data?.length === 0;

  return (
    <Modal open={open} onClose={onClose} title={t('tasksNotes.title')}>
      {/* The hint leads: under the notes header it read as the notes' own empty state. */}
      {bothEmpty && <p className="-mt-1 mb-4 text-sm text-muted">{t('tasksNotes.emptyText')}</p>}
      <div className="space-y-6">
        <TasksSection objectId={objectId} readOnly={readOnly} quiet={bothEmpty} />
        <NotesSection objectId={objectId} readOnly={readOnly} quiet={bothEmpty} />
      </div>
    </Modal>
  );
}
