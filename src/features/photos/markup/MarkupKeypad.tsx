import { useTranslation } from 'react-i18next';

/**
 * A big numeric keypad for the markup panels — the system keyboard would cover the photo the number
 * belongs to, and its keys are half the size a gloved thumb needs. Keys are ≥ 56 px tall.
 */
export function MarkupKeypad({ value, onChange, integer = false, fresh = false }: {
  value: string;
  onChange: (next: string) => void;
  /** The value on show is a stored one: the first digit replaces it, ⌫ clears it. */
  fresh?: boolean;
  /** A count: no comma. */
  integer?: boolean;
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
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', integer ? '' : ',', '0', '⌫'];
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {keys.map((k, i) =>
        k === '' ? <span key={`blank-${i}`} /> : (
          <button
            key={k}
            type="button"
            onClick={() => press(k)}
            aria-label={k === '⌫' ? t('markup.keypad.erase') : k}
            className="min-h-14 rounded-xl bg-white/10 font-mono text-2xl font-bold text-white active:bg-white/25"
          >
            {k}
          </button>
        ),
      )}
    </div>
  );
}
