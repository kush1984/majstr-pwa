import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toAppError } from '@/api/errors.ts';
import type { MeasurementsResponse } from '@/api/types.ts';
import { Button } from '@/components/Button.tsx';
import { Modal, ModalFooter } from '@/components/Modal.tsx';
import { MEASUREMENTS_KEY, useMeasurementActions, useMeasurements } from '@/features/measurements/useMeasurements.ts';
import { toast } from '@/hooks/useToast.ts';
import { routes } from '@/lib/config.ts';
import { track } from '@/lib/posthog.ts';
import { cn } from '@/lib/cn.ts';
import { type MarkupLayer, formatLength, parseLength } from './markupModel.ts';
import { type SurfaceKind, areaM2, guessKind, readSurface, surfaceRequest } from './toMeasurements.ts';

/**
 * «В обміри» — the sizes on this photo as one surface of the object's measurements («Заміри»), where
 * the calculator and the estimate's quantities already read them. He says what the photo is (a wall,
 * or a floor / plan), checks the two figures and the openings, and picks the room. Written through
 * the same offline-safe actions as the «Заміри» tab.
 */

const NEW_ROOM = '__new__';

export function PhotoToMeasurementsSheet({ open, projectId, layer, onClose, onSaved }: {
  open: boolean;
  projectId: string;
  layer: MarkupLayer;
  onClose: () => void;
  /** Saved (or queued) — the «Що далі» list ticks this step. */
  onSaved?: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const tree = useMeasurements(projectId, open);
  const actions = useMeasurementActions(projectId);
  const unit = layer.unit;

  const [kind, setKind] = useState<SurfaceKind>(() => guessKind(layer));
  const read = useMemo(() => readSurface(layer, kind), [layer, kind]);
  // What he typed over the photo's figures; reset when he switches wall ↔ floor.
  const [typed, setTyped] = useState<{ a?: string; b?: string }>({});
  const [off, setOff] = useState<Set<string>>(new Set());
  const [roomChoice, setRoomChoice] = useState<string | null>(null);
  const [roomName, setRoomName] = useState('');
  const [name, setName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const rooms = tree.data?.rooms ?? [];
  const roomId = roomChoice ?? rooms[rooms.length - 1]?.id ?? NEW_ROOM;
  const aText = typed.a ?? (read.a !== null ? formatLength(read.a, unit) : '');
  const bText = typed.b ?? (read.b !== null ? formatLength(read.b, unit) : '');
  const a = parseLength(aText, unit);
  const b = parseLength(bText, unit);
  const openings = read.openings.filter((o) => !off.has(o.id));
  const elementName = name ?? (kind === 'wall' ? t('markup.toMeasurements.wallName') : t('markup.toMeasurements.floorName'));
  // A new room may stay unnamed — «Приміщення», renamed any time — rather than a grey button that never says why.
  const ready = a !== null && b !== null && elementName.trim() !== '';
  const unitLabel = t(`markup.keypad.${unit}`);

  const switchKind = (k: SurfaceKind) => {
    setKind(k);
    setTyped({});
    setName(null);
  };

  const save = async () => {
    if (!ready || saving) return;
    setSaving(true);
    try {
      let target = roomId;
      if (target === NEW_ROOM) {
        const before = new Set((qc.getQueryData<MeasurementsResponse>(MEASUREMENTS_KEY(projectId))?.rooms ?? []).map((r) => r.id));
        const next = await actions.addRoom.mutateAsync({ name: roomName.trim() || t('markup.toMeasurements.roomDefault') });
        target = (next.rooms.find((r) => !before.has(r.id)) ?? next.rooms[next.rooms.length - 1]).id;
      }
      await actions.addItem.mutateAsync({ roomId: target, req: surfaceRequest(elementName.trim(), a, b, kind === 'wall' ? openings : []) });
      track('markup_to_measurements', { kind, openings: kind === 'wall' ? openings.length : 0 });
      toast.success(t('markup.toMeasurements.saved'), {
        ttlMs: 7000,
        action: { label: t('markup.toMeasurements.open'), onClick: () => { void navigate(`${routes.project(projectId)}?tab=measurements`); } },
      });
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(toAppError(err).message || t('markup.toMeasurements.failed'));
    } finally {
      setSaving(false);
    }
  };

  const field = 'min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-[16px]';
  const label = 'mb-1 block text-xs font-semibold text-muted';

  return (
    <Modal open={open} onClose={onClose} title={t('markup.toMeasurements.title')} size="lg">
      <div className="space-y-4">
        <div role="radiogroup" aria-label={t('markup.toMeasurements.what')} className="grid grid-cols-2 gap-2">
          {(['wall', 'floor'] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => switchKind(k)}
              className={cn('min-h-12 rounded-lg border px-2 text-sm font-semibold',
                kind === k ? 'border-brand bg-brand-soft text-brand' : 'border-border text-primary')}>
              {t(`markup.toMeasurements.kind.${k}`)}
            </button>
          ))}
        </div>
        <p className="text-[13px] text-muted">{t(`markup.toMeasurements.kindHint.${kind}`)}</p>

        <div className="grid grid-cols-2 gap-3">
          {(['a', 'b'] as const).map((k) => (
            <label key={k} className="block">
              <span className={label}>{t(`markup.toMeasurements.${kind}.${k}`, { unit: unitLabel })}</span>
              <input inputMode="decimal" value={k === 'a' ? aText : bText} placeholder="0"
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setTyped((s) => ({ ...s, [k]: e.target.value }))}
                className={cn(field, 'text-right text-[16px] tabular-nums')} />
            </label>
          ))}
        </div>
        {(read.a === null || read.b === null) && (
          <p className="text-[13px] text-muted">{t(`markup.toMeasurements.missing.${kind}`)}</p>
        )}

        {kind === 'wall' && read.openings.length > 0 && (
          <div>
            <span className={label}>{t('markup.toMeasurements.openings')}</span>
            <ul className="space-y-1">
              {read.openings.map((o) => (
                <li key={o.id}>
                  <label className="flex min-h-11 items-center gap-3 text-[15px]">
                    <input type="checkbox" className="h-6 w-6 accent-[#f97316]" checked={!off.has(o.id)}
                      onChange={() => setOff((s) => {
                        const next = new Set(s);
                        if (next.has(o.id)) next.delete(o.id); else next.add(o.id);
                        return next;
                      })} />
                    <span className="tabular-nums">
                      {formatLength(o.w, unit)} × {formatLength(o.h, unit)} {unitLabel}{o.n > 1 ? `  ×${o.n}` : ''}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}

        <label className="block">
          <span className={label}>{t('markup.toMeasurements.room')}</span>
          <select value={roomId} onChange={(e) => setRoomChoice(e.target.value)} className={field}>
            {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            <option value={NEW_ROOM}>{t('markup.toMeasurements.newRoom')}</option>
          </select>
        </label>
        {roomId === NEW_ROOM && (
          <label className="block">
            <span className={label}>{t('markup.toMeasurements.roomName')}</span>
            <input value={roomName} onChange={(e) => setRoomName(e.target.value)} placeholder={t('markup.toMeasurements.roomPlaceholder')} className={field} />
          </label>
        )}
        <label className="block">
          <span className={label}>{t('markup.toMeasurements.name')}</span>
          <input value={elementName} onChange={(e) => setName(e.target.value)} className={field} />
        </label>

        {a !== null && b !== null && (
          <p className="rounded-lg bg-surface-sunken px-3 py-2 text-[15px] font-semibold text-primary">
            {t('markup.toMeasurements.area', { value: String(areaM2(a, b, kind === 'wall' ? openings : [])).replace('.', ',') })}
          </p>
        )}
      </div>
      <ModalFooter>
        <Button fullWidth onClick={() => void save()} disabled={!ready} loading={saving}>
          {t('markup.toMeasurements.save')}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
