// Writes src/seo/sample-docs.json — what the backend renders the two sample PDFs from.
//
//   npm run samples:json
//
// Then, in majstr-backend: copy the file to src/test/resources/sample-docs.json and run
//   ./gradlew test --tests '*SamplePdfsIntegrationTest' -Dsamples.out=<majstr-pwa>/public/zrazok
// samplePdf.test.ts fails while the JSON or the PDFs lag behind the pages.

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleDocsJson } from '../src/seo/sampleDocs.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'src', 'seo', 'sample-docs.json');
writeFileSync(file, sampleDocsJson());
console.log(`wrote ${path.relative(root, file)}`);
