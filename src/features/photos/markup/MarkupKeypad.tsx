import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The numeric keypad for the markup panels — the system keyboard would cover the photo the number
 * belongs to. Three rows of four (owner, 2026-12-09: the four rows of 56 px keys took most of the
 * screen and hid the photo): 1 2 3 ⌫ / 4 5 6 , / 7 8 9 0, keys 48 px tall, still a thumb's width.
 */
export function MarkupKeypad({ value, onChange, integer = false, fresh = false, aside }: {
  value: string;
  onChange: (next: string) => void;
  /** The value on show is a stored one: the first digit replaces it, ⌫ clears it. */
  fresh?: boolean;
  /** A count: no comma. */
  integer?: boolean;
  /** The panel's actions («Далі», «Готово»), as a fifth column beside the keys — no row of their own. */
  aside?: ReactNode;
}) {
  const { t } = useTranslation();
  const press = (k: string) => {
    if (fresh && value) {
      if (k === '⌫') return onChange('');
      if (k === ',') return integer ? undefined : onChange('0,');
      return onChange(k);
    }
    if (k === '⌫') return onChange(value.slice(0, -1));
    if (k === ',') {
      if (integer || value.includes(',')) return;
      return onChange((value || '0') + ',');
    }
    if (value.length >= 8) return;
    // One decimal place in cm is a millimetre; three in metres are the same.
    const decimals = value.includes(',') ? value.split(',')[1].length : 0;
    if (value.includes(',') && decimals >= 3) return;
    onChange(value === '0' ? k : value + k);
  };
  const keys = ['1', '2', '3', '⌫', '4', '5', '6', integer ? '' : ',', '7', '8', '9', '0'];
  return (
    <div className={aside ? 'grid grid-cols-[repeat(4,minmax(0,1fr))_minmax(5.5rem,1.3fr)] gap-1.5' : 'grid grid-cols-4 gap-1.5'}>
      {aside && <div className="col-start-5 row-span-3 row-start-1 flex flex-col gap-1.5">{aside}</div>}
      {keys.map((k, i) =>
        k === '' ? <span key={`blank-${i}`} /> : (
          <button
            key={k}
            type="button"
            onClick={() => press(k)}
            aria-label={k === '⌫' ? t('markup.keypad.erase') : k}
            className="min-h-12 rounded-xl bg-white/10 font-mono text-2xl font-bold text-white active:bg-white/25"
          >
            {k}
          </button>
        ),
      )}
    </div>
  );
}
