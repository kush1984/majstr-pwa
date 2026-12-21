/**
 * «Надіслати розрахунок» on a calculator page (iteration-public-pages): a link to the SAME page that opens
 * the finished result — the form's own answers in the query string plus `go=1`, nothing else (no name, no
 * phone, no id: it is a calculation, not a person). Opening it fills the form and counts it again through
 * the public endpoint, so the figures are always today's, never a copy frozen into the link.
 */

/**
 * The inputs a link may carry — exactly the API's own field names, numbers and enum words only. The concrete
 * and block pages send their sizes inside `concrete` / `masonry`; a link spells them flat, as the form names
 * its fields (one page never has both, and `thicknessMm` is the plaster's or the block's — never both).
 */
const NUMBERS = [
  'area', 'wastePercent', 'jointMm', 'boxArea', 'ownNorm', 'perimeter', 'layers', 'thicknessMm',
  'lengthM', 'widthM', 'heightM', 'postCount', 'postSizeMm', 'openingsArea', 'blockLengthMm', 'blockHeightMm',
] as const;
const WORDS = ['format', 'layout', 'work', 'plaster', 'method', 'screed', 'foundation', 'mix', 'postSection'] as const;
const FLAGS = ['withMesh', 'withFilm', 'firstRow'] as const;
const NESTED = ['concrete', 'masonry'] as const;

export function shareUrl(origin: string, pathname: string, sent: Record<string, unknown>): string {
  const inputs: Record<string, unknown> = { ...sent };
  for (const name of NESTED) {
    const nested = sent[name];
    if (nested && typeof nested === 'object') Object.assign(inputs, nested);
  }
  const params = new URLSearchParams();
  for (const name of NUMBERS) {
    const v = inputs[name];
    if (typeof v === 'number' && Number.isFinite(v)) params.set(name, String(v));
  }
  for (const name of WORDS) {
    const v = inputs[name];
    if (typeof v === 'string' && /^[A-Z0-9_]{1,20}$/.test(v)) params.set(name, v);
  }
  for (const name of FLAGS) {
    if (inputs[name] === true) params.set(name, '1');
  }
  params.set('go', '1');
  return `${origin}${pathname}?${params.toString()}`;
}

export interface SharedCalc {
  numbers: Partial<Record<(typeof NUMBERS)[number], number>>;
  words: Partial<Record<(typeof WORDS)[number], string>>;
  flags: Partial<Record<(typeof FLAGS)[number], boolean>>;
  /** Count it at once — a shared link opens on the result. */
  go: boolean;
}

/** What a link carries, every value checked: a positive number, an enum-shaped word, a flag. */
export function sharedCalc(search: string): SharedCalc {
  const params = new URLSearchParams(search);
  const out: SharedCalc = { numbers: {}, words: {}, flags: {}, go: params.get('go') === '1' };
  for (const name of NUMBERS) {
    const v = Number(params.get(name));
    if (params.has(name) && Number.isFinite(v) && v > 0) out.numbers[name] = v;
  }
  for (const name of WORDS) {
    const v = params.get(name);
    if (v && /^[A-Z0-9_]{1,20}$/.test(v)) out.words[name] = v;
  }
  for (const name of FLAGS) {
    if (params.get(name) === '1') out.flags[name] = true;
  }
  return out;
}
