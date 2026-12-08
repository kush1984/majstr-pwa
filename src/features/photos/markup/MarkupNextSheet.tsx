import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/Button.tsx';
import { Modal, ModalFooter } from '@/components/Modal.tsx';
import { cn } from '@/lib/cn.ts';
import { type MarkupLayer, formatMetres } from './markupModel.ts';
import { photoQuantities } from './toEstimate.ts';
import { guessKind, readSurface } from './toMeasurements.ts';

/**
 * «Що далі?» — right after «Готово». A master who marked a photo up and walked away never learns that
 * the sockets he dotted and the cable he drew are already an estimate's quantities. So the saved photo
 * offers the two next steps with WHAT each would take («Розеток: 6 · Кабель розеток ≈ 18,6 м»), not
 * just a name — the figure is the reason to tap. Both can be done; each is ticked when done.
 */

/** «Розеток: 6 · Кабель розеток ≈ 18,6 м · …» — what «В кошторис» would bring, null = nothing. */
export function useEstimatePreview(layer: MarkupLayer): string | null {
  const { t } = useTranslation();
  return useMemo(() => {
    const parts = photoQuantities(layer).map((q) => (q.kind === 'point'
      ? t(`markup.pointCount.${q.type}`, { n: q.qty })
      : `${t(`markup.routeTypes.${q.type}`)} ${q.qty > 0 ? `${q.estimated ? '≈ ' : ''}${formatMetres(q.qty * 1000)}` : '?'}`));
    if (!parts.length) return null;
    return parts.length > 3 ? `${parts.slice(0, 3).join(' · ')} · …` : parts.join(' · ');
  }, [layer, t]);
}

/** «Стіна 2,45 × 2,70 м» — what «В обміри» would write, null = no typed dimension at all. */
export function useMeasurementsPreview(layer: MarkupLayer): string | null {
  const { t } = useTranslation();
  return useMemo(() => {
    const kind = guessKind(layer);
    const s = readSurface(layer, kind);
    const m = (mm: number) => String(Math.round(mm / 10) / 100).replace('.', ',');
    const what = t(`markup.toMeasurements.kind.${kind}`);
    if (s.a !== null && s.b !== null) return `${what} ${m(s.a)} × ${m(s.b)} м`;
    const one = s.a ?? s.b;
    return one !== null ? t('markup.next.oneSide', { what, value: m(one) }) : null;
  }, [layer, t]);
}

export function MarkupNextSheet({ open, layer, measurementsAllowed, done, earlier, onEstimate, onMeasurements, onLeave }: {
  open: boolean;
  layer: MarkupLayer;
  measurementsAllowed: boolean;
  done: { estimate: boolean; measurements: boolean };
  /** Taken from this photo before, and the photo changed since — taking again adds it all once more. */
  earlier?: { estimate: boolean; measurements: boolean };
  onEstimate: () => void;
  onMeasurements: () => void;
  onLeave: () => void;
}) {
  const { t } = useTranslation();
  const estimate = useEstimatePreview(layer);
  const measurements = useMeasurementsPreview(layer);
  const step = (key: 'estimate' | 'measurements', icon: string, title: string, sub: string, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      className={cn('flex min-h-[4.5rem] w-full items-center gap-3 rounded-card border-2 px-4 py-3 text-left',
        done[key] ? 'border-success bg-success-soft' : 'border-brand bg-brand-soft')}
    >
      <span aria-hidden className="text-2xl">{done[key] ? '✅' : icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-bold text-primary">{title}</span>
        <span className="block text-[13px] leading-snug text-muted">{done[key] ? t('markup.next.done') : sub}</span>
        {!done[key] && earlier?.[key] && (
          <span className="mt-0.5 block text-[13px] font-semibold leading-snug text-brand">{t(`markup.next.earlier.${key}`)}</span>
        )}
      </span>
      <span aria-hidden className="text-xl text-faint">›</span>
    </button>
  );
  return (
    <Modal open={open} onClose={onLeave} title={t('markup.next.title')}>
      <div className="space-y-3">
        {estimate && step('estimate', '📋', t('markup.next.estimate'), estimate, onEstimate)}
        {measurementsAllowed && measurements && step('measurements', '📐', t('markup.next.measurements'), measurements, onMeasurements)}
      </div>
      <ModalFooter>
        <Button fullWidth variant="secondary" onClick={onLeave}>{t('markup.next.leave')}</Button>
      </ModalFooter>
    </Modal>
  );
}
