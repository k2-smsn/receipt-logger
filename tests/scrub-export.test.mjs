import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from '../scripts/lib/code-nodes.mjs';

const { scrubWorkflow, restorePlaceholders, WORKFLOW_FILES } = createRequire(import.meta.url)('../scripts/lib/scrub-export.cjs');

const values = { sheetId: '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789', userEmail: 'owner@example.org', geminiModel: 'gemini-2.5-flash' };

function liveExport() {
  const committed = JSON.parse(readFileSync(path.join(ROOT, 'workflows', 'receipt-logger.json'), 'utf8'));
  const text = JSON.stringify(committed)
    .replaceAll('__RECEIPTS_SHEET_ID__', values.sheetId)
    .replaceAll('__GEMINI_MODEL__', values.geminiModel);
  const workflow = JSON.parse(text);
  workflow.nodes[0].credentials = { gmailOAuth2: { id: 'abc123', name: 'Gmail read' } };
  return {
    ...workflow,
    active: true,
    versionId: 'b9c1f0e2-0000-4000-8000-000000000000',
    meta: { instanceId: 'f'.repeat(64) },
    staticData: { 'node:Gmail: New receipt': { lastTimeChecked: 1765000000, possibleDuplicates: ['18c2f0a1b2c3d4e5'] } },
    pinData: { 'Gmail: New receipt': [{ json: { id: 'real' } }] },
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
  };
}

test('an exported workflow scrubs back to the committed file', () => {
  const committed = JSON.parse(readFileSync(path.join(ROOT, 'workflows', 'receipt-logger.json'), 'utf8'));
  assert.deepEqual(scrubWorkflow(liveExport(), values), committed);
});

test('credentials, static data, pinned data, and instance identifiers are removed', () => {
  const text = JSON.stringify(scrubWorkflow(liveExport(), values));
  for (const leaked of ['abc123', 'instanceId', '18c2f0a1b2c3d4e5', 'versionId', 'lastTimeChecked', '"real"']) {
    assert.ok(!text.includes(leaked), `${leaked} survived the scrub`);
  }
});

test('the longer value is replaced first when one value contains another', () => {
  assert.equal(restorePlaceholders('a gemini-2.5-flash-lite b', { geminiModel: 'gemini-2.5-flash', sheetId: 'gemini-2.5-flash-lite' }), 'a __RECEIPTS_SHEET_ID__ b');
});

test('empty values are not replaced', () => {
  assert.equal(restorePlaceholders('abc', { sheetId: '', userEmail: undefined }), 'abc');
});

test('the scrub knows the ID of every committed workflow', () => {
  for (const [id, file] of Object.entries(WORKFLOW_FILES)) {
    assert.equal(JSON.parse(readFileSync(path.join(ROOT, 'workflows', file), 'utf8')).id, id);
  }
});

test('cached spreadsheet titles and URLs picked in the editor are removed', () => {
  const workflow = liveExport();
  const lookup = workflow.nodes.find((node) => node.name === 'Lookup existing');
  lookup.parameters.documentId.cachedResultName = 'Jane Doe personal finances 2026';
  lookup.parameters.documentId.cachedResultUrl = 'https://docs.google.com/spreadsheets/d/x/edit';
  lookup.parameters.sheetName.cachedResultName = 'Receipts';
  const text = JSON.stringify(scrubWorkflow(workflow, values));
  assert.ok(!text.includes('cachedResult') && !text.includes('Jane Doe'));
});
