// MAKE PIN DATA
// Writes one JSON file per fixture to `.eval/pin-data/`, shaped like the output of the Gmail Trigger with Simplify
// off. Paste a file into the pinned output of `Gmail: New receipt` in the n8n editor to test the workflow without
// touching a real mailbox. The folder is ignored by git.
// Usage: `npm run pin-data`.

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib/code-nodes.mjs';
import { loadFixtures } from './lib/fixtures.mjs';

const OUTPUT_DIR = path.join(ROOT, '.eval', 'pin-data');

export function makePinData() {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  const fixtures = loadFixtures();
  for (const fixture of fixtures) writePinFile(fixture);
  writePinFile({ file: 'all-fixtures.html', items: fixtures.map((fixture) => fixture.triggerItem) });
  console.log(`Wrote ${fixtures.length + 1} files to .eval/pin-data/`);
}

function writePinFile(fixture) {
  const items = fixture.items ?? [fixture.triggerItem];
  const name = fixture.file.replace(/\.html$/, '.json');
  writeFileSync(path.join(OUTPUT_DIR, name), `${JSON.stringify(items, null, 2)}\n`);
}

makePinData();
