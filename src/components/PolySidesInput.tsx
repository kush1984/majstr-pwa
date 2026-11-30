import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn.ts';
import {
  POLY_DIRS,
  polyNextDir,
  type LengthUnit,
  type PlaneDraft,
  type PolyDir,
} from '@/lib/shapes.ts';

const ARROW: Record<PolyDir, string> = { U: '↑', R: '→', D: '↓', L: '←' };

/**
 * The sides of a «Контур по сторонах» (owner, 2026-11-30): the room walked with a tape, one row per
 * side — its number (the same number drawn on the diagram), its direction as an arrow, its length.
 * The draft's mode IS the walk (one letter per side); field `s<i>` is side i's length. Adding a side
 * guesses a clockwise turn; deleting one renumbers the rest.
 */
export function PolySidesInput({ draft, unit, onChange }: {
  draft: PlaneDraft;
  unit: LengthUnit;
  onChange: (d: PlaneDraft) => void;
}) {
  const { t } = useTranslation();
  const dirs = draft.mode.split('') as PolyDir[];

  const setDir = (i: number, d: PolyDir) =>
    onChange({ ...draft, mode: dirs.map((x, k) => (k === i ? d : x)).join('') });

  const setLen = (i: number, value: string) =>
    onChange({ ...draft, values: { ...draft.values, [`s${i + 1}`]: value } });

  const addSide = () => {
    const last = dirs[dirs.length - 1] ?? 'U';
    onChange({ ...draft, mode: draft.mode + polyNextDir(last) });
  };

  const removeSide = (i: number) => {
    const values: Record<string, string> = {};
    dirs.forEach((_, k) => {
      if (k === i) return;
      const to = k < i ? k : k - 1;
      values[`s${to + 1}`] = draft.values[`s${k + 1}`] ?? '';
    });
    onChange({ ...draft, mode: dirs.filter((_, k) => k !== i).join(''), values });
  };

  return (
    <div className="space-y-1.5">
      {dirs.map((d, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <span className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded bg-brand-soft text-xs font-bold text-primary">
            {i + 1}
          </span>
          <div role="radiogroup" aria-label={t('shape.poly.sideDir', { n: i + 1 })} className="flex flex-shrink-0 rounded-lg bg-surface-sunken p-0.5">
            {POLY_DIRS.map((dir) => (
              <button
                key={dir}
                type="button"
                role="radio"
                aria-checked={d === dir}
                aria-label={t(`shape.poly.dir.${dir}`)}
                onClick={() => setDir(i, dir)}
                className={cn(
                  'h-9 w-8 rounded-md text-base leading-none transition-colors',
                  d === dir ? 'bg-primary text-canvas' : 'text-muted',
                )}
              >
                {ARROW[dir]}
              </button>
            ))}
          </div>
          <div className="relative min-w-0 flex-1">
            <input
              inputMode="decimal"
              aria-label={t('shape.poly.sideLen', { n: i + 1 })}
              value={draft.values[`s${i + 1}`] ?? ''}
              onChange={(e) => setLen(i, e.target.value)}
              className="w-full rounded-lg border border-border bg-surface py-2 pl-2.5 pr-8 text-base font-semibold text-primary outline-none focus:border-brand"
            />
            <span aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted">
              {t(`lengthUnit.${unit}`)}
            </span>
          </div>
          <button
            type="button"
            aria-label={t('shape.poly.removeSide', { n: i + 1 })}
            disabled={dirs.length <= 4}
            onClick={() => removeSide(i)}
            className="min-h-[40px] w-7 flex-shrink-0 text-muted disabled:opacity-30"
          >
            ✕
          </button>
        </div>
      ))}
      <button type="button" onClick={addSide} className="min-h-[44px] text-sm font-semibold text-brand">
        {t('shape.poly.addSide')}
      </button>
    </div>
  );
}
