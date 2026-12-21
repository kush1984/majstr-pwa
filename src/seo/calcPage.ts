import './seo.css';
import { config } from '@/lib/config.ts';
import { parseDecimal } from '@/lib/parseDecimal.ts';
import { captureFirstTouch, captureRefFromUrl, captureUtmFromUrl } from '@/lib/referral.ts';
import { trackPage } from '@/lib/visit.ts';
import { installMasterTopLine } from './masterLine.ts';
import { saveCarry } from '@/lib/calcCarry.ts';
import { sendVisit } from '@/lib/visit.ts';
import { sharedCalc, shareUrl } from './calcShare.ts';
import { installStickyCta } from './stickyCta.ts';
import { LAYOUT_ALLOWANCE, layoutSummary, type LayoutSummary } from './layoutBridge.ts';

/**
 * The static calculator pages (kalkulyator-plytky / -gipsokartonu / -shtukaturky / -styazhky / -betonu /
 * -gazobloku .html):
 * the form is already in the HTML for bots and humans alike; this only reads it, asks
 * `POST /api/public/materials/calc` — the app's own arithmetic — and prints the answer with the
 * same explanation the app's «Показати розрахунок» gives. No framework, no analytics SDK: the page
 * has to paint instantly, and an anonymous visitor has no analytics consent to give.
 */

interface SourceLine {
  name: string | null;
  ownNorm: boolean;
  unit: string;
  quantity: number;
  qtyPerUnit: number;
  basis: string;
  param: number | null;
  amount: number;
}

interface MaterialLine {
  name: string;
  unit: string;
  baseQuantity: number;
  quantity: number;
  wastePercent: number;
  packageSize: number | null;
  packageName: string | null;
  packages: number | null;
  boxSize: number | null;
  boxes: number | null;
  sources: SourceLine[];
}

interface CalcResponse {
  materials: MaterialLine[];
  wastePercent: number | null;
  missing: string[];
  /** The concrete and block pages: what the sizes came to, and the blocks in pieces. */
  geometry?: { area: number | null; volume: number | null; blocks: number | null } | null;
}

const UNIT: Record<string, string> = {
  KG: 'кг', M2: 'м²', LINEAR_METER: 'м.п.', PIECE: 'шт', LITRE: 'л', M3: 'м³',
};
const PACKAGE_GENITIVE: Record<string, string> = {
  мішок: 'мішків', пачка: 'пачок', каністра: 'каністр', лист: 'листів', упаковка: 'упаковок',
  відро: 'відер', рулон: 'рулонів', плитка: 'плиток',
};
const number = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 3 });

const form = document.querySelector<HTMLFormElement>('#calc');
const result = document.querySelector<HTMLElement>('#result');
const errorBox = form?.querySelector<HTMLElement>('.seo-error') ?? null;
const calculator = document.body.dataset.calculator as
  'TILE' | 'DRYWALL' | 'PLASTER' | 'SCREED' | 'CONCRETE' | 'GAS_BLOCK' | undefined;
/** The concrete and block pages ask sizes, not an area, and send them inside `concrete` / `masonry`. */
const bySizes = calculator === 'CONCRETE' || calculator === 'GAS_BLOCK';
/** Plaster and screed norms are per mm of layer, as the bag prints them; the tile adhesive's is per m². */
const perMm = calculator === 'PLASTER' || calculator === 'SCREED';
const OWN_NORM_UNIT = perMm ? 'кг/м² на 1 мм' : 'кг/м²';

/** The visitor's own main-material norm: what he typed, what was applied, and why it was refused. */
let ownNormDraft = '';
let ownNorm: number | null = null;
let ownNormError: string | null = null;
let focusOwnNorm = false;
let lastResponse: CalcResponse | null = null;
/** What the last answered «Порахувати» sent — carried into sign-up and into a shared link. */
let lastInputs: Record<string, unknown> | null = null;
/** The layout the last «Порахувати» counted the tile by; null = by area. */
let lastLayout: LayoutSummary | null = null;

function text(tag: string, content: string, className?: string): HTMLElement {
  const el = document.createElement(tag);
  el.textContent = content;
  if (className) el.className = className;
  return el;
}

function unit(u: string): string {
  return UNIT[u] ?? u;
}

/** A figure the visitor typed: comma or dot, spaces allowed — the app's own parser. Null when blank or not a number. */
function figure(name: string): number | null {
  const raw = (form?.elements.namedItem(name) as HTMLInputElement | null)?.value.trim() ?? '';
  if (raw === '') return null;
  const value = parseDecimal(raw);
  return Number.isFinite(value) && value > 0 ? value : Number.NaN;
}

function checked(name: string): string | null {
  return form?.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value ?? null;
}

/**
 * Only the questions that apply to the chosen job are on screen (perimeter → ceiling, layers →
 * partition), and the area is named for it — a partition's is ONE face. `data-for` lists the jobs.
 */
function syncDrywallFields(): void {
  if (calculator !== 'DRYWALL' || !form) return;
  const work = checked('work');
  form.querySelectorAll<HTMLElement>('[data-for]').forEach((el) => {
    el.hidden = work == null || !(el.dataset.for ?? '').split(' ').includes(work);
  });
}

/**
 * `data-show="plaster:GYPSUM"` — shown only while that radio holds one of the listed values (the
 * machine method is gypsum-only, mesh and film are cement-screed-only, the thickness hint follows
 * the screed kind). The server refuses those combinations anyway; this keeps them off screen.
 * The whole page, not just the form: the tile's «Як ми рахуємо» explains the way it counts now.
 */
function syncShownFields(): void {
  document.querySelectorAll<HTMLElement>('[data-show]').forEach((el) => {
    const [name, values = ''] = (el.dataset.show ?? '').split(':');
    // A radio's pick, or a list's (the block page's «Інший» thickness and block size).
    const list = form?.elements.namedItem(name);
    const value = list instanceof HTMLSelectElement ? list.value : checked(name);
    el.hidden = value == null || !values.split(' ').includes(value);
  });
}

/** The tile page asks how to count: «За площею + запас» or «По розкладці на стінах». */
function byLayout(): boolean {
  return calculator === 'TILE' && checked('mode') === 'LAYOUT';
}

/**
 * The allowance the answer is counted with. By layout the tile's cuts are in the rows, so the visitor
 * picks nothing: the adhesive, grout and primer take ours, the same one the layout's by-area comparison uses.
 */
function allowance(): number {
  return byLayout() ? LAYOUT_ALLOWANCE : Number(checked('wastePercent') ?? 10);
}

/**
 * Under every answer, to the master among the visitors: the figure he just got is one line of an estimate
 * his client signs from a phone. The plan and its price are said here, not behind the door.
 */
function masterCta(): HTMLElement {
  const box = document.createElement('div');
  box.className = 'seo-master-cta';
  box.dataset.cta = '';
  const lead = text('p', ' Після реєстрації цей розрахунок стане обʼєктом з кошторисом — клієнт отримає посилання й підпише з телефона.');
  lead.prepend(text('b', 'Ви майстер?'));
  const cta = document.createElement('a');
  cta.href = '/register';
  cta.dataset.track = 'calc:carry';
  cta.dataset.carry = '';
  cta.className = 'seo-cta-button';
  cta.textContent = 'Зробити кошторис для клієнта →';
  const share = document.createElement('button');
  share.type = 'button';
  share.className = 'seo-share-button';
  share.dataset.track = 'calc:share';
  share.textContent = 'Надіслати розрахунок';
  share.addEventListener('click', () => void shareResult(share));
  box.append(lead, cta, text('p', "Безкоштовно: 2 об'єкти, без картки.", 'seo-small'), share);
  return box;
}

/**
 * «Надіслати розрахунок»: the phone's own share sheet (Viber, Telegram…), else the link copied. The link
 * reopens this page on the same result (calcShare.ts) — no personal data in it.
 */
async function shareResult(button: HTMLButtonElement): Promise<void> {
  if (!lastInputs) return;
  const url = shareUrl(window.location.origin, window.location.pathname, lastInputs);
  try {
    if (typeof navigator.share === 'function') {
      await navigator.share({ title: document.title, text: 'Розрахунок матеріалів', url });
      return;
    }
    await navigator.clipboard.writeText(url);
    button.textContent = 'Посилання скопійовано ✓';
  } catch {
    // Cancelled share sheet, or no clipboard access: nothing to say.
  }
}

/** A tap on «Зробити кошторис для клієнта» (here or on the bar): the calculation goes with him into sign-up. */
document.addEventListener('click', (event) => {
  const link = (event.target as Element | null)?.closest?.('[data-carry]');
  if (!link || !lastInputs || !calculator) return;
  saveCarry(calculator, lastInputs);
  if (link.closest('[data-sticky-cta]')) sendVisit('CLICK', window.location.pathname, { target: 'calc:carry' });
});

function showError(message: string): void {
  if (!errorBox) return;
  errorBox.textContent = message;
  errorBox.hidden = false;
}

/** A size the page cannot count without: its figure, or null after saying what to type. */
function need(name: string, message: string): number | null {
  const v = figure(name);
  if (v == null || Number.isNaN(v)) {
    showError(message);
    return null;
  }
  return v;
}

/** A pick from a list with «Інший» beside it: the listed figure, or the one typed in `<name>Other`. */
function picked(name: string, message: string): number | null {
  const value = (form?.elements.namedItem(name) as HTMLSelectElement | null)?.value ?? '';
  return value === 'OTHER' ? need(`${name}Other`, message) : Number(value);
}

function concreteInputs(): Record<string, unknown> | null {
  const foundation = checked('foundation') ?? 'STRIP';
  const concrete: Record<string, unknown> = { foundation, mix: checked('mix') ?? 'READY' };
  if (foundation === 'POSTS') {
    const count = need('postCount', 'Скільки стовпчиків — ціле число, наприклад 12.');
    if (count == null) return null;
    if (!Number.isInteger(count)) {
      showError('Скільки стовпчиків — ціле число, наприклад 12.');
      return null;
    }
    const size = need('postSizeMm', 'Діаметр або сторона стовпчика — у міліметрах, наприклад 200.');
    if (size == null) return null;
    const depth = need('heightM', 'Глибина стовпчика — у метрах, наприклад 1,5.');
    if (depth == null) return null;
    Object.assign(concrete, { postCount: count, postSizeMm: size, heightM: depth, postSection: checked('postSection') ?? 'ROUND' });
  } else {
    const strip = foundation === 'STRIP';
    const length = need('lengthM', strip ? 'Довжина стрічки — у метрах, наприклад 30.' : 'Довжина плити — у метрах, наприклад 6.');
    if (length == null) return null;
    const width = need('widthM', strip ? 'Ширина стрічки — у метрах, наприклад 0,4.' : 'Ширина плити — у метрах, наприклад 4.');
    if (width == null) return null;
    const height = need('heightM', strip ? 'Висота стрічки — у метрах, наприклад 0,8.' : 'Товщина плити — у метрах, наприклад 0,2.');
    if (height == null) return null;
    Object.assign(concrete, { lengthM: length, widthM: width, heightM: height });
  }
  return { wastePercent: allowance(), concrete };
}

function blockInputs(): Record<string, unknown> | null {
  const length = need('lengthM', 'Довжина стін — у метрах, наприклад 36.');
  if (length == null) return null;
  const height = need('heightM', 'Висота стін — у метрах, наприклад 2,8.');
  if (height == null) return null;
  const openings = figure('openingsArea');
  if (openings != null && Number.isNaN(openings)) {
    showError('Площа вікон і дверей — число в м², наприклад 8. Або залиште поле порожнім.');
    return null;
  }
  const thickness = picked('thicknessMm', 'Товщина блока — у міліметрах, наприклад 300.');
  if (thickness == null) return null;
  const size = (form?.elements.namedItem('blockSize') as HTMLSelectElement | null)?.value ?? '600x200';
  let blockLengthMm: number | null;
  let blockHeightMm: number | null;
  if (size === 'OTHER') {
    blockLengthMm = need('blockLengthMm', 'Довжина блока — у міліметрах, наприклад 600.');
    if (blockLengthMm == null) return null;
    blockHeightMm = need('blockHeightMm', 'Висота блока — у міліметрах, наприклад 200.');
    if (blockHeightMm == null) return null;
  } else {
    const [l, h] = size.split('x');
    blockLengthMm = Number(l);
    blockHeightMm = Number(h);
  }
  const masonry: Record<string, unknown> = {
    lengthM: length, heightM: height, thicknessMm: thickness, blockLengthMm, blockHeightMm,
    firstRow: form?.querySelector<HTMLInputElement>('input[name="firstRow"]')?.checked ?? false,
  };
  if (openings != null) masonry.openingsArea = openings;
  return { wastePercent: allowance(), masonry };
}

function inputs(): Record<string, unknown> | null {
  if (!form) return null;
  lastLayout = null;
  if (calculator === 'CONCRETE') return concreteInputs();
  if (calculator === 'GAS_BLOCK') return blockInputs();
  let area = figure('area');
  if (byLayout()) {
    // The layout counts the tile; the server counts what goes under it on the m² the layout covers.
    const layout = layoutSummary();
    if (layout === 'NO_SIZE') {
      showError('Мозаїку й кабанчик розкладкою не рахуємо — перемкніть на «За площею + запас».');
      return null;
    }
    if (layout === 'EMPTY') {
      showError('Впишіть розміри стіни чи підлоги — порахуємо плитку по рядах.');
      return null;
    }
    lastLayout = layout;
    area = layout.laidArea;
  }
  if (area == null || Number.isNaN(area)) {
    showError('Вкажіть площу в м² — наприклад, 12,5.');
    return null;
  }
  const out: Record<string, unknown> = { area, wastePercent: allowance() };
  if (calculator === 'TILE') {
    out.format = (form.elements.namedItem('format') as HTMLSelectElement).value;
    const joint = figure('jointMm');
    if (joint != null && Number.isNaN(joint)) {
      showError('Ширина шва — число в міліметрах, наприклад 3.');
      return null;
    }
    if (joint != null) out.jointMm = joint;
    // A layout is laid straight or offset, row by row — the diagonal is the area count's.
    out.layout = lastLayout ? 'STRAIGHT' : (checked('layout') ?? 'STRAIGHT');
    const box = figure('boxArea');
    if (box != null && Number.isNaN(box)) {
      showError('М² в коробці — число, наприклад 1,44. Або залиште поле порожнім.');
      return null;
    }
    if (box != null) out.boxArea = box;
    if (ownNorm != null) out.ownNorm = ownNorm;
  } else if (calculator === 'PLASTER' || calculator === 'SCREED') {
    const thickness = figure('thicknessMm');
    if (thickness != null && Number.isNaN(thickness)) {
      showError('Товщина — число в міліметрах, наприклад 15. Або залиште поле порожнім.');
      return null;
    }
    if (thickness != null) out.thicknessMm = thickness;
    if (calculator === 'PLASTER') {
      out.plaster = checked('plaster');
      if (out.plaster === 'GYPSUM') out.method = checked('method') ?? 'MANUAL';
    } else {
      out.screed = checked('screed');
      if (out.screed === 'CEMENT') {
        out.withMesh = form.querySelector<HTMLInputElement>('input[name="withMesh"]')?.checked ?? false;
        out.withFilm = form.querySelector<HTMLInputElement>('input[name="withFilm"]')?.checked ?? false;
      }
      const perimeter = figure('perimeter');
      if (perimeter != null && Number.isNaN(perimeter)) {
        showError('Периметр — число в метрах, наприклад 16. Або залиште поле порожнім.');
        return null;
      }
      if (perimeter != null) out.perimeter = perimeter;
    }
    if (ownNorm != null) out.ownNorm = ownNorm;
  } else {
    const work = checked('work');
    out.work = work;
    if (work === 'CEILING') {
      const perimeter = figure('perimeter');
      if (perimeter == null || Number.isNaN(perimeter)) {
        showError('Для стелі потрібен периметр кімнати в метрах — по ньому йде профіль UD.');
        return null;
      }
      out.perimeter = perimeter;
    }
    if (work === 'PARTITION') out.layers = Number(checked('layers') ?? 1);
  }
  return out;
}

function packagesText(m: MaterialLine): string {
  const amount = `${number.format(m.quantity)} ${unit(m.unit)}`;
  if (m.packages == null || m.packageName == null) return amount;
  return `${PACKAGE_GENITIVE[m.packageName] ?? m.packageName}: ${m.packages} (${amount})`;
}

/** «Демонтаж…: 12 м² × 5,2 = 62,4 кг» — the app's arithmetic line, one per position. */
function sourceText(s: SourceLine, m: MaterialLine): string {
  const label = s.name ?? 'Периметр';
  const base = `${number.format(s.quantity)} ${unit(s.unit)}`;
  const param = s.param != null ? ` × ${number.format(s.param)}` : '';
  return `${label}: ${base}${param} × ${number.format(s.qtyPerUnit)} = ${number.format(s.amount)} ${unit(m.unit)}`;
}

function explanation(m: MaterialLine): HTMLElement {
  const how = document.createElement('details');
  how.append(text('summary', 'Показати розрахунок'));
  for (const s of m.sources) how.append(text('p', sourceText(s, m)));
  // Sold without a package (ready-mix, blocks, sand) it is rounded up to a whole unit — say which.
  const rounding = m.packageSize == null ? `до цілих ${unit(m.unit)}` : 'до цілих упаковок';
  how.append(text('p', `Разом ${number.format(m.baseQuantity)} ${unit(m.unit)} + запас ${number.format(m.wastePercent)} %, округлено вгору ${rounding}.`));
  return how;
}

/**
 * The material an own norm replaces: the tile adhesive (C1 or C2 by format), or the plaster / screed
 * mix — the one line bought by the THICKNESS, whatever the server calls it.
 */
function isMainMaterial(m: MaterialLine): boolean {
  if (calculator === 'TILE') return m.name.startsWith('Клей');
  return perMm && m.sources.some((s) => s.basis === 'THICKNESS');
}

function materialList(materials: MaterialLine[]): HTMLElement {
  const list = document.createElement('ul');
  list.className = 'seo-materials';
  for (const m of materials) {
    const li = document.createElement('li');
    const row = document.createElement('div');
    row.className = 'seo-material-row';
    row.append(text('span', m.name), text('b', packagesText(m)));
    li.append(row);
    const own = m.sources.length > 0 && m.sources.every((s) => s.ownNorm);
    if (own) li.append(text('p', `За вашою нормою ${number.format(m.sources[0].qtyPerUnit)} ${OWN_NORM_UNIT}`, 'seo-own-note'));
    li.append(explanation(m));
    if (isMainMaterial(m)) li.append(ownNormBlock(m, own));
    list.append(li);
  }
  return list;
}

/**
 * «Своя норма з упаковки»: one optional figure, in the unit our own norm is written in, sent as
 * `ownNorm` — the server applies it exactly as a master's own norm. Empty = ours again.
 */
function ownNormBlock(m: MaterialLine, own: boolean): HTMLElement {
  const block = document.createElement('details');
  block.className = 'seo-own-norm';
  block.open = own || ownNormError != null;
  block.append(text('summary', perMm ? 'Своя норма з мішка' : 'Своя норма з упаковки'));
  const label = document.createElement('label');
  label.append(perMm ? `Витрата з мішка, ${OWN_NORM_UNIT}` : 'Клей з упаковки, кг/м²');
  const input = document.createElement('input');
  input.name = 'ownNorm';
  input.inputMode = 'decimal';
  input.autocomplete = 'off';
  input.value = ownNormDraft;
  input.placeholder = own ? '' : number.format(m.sources[0]?.qtyPerUnit ?? 0);
  label.append(input);
  block.append(label);
  const ours = number.format(m.sources[0]?.qtyPerUnit ?? 0);
  block.append(text('small', own
    ? 'Порожнє поле — повернемо нашу норму.'
    : perMm
      ? `Наша норма — ${ours} ${OWN_NORM_UNIT}. На мішку часто пишуть «${calculator === 'SCREED' ? '18–20' : '8–9'} кг/м² при шарі 10 мм»: поділіть на 10.`
      : `Наша норма для цього формату — ${ours} кг/м². Пишіть так, як на мішку: кг на 1 м².`));
  if (ownNormError) block.append(text('p', ownNormError, 'seo-error'));
  const apply = document.createElement('button');
  apply.type = 'button';
  apply.textContent = 'Перерахувати';
  apply.addEventListener('click', () => {
    ownNormDraft = input.value.trim();
    ownNormError = null;
    if (ownNormDraft === '') {
      ownNorm = null;
    } else {
      const value = parseDecimal(ownNormDraft);
      if (!Number.isFinite(value) || value <= 0) {
        ownNormError = perMm
          ? `Норма — число в ${OWN_NORM_UNIT}, наприклад ${calculator === 'SCREED' ? '1,9' : '0,9'}.`
          : 'Норма — число в кг/м², наприклад 1,6.';
        if (lastResponse) render(lastResponse, false);
        return;
      }
      ownNorm = value;
    }
    focusOwnNorm = true;
    form?.requestSubmit();
  });
  block.append(apply);
  return block;
}

/** The tile itself: the area with the allowance, the pieces, and the boxes when the box was given. */
function tileBlock(m: MaterialLine): HTMLElement {
  const block = document.createElement('div');
  block.className = 'seo-tile';
  block.append(text('h3', m.name));
  const facts = document.createElement('dl');
  const fact = (label: string, value: string) => facts.append(text('dt', label), text('dd', value));
  fact('Площа з запасом', `${number.format(m.quantity)} м²`);
  if (m.packages != null) fact('Плиток', `${m.packages} шт`);
  if (m.boxes != null && m.boxSize != null) fact('Коробок', `${m.boxes} (по ${number.format(m.boxSize)} м²)`);
  block.append(facts, explanation(m));
  return block;
}

/**
 * The tile by the layout: the pieces the rows take, the breakage spare in them, the m² laid, the boxes.
 * Same block, same «Показати розрахунок», as by area — only the figures come from the layout.
 */
function layoutTileBlock(m: MaterialLine, layout: LayoutSummary): HTMLElement {
  const block = document.createElement('div');
  block.className = 'seo-tile';
  block.append(text('h3', m.name));
  const facts = document.createElement('dl');
  const fact = (label: string, value: string) => facts.append(text('dt', label), text('dd', value));
  fact('Розкладено', `${number.format(layout.laidArea)} м²`);
  fact('Плиток', layout.buyMin === layout.buyMax ? `${layout.buyMax} шт` : `${layout.buyMin}–${layout.buyMax} шт`);
  const box = figure('boxArea');
  if (box != null && !Number.isNaN(box)) {
    fact('Коробок', `${Math.ceil((layout.buyMax * layout.tileArea) / box - 1e-9)} (по ${number.format(box)} м²)`);
  }
  block.append(facts);
  const how = document.createElement('details');
  how.append(text('summary', 'Показати розрахунок'));
  how.append(text('p', `По рядах: цілих ${layout.full}, на підрізку ${layout.cut}.`));
  how.append(text('p', `Менше — якщо обрізки підуть у справу, більше — якщо кожна підрізка з нової плитки. Уже з запасом +${layout.spare} на бій і ремонт.`));
  how.append(text('p', layout.byArea < layout.buyMin
    ? `За площею з запасом ${LAYOUT_ALLOWANCE} % вийшло б ${layout.byArea} шт — забракло б щонайменше ${layout.buyMin - layout.byArea}.`
    : `За площею з запасом ${LAYOUT_ALLOWANCE} % вийшло б ${layout.byArea} шт.`));
  block.append(how);
  return block;
}

/** The block the visitor picked, as he picked it — «600×200×300 мм». */
function blockLabel(): string {
  const masonry = lastInputs?.masonry as Record<string, number> | undefined;
  if (!masonry) return '';
  return `${masonry.blockLengthMm}×${masonry.blockHeightMm}×${masonry.thicknessMm} мм`;
}

/**
 * What the sizes came to, before what to buy: the concrete's m³, or the walls' m² and m³ and the blocks in
 * pieces (from the norm's m³ with the allowance — the m³ line below is rounded up to a whole one for buying).
 * Under it, what this page does not count, said plainly (owner, 2026-12-21).
 */
function geometryBlock(res: CalcResponse): HTMLElement | null {
  const g = res.geometry;
  if (!g) return null;
  const block = document.createElement('div');
  block.className = 'seo-tile';
  const facts = document.createElement('dl');
  const fact = (label: string, value: string) => facts.append(text('dt', label), text('dd', value));
  if (calculator === 'CONCRETE') {
    block.append(text('h3', 'Бетон'));
    if (g.volume != null) fact('Обʼєм за розмірами', `${number.format(g.volume)} м³`);
  } else {
    block.append(text('h3', 'Кладка'));
    if (g.area != null) fact('Площа стін без прорізів', `${number.format(g.area)} м²`);
    if (g.volume != null) fact('Обʼєм кладки', `${number.format(g.volume)} м³`);
    const blockLine = res.materials.find((m) => m.name.startsWith('Блок'));
    if (g.blocks != null) {
      fact(`Блоків ${blockLabel()}`, `${g.blocks} шт${blockLine ? ` (з запасом ${number.format(blockLine.wastePercent)} %)` : ''}`);
    }
  }
  block.append(facts);
  block.append(text('p', calculator === 'CONCRETE'
    ? 'Арматура — за проєктом фундаменту, цей калькулятор її не рахує.'
    : 'Армування кладки — за проєктом або інструкцією виробника блоків; тут не рахується.', 'seo-small'));
  return block;
}

function render(res: CalcResponse, scroll = true): void {
  if (!result) return;
  result.replaceChildren();
  result.append(text('h2', 'Що купити'));
  const sizes = geometryBlock(res);
  if (sizes) result.append(sizes);
  if (res.materials.length === 0) {
    result.append(text('p', 'Для цього варіанта ми не знаємо норм — порахуйте в застосунку за позиціями кошторису.'));
  }
  // On the tile page the one line sold by the m² is the tile; everything else is what goes under it.
  const tiles = calculator === 'TILE' ? res.materials.filter((m) => m.unit === 'M2') : [];
  // The mix is what the visitor came for — first, whatever order the server listed it in.
  const rest = res.materials.filter((m) => !tiles.includes(m))
    .sort((a, b) => Number(perMm && isMainMaterial(b)) - Number(perMm && isMainMaterial(a)));
  for (const tile of tiles) result.append(lastLayout ? layoutTileBlock(tile, lastLayout) : tileBlock(tile));
  if (tiles.length > 0 && !lastLayout && document.querySelector('#layout-section')) {
    // The same form counts row by row too; the area figure is the quick one, and says so.
    const more = text('p', 'Це за площею з запасом. Скільки піде на ваші стіни з підрізкою — ', 'seo-small');
    const link = document.createElement('a');
    link.href = '#layout-section';
    link.textContent = 'перемкніть на розкладку';
    link.addEventListener('click', () => chooseLayout());
    more.append(link, document.createTextNode('.'));
    result.append(more);
  }
  if (tiles.length > 0 && rest.length > 0) result.append(text('h3', 'Клей, затирка, ґрунт'));
  if (rest.length > 0) result.append(materialList(rest));
  if (res.materials.some((m) => m.name.startsWith('Профіль'))) {
    result.append(text('p', 'Профіль продають по 3–4 м. Скільки штук купити, залежить від висоти стелі й розмірів кімнати — у застосунку це видно в списку покупок.', 'seo-small'));
  }
  result.append(masterCta());
  result.hidden = false;
  if (focusOwnNorm) {
    focusOwnNorm = false;
    result.querySelector('.seo-own-norm')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } else if (scroll) {
    result.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

async function submit(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  // Only a recount from «Своя норма» blames a refusal on the norm; the form's own errors stay on the form.
  const fromOwnNorm = focusOwnNorm;
  if (errorBox) errorBox.hidden = true;
  const body = inputs();
  if (!body || !calculator) return;
  const button = form?.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (button) button.disabled = true;
  try {
    const res = await fetch(`${config.apiBaseUrl}/api/public/materials/calc`, {
      method: 'POST',
      // The page is Ukrainian whatever the browser's language — its error texts must be too.
      headers: { 'Content-Type': 'application/json', 'Accept-Language': 'uk' },
      body: JSON.stringify({ calculator, inputs: body }),
    });
    if (res.status === 429) {
      showError('Забагато розрахунків за хвилину. Спробуйте трохи пізніше.');
      return;
    }
    if (!res.ok) {
      const problem = (await res.json().catch(() => null)) as { message?: string } | null;
      const message = problem?.message ?? 'Не вдалося порахувати. Перевірте числа й спробуйте ще раз.';
      if (fromOwnNorm && body.ownNorm != null && lastResponse) {
        // Refused for his own norm (out of range): say so where he typed it, keep the last answer.
        ownNorm = null;
        ownNormError = message;
        render(lastResponse, false);
        return;
      }
      showError(message);
      return;
    }
    ownNormError = null;
    lastInputs = body;
    lastResponse = (await res.json()) as CalcResponse;
    render(lastResponse);
  } catch {
    // A failed fetch is not always the visitor's internet: the server may be down or redeploying.
    showError(
      navigator.onLine
        ? 'Сервіс тимчасово недоступний. Спробуйте за хвилину.'
        : 'Немає з\'єднання. Перевірте інтернет і спробуйте ще раз.',
    );
  } finally {
    if (button) button.disabled = false;
  }
}

// First-touch attribution, as main.tsx does — this page is a separate document and the usual first
// page of a search visitor, so without it the CTA to /register would carry no source at all.
captureRefFromUrl(window.location.search);
captureUtmFromUrl(window.location.search);
captureFirstTouch(document.referrer, window.location.pathname, window.location.hostname);
trackPage(window.location.pathname);

/**
 * The query string fills the form: `?area=34.1&perimeter=14` handed on by the wall-area page's result
 * (fills only an empty field), or a whole shared calculation (calcShare.ts) — with `go=1` it is counted at
 * once, so the link opens on the result. Every value was checked by `sharedCalc`; a field the page does
 * not have is skipped.
 */
function prefillFromUrl(search: string): void {
  if (!form) return;
  const shared = sharedCalc(search);
  for (const [name, value] of Object.entries(shared.numbers)) {
    if (name === 'ownNorm') {
      ownNorm = value;
      ownNormDraft = String(value).replace('.', ',');
      continue;
    }
    const field = form.elements.namedItem(name);
    if (field instanceof HTMLInputElement && field.type !== 'radio') {
      if (field.value === '' || shared.go) field.value = String(value).replace('.', ',');
    } else {
      form.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`)?.click();
    }
  }
  for (const [name, value] of Object.entries(shared.words)) {
    const field = form.elements.namedItem(name);
    if (field instanceof HTMLSelectElement) field.value = value;
    else form.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`)?.click();
  }
  for (const name of Object.keys(shared.flags)) {
    const box = form.querySelector<HTMLInputElement>(`input[name="${name}"]`);
    if (box && !box.checked) box.click();
  }
  if (calculator === 'GAS_BLOCK') pickListed(shared.numbers);
  if (shared.go && (bySizes ? Object.keys(shared.numbers).length > 0 : shared.numbers.area)) {
    syncDrywallFields();
    syncShownFields();
    form.requestSubmit();
  }
}

/**
 * A shared block calculation names its thickness and block size as figures; the form offers them as lists.
 * A listed one is picked; any other goes into «Інший» with its figure typed in.
 */
function pickListed(numbers: Partial<Record<string, number>>): void {
  const thickness = form?.elements.namedItem('thicknessMm');
  if (thickness instanceof HTMLSelectElement && numbers.thicknessMm != null) {
    const listed = [...thickness.options].some((o) => o.value === String(numbers.thicknessMm));
    thickness.value = listed ? String(numbers.thicknessMm) : 'OTHER';
    const other = form?.elements.namedItem('thicknessMmOther');
    if (!listed && other instanceof HTMLInputElement) other.value = String(numbers.thicknessMm).replace('.', ',');
  }
  const size = form?.elements.namedItem('blockSize');
  if (size instanceof HTMLSelectElement && numbers.blockLengthMm != null && numbers.blockHeightMm != null) {
    const value = `${numbers.blockLengthMm}x${numbers.blockHeightMm}`;
    size.value = [...size.options].some((o) => o.value === value) ? value : 'OTHER';
  }
  syncShownFields();
}

/** «По розкладці на стінах» — from a link on the page (`#layout-section`), as if the visitor ticked it. */
function chooseLayout(): void {
  const radio = form?.querySelector<HTMLInputElement>('input[name="mode"][value="LAYOUT"]');
  if (!radio) return;
  radio.checked = true;
  syncShownFields();
  if (result) result.hidden = true;
  // The anchor was hidden until now, so the browser's own jump to it went nowhere.
  form?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
if (window.location.hash === '#layout-section') chooseLayout();
window.addEventListener('hashchange', () => {
  if (window.location.hash === '#layout-section') chooseLayout();
});

form?.addEventListener('submit', (e) => void submit(e));
form?.addEventListener('change', (e) => {
  syncDrywallFields();
  syncShownFields();
  // Another way of counting: the answer below was for the other one.
  if ((e.target as HTMLInputElement | null)?.name === 'mode' && result) result.hidden = true;
});
syncDrywallFields();
syncShownFields();
prefillFromUrl(window.location.search);
installMasterTopLine(result);
installStickyCta();
