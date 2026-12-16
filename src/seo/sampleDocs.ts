// What the two sample PDFs (/zrazok/zrazok-koshtorysu.pdf, /zrazok/zrazok-akta.pdf) are rendered from — the
// SAME data the pages print: the lines and totals of sampleEstimate.ts / sampleAct.ts, and the header facts
// the pages' HTML shows (samplePdf.test.ts holds the HTML to these). `npm run samples:json` writes it to
// src/seo/sample-docs.json; the backend renders both PDFs from that file with the app's own PDF generators
// (SamplePdfsIntegrationTest, -Dsamples.out=…) and stamps its hash into each PDF, so a page and its PDF that
// drifted apart fail the gate.

import { SAMPLE_LINES, sampleTotalKop, type SampleLine } from './sampleEstimate.ts';
import { SAMPLE_ACT_ADDITIONAL, actAdvanceKop } from './sampleAct.ts';

export const SAMPLE_CONTRACTOR = {
  name: 'Майстренко Іван Петрович',
  legalName: 'ФОП Майстренко Іван Петрович',
  taxGroup: 3,
  taxRate: 5,
};
export const SAMPLE_CLIENT = 'Іваненко Олена Миколаївна';

export const SAMPLE_ESTIMATE_META = {
  object: 'Ванна кімната: нова плитка на стіни й підлогу',
  date: '2026-10-03',
  terms: 'Передоплата 30 % на старті, решта — після підписання акта приймання робіт. Гарантія на роботи — 12 місяців.',
};

export const SAMPLE_ACT_META = {
  number: '1',
  date: '2026-10-28',
  from: '2026-10-06',
  to: '2026-10-24',
  place: 'м. Львів',
  object: 'Квартира, ванна кімната',
};

/** The footer each PDF page carries (stamped by the backend renderer) — the PDF is a way in, not a dead end. */
export const SAMPLE_PDF_FOOTER = 'Зроблено в Majstr.pro — складіть свій за 5 хвилин';

export const SAMPLE_PDF = {
  estimate: '/zrazok/zrazok-koshtorysu.pdf',
  act: '/zrazok/zrazok-akta.pdf',
};

export interface SampleDocs {
  contractor: typeof SAMPLE_CONTRACTOR;
  client: string;
  footer: string;
  estimate: typeof SAMPLE_ESTIMATE_META & { lines: SampleLine[]; totalKop: number };
  act: typeof SAMPLE_ACT_META & { lines: SampleLine[]; additional: SampleLine[]; advanceKop: number };
}

export function sampleDocs(): SampleDocs {
  return {
    contractor: SAMPLE_CONTRACTOR,
    client: SAMPLE_CLIENT,
    footer: SAMPLE_PDF_FOOTER,
    estimate: { ...SAMPLE_ESTIMATE_META, lines: SAMPLE_LINES, totalKop: sampleTotalKop() },
    act: { ...SAMPLE_ACT_META, lines: SAMPLE_LINES, additional: SAMPLE_ACT_ADDITIONAL, advanceKop: actAdvanceKop() },
  };
}

/** The file's text exactly as `samples:json` writes it (LF, 2-space indent, trailing newline). */
export function sampleDocsJson(): string {
  return `${JSON.stringify(sampleDocs(), null, 2)}\n`;
}
