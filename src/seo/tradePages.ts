/**
 * The public «Кошторис … робіт з телефона» pages, one per trade (iteration-seo-pages, 4б). What a page SAYS
 * lives here; what it LISTS — the positions and the bundle — comes from the library through
 * `src/seo/trade-snapshot.json` (`npm run seo:snapshot`, checked by `seo:check`), never typed by hand.
 * `scripts/seo-trade-pages.ts` writes `koshtorys/<slug>.html` from both; a test fails when a page drifts.
 */
export interface TradePage {
  /** The backend's `Trade`. */
  trade: string;
  /** /koshtorys/<slug> */
  slug: string;
  /** «плиточних робіт» — fills «Кошторис … з телефона». */
  works: string;
  /** Short name for links and breadcrumbs: «Плитка». */
  label: string;
  /** One sentence under the H1: who this is for, in the master's words. */
  lede: string;
  /** The default bundle shown as «послідовність робіт»; null where the library ships none (V224). */
  bundle: string | null;
  /** Our calculators for this trade's materials. */
  calculators: { href: string; label: string }[];
}

const WALLS = { href: '/kalkulyator-ploshchi-stin', label: 'Калькулятор площі стін' };

export const TRADE_PAGES: TradePage[] = [
  {
    trade: 'TILING', slug: 'plytka', works: 'плиточних робіт', label: 'Плитка',
    lede: 'Для плиточника: ванна, санвузол, кухонний фартух, підлога — кошторис з позицій каталогу, клієнт підписує з телефона.',
    bundle: 'Ванна кімната — стіни і підлога',
    calculators: [{ href: '/kalkulyator-plytky', label: 'Калькулятор плитки' }, WALLS],
  },
  {
    trade: 'ELECTRICAL', slug: 'elektryka', works: 'електромонтажних робіт', label: 'Електрика',
    lede: 'Для електрика: штроби, точки, кабель, щит — кошторис з позицій каталогу, клієнт підписує з телефона.',
    bundle: 'Електрика квартири — чорнова',
    calculators: [],
  },
  {
    trade: 'PLUMBING', slug: 'santekhnika', works: 'сантехнічних робіт', label: 'Сантехніка',
    lede: 'Для сантехніка: розводка води й каналізації, санвузол, опалення — кошторис з позицій каталогу, клієнт підписує з телефона.',
    bundle: 'Санвузол з ванною під ключ',
    calculators: [],
  },
  {
    trade: 'PAINTER', slug: 'malyarni-roboty', works: 'малярних робіт', label: 'Малярні роботи',
    lede: 'Для маляра: штукатурка, шпаклювання, фарбування, шпалери — кошторис з позицій каталогу, клієнт підписує з телефона.',
    bundle: 'Косметичний ремонт кімнати',
    calculators: [{ href: '/kalkulyator-shtukaturky', label: 'Калькулятор штукатурки' }, WALLS],
  },
  {
    trade: 'DRYWALL', slug: 'gipsokarton', works: 'робіт з гіпсокартону', label: 'Гіпсокартон',
    lede: 'Для монтажника гіпсокартону: перегородки, стелі, короби, обшивка — кошторис з позицій каталогу, клієнт підписує з телефона.',
    bundle: 'Стіни та перегородки з гіпсокартону',
    calculators: [{ href: '/kalkulyator-gipsokartonu', label: 'Калькулятор гіпсокартону' }],
  },
  {
    trade: 'FLOORING', slug: 'pidlogy', works: 'робіт з підлоги', label: 'Підлоги',
    lede: 'Для майстра з підлог: стяжка, ламінат, кварцвініл, паркет — кошторис з позицій каталогу, клієнт підписує з телефона.',
    bundle: 'Підлога в кімнаті під ключ (ламінат)',
    calculators: [{ href: '/kalkulyator-styazhky', label: 'Калькулятор стяжки' }],
  },
  {
    trade: 'DEMOLITION', slug: 'demontazh', works: 'демонтажних робіт', label: 'Демонтаж',
    lede: 'Для демонтажу: стіни, підлоги, сантехніка, винесення сміття — кошторис з позицій каталогу, клієнт підписує з телефона.',
    bundle: 'Повна підготовка під ремонт',
    calculators: [],
  },
  {
    trade: 'BUILDER', slug: 'budivelni-roboty', works: 'будівельних робіт', label: 'Будівельні роботи',
    lede: 'Для будівельника: фундамент, кладка, покрівля, фасад — кошторис з позицій каталогу, клієнт підписує з телефона.',
    bundle: 'Коробка будинку з газоблоку',
    calculators: [
      { href: '/kalkulyator-betonu', label: 'Калькулятор бетону' },
      { href: '/kalkulyator-gazobloku', label: 'Калькулятор газоблоку' },
    ],
  },
  {
    trade: 'DOORS_WINDOWS', slug: 'dveri-vikna', works: 'робіт з монтажу дверей і вікон', label: 'Двері та вікна',
    lede: 'Для монтажника дверей і вікон: монтаж, демонтаж, відкоси — кошторис з позицій каталогу, клієнт підписує з телефона.',
    bundle: null,
    calculators: [],
  },
  {
    trade: 'CLIMATE', slug: 'klimat', works: 'робіт з кондиціонування і вентиляції', label: 'Клімат',
    lede: 'Для монтажника кондиціонерів і вентиляції — кошторис з позицій каталогу, клієнт підписує з телефона.',
    bundle: null,
    calculators: [],
  },
  {
    trade: 'METAL', slug: 'metalokonstruktsii', works: 'робіт з металоконструкцій', label: 'Металоконструкції',
    lede: 'Для зварювальника: паркани, ворота, навіси, сходи, каркаси — кошторис з позицій каталогу, клієнт підписує з телефона.',
    bundle: 'Паркан з відкатними воротами і хвірткою',
    calculators: [],
  },
];

/** How many library positions a page's table shows. */
export const TABLE_SIZE = 20;

export interface TradePosition {
  category: string | null;
  name: string;
  unit: string;
}

/** Categories every trade shares (debris, a day of work) — they say nothing about THIS trade. */
const SERVICE_CATEGORIES = new Set(['Організаційні послуги', 'Інше']);
/** Shared rows some trades file under their own category: debris and the final clean-up. */
const SHARED_WORK = /сміття|Прибирання приміщення|^Обсяг замовлення/;

/**
 * A row worth showing as this trade's work: not a shared service row, not a «%» surcharge (it has no figure of
 * its own), not a time-based fallback («День роботи…», «Година роботи…»), and short enough to read in a table.
 */
export function isTradeWork(p: TradePosition): boolean {
  return !SERVICE_CATEGORIES.has(p.category ?? '') && !SHARED_WORK.test(p.name)
    && p.unit !== 'PERCENT' && p.unit !== 'HOUR' && p.unit !== 'DAY'
    && p.name.length <= 70;
}

/**
 * The table's rows from the trade's library, in the library's own order: round-robin across categories, so a
 * page shows the breadth of the trade (demolition, preparation, finishing…) rather than one category's first 20.
 */
export function pickPositions(positions: TradePosition[], size = TABLE_SIZE): TradePosition[] {
  const byCategory = new Map<string, TradePosition[]>();
  for (const p of positions.filter(isTradeWork)) {
    const key = p.category ?? '';
    const queue = byCategory.get(key) ?? [];
    queue.push(p);
    byCategory.set(key, queue);
  }
  const queues = [...byCategory.values()];
  const out: TradePosition[] = [];
  while (out.length < size && queues.some((q) => q.length > 0)) {
    for (const q of queues) {
      const next = q.shift();
      if (next) out.push(next);
      if (out.length >= size) break;
    }
  }
  return out;
}

const UNIT: Record<string, string> = {
  M2: 'м²', M3: 'м³', M: 'м', LINEAR_METER: 'м.п.', PIECE: 'шт', POINT: 'точка', SET: 'компл.', KG: 'кг',
  HOUR: 'год', DAY: 'день', PERCENT: '%', T: 'т', KM: 'км', FLOOR: 'поверх', LITRE: 'л',
};

export function unitLabel(unit: string): string {
  return UNIT[unit] ?? unit;
}
