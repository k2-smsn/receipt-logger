// WORKFLOW FILES
// Checks the committed workflow files: they are up to date with `src/`, their connections are sound, the error
// workflow is linked, and they carry placeholders instead of instance-specific values.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from '../scripts/lib/code-nodes.mjs';
import { buildWorkflows } from '../scripts/build-workflows.mjs';

const WORKFLOW_DIR = path.join(ROOT, 'workflows');
const ERROR_WORKFLOW_ID = 'RcptLogErrNotify';
const PLACEHOLDERS = ['__RECEIPTS_SHEET_ID__', '__USER_EMAIL__', '__GEMINI_MODEL__'];

const workflows = readdirSync(WORKFLOW_DIR)
  .filter((name) => name.endsWith('.json'))
  .map((name) => ({ name, text: readFileSync(path.join(WORKFLOW_DIR, name), 'utf8') }))
  .map((file) => ({ ...file, data: JSON.parse(file.text) }));

const byName = (name) => workflows.find((workflow) => workflow.data.name === name).data;
const nodeNames = (workflow) => workflow.nodes.map((node) => node.name);

test('the workflow files match the sources in src and prompts', () => {
  const { workflows: built, orphans } = buildWorkflows();
  assert.deepEqual(orphans, []);
  for (const workflow of built) assert.equal(workflow.current, workflow.rendered, `${workflow.file} is out of date, run npm run build`);
});

test('the three workflows exist with fixed IDs', () => {
  assert.deepEqual(workflows.map((workflow) => workflow.data.name).sort(), ['error-notifier', 'receipt-logger', 'weekly-summary']);
  assert.equal(byName('error-notifier').id, ERROR_WORKFLOW_ID);
});

test('the main workflow has the documented node chain', () => {
  assert.deepEqual(nodeNames(byName('receipt-logger')), [
    'Gmail: New receipt', 'Clean body', 'Build prompt', 'Gemini: extract', 'Parse JSON', 'Is receipt?', 'Log skipped',
    'Lookup existing', 'Check duplicates', 'Is duplicate?', 'Log duplicate', 'Normalize row', 'Append to sheet',
  ]);
});

test('every connection joins two existing nodes, and every node but the trigger has an input', () => {
  for (const { data } of workflows) {
    const names = new Set(nodeNames(data));
    const targets = new Set();
    for (const [source, outputs] of Object.entries(data.connections)) {
      assert.ok(names.has(source), `${data.name}: unknown source ${source}`);
      for (const link of outputs.main.flat()) {
        assert.ok(names.has(link.node), `${data.name}: unknown target ${link.node}`);
        targets.add(link.node);
      }
    }
    const untriggered = data.nodes.filter((node) => !/Trigger$|trigger$/.test(node.type) && !targets.has(node.name));
    assert.deepEqual(untriggered.map((node) => node.name), [], `${data.name} has nodes with no input`);
  }
});

test('IF nodes send true to output 0 and false to output 1 as documented', () => {
  const main = byName('receipt-logger').connections;
  assert.equal(main['Is receipt?'].main[0][0].node, 'Lookup existing');
  assert.equal(main['Is receipt?'].main[1][0].node, 'Log skipped');
  assert.equal(main['Is duplicate?'].main[0][0].node, 'Log duplicate');
  assert.equal(main['Is duplicate?'].main[1][0].node, 'Normalize row');
});

test('the main and weekly workflows report failures to the error notifier', () => {
  assert.equal(byName('receipt-logger').settings.errorWorkflow, ERROR_WORKFLOW_ID);
  assert.equal(byName('weekly-summary').settings.errorWorkflow, ERROR_WORKFLOW_ID);
  for (const { data } of workflows) assert.equal(data.settings.timezone, 'Asia/Manila');
});

test('instance-specific values are placeholders', () => {
  const all = workflows.map((workflow) => workflow.text).join('\n');
  for (const placeholder of PLACEHOLDERS) assert.ok(all.includes(placeholder), `${placeholder} is missing`);
});

test('no workflow carries credentials, pinned data, runtime state, or an instance ID', () => {
  for (const { data } of workflows) {
    assert.ok(data.nodes.every((node) => node.credentials === undefined), `${data.name} has credential references`);
    assert.deepEqual(data.pinData ?? {}, {}, `${data.name} has pinned data`);
    assert.equal(data.staticData ?? null, null, `${data.name} has static data`);
    assert.equal(data.meta?.instanceId, undefined, `${data.name} has an instance ID`);
    assert.equal(data.active, false, `${data.name} would import as active`);
  }
});

test('the Gemini key never goes in the URL', () => {
  const gemini = byName('receipt-logger').nodes.find((node) => node.name === 'Gemini: extract');
  assert.ok(!gemini.parameters.url.includes('key='));
  assert.equal(gemini.parameters.genericAuthType, 'httpHeaderAuth');
});

test('sent emails carry no n8n attribution footer', () => {
  for (const name of ['weekly-summary', 'error-notifier']) {
    const send = byName(name).nodes.find((node) => node.type === 'n8n-nodes-base.gmail');
    assert.equal(send.parameters.options.appendAttribution, false, name);
    assert.equal(send.parameters.options.senderName, undefined, `${name} would need a wider Gmail scope`);
  }
});

test('the sheet is written raw and read once per run', () => {
  const main = byName('receipt-logger').nodes;
  const append = main.find((node) => node.name === 'Append to sheet');
  const lookup = main.find((node) => node.name === 'Lookup existing');
  assert.equal(append.parameters.options.cellFormat, 'RAW');
  assert.equal(lookup.executeOnce, true);
  assert.equal(lookup.alwaysOutputData, true);
});

// The n8n engine runs Code node code as the body of a function. A top-level `const` placed after the first top-level
// `return` is never initialized, and any function that reads it throws at run time.
test('no Code node declares a top-level constant after its return', () => {
  for (const { data } of workflows) {
    for (const node of data.nodes.filter((entry) => entry.type === 'n8n-nodes-base.code')) {
      const lines = node.parameters.jsCode.split('\n');
      const returnLine = lines.findIndex((line) => line.startsWith('return '));
      const lateDeclaration = lines.findIndex((line, index) => index > returnLine && /^(const|let|var) /.test(line));
      assert.ok(returnLine !== -1, `${data.name} / ${node.name} has no top-level return`);
      assert.equal(lateDeclaration, -1, `${data.name} / ${node.name} declares a constant after its return`);
    }
  }
});
