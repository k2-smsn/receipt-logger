// SCRUB EXPORT
// Turns workflows exported from n8n into the form kept in the repository. Only the three workflows of this project
// are kept, so other workflows on the same instance never reach the repository. Real values go back to their
// placeholders, and credential references, cached resource titles, pinned data, runtime state, and instance
// identifiers are removed.
// It runs inside the n8n container, which has Node.js but no repository dependencies, so it is plain CommonJS.
// Usage: `node scrub-export.cjs <export dir> <output dir> <sheet id> <user email> <gemini model>`.

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const WORKFLOW_FILES = {
  RcptLogMain00001: 'receipt-logger.json',
  RcptLogWeekly001: 'weekly-summary.json',
  RcptLogErrNotify: 'error-notifier.json',
};

function scrubWorkflow(workflow, values) {
  const kept = {
    id: workflow.id,
    name: workflow.name,
    nodes: workflow.nodes.map(scrubNode),
    connections: workflow.connections,
    settings: workflow.settings ?? {},
    pinData: {},
    active: false,
    tags: [],
  };
  return JSON.parse(restorePlaceholders(JSON.stringify(kept), values));
}

function scrubNode(node) {
  const copy = { ...node, parameters: scrubParameters(node.parameters ?? {}) };
  delete copy.credentials;
  return copy;
}

// When a spreadsheet or tab is picked from a list in the editor, n8n caches its title and URL next to the ID. A title
// can be personal, such as a name in the spreadsheet title, so the cached values are dropped at every depth.
const CACHED_KEYS = new Set(['cachedResultName', 'cachedResultUrl']);

function scrubParameters(value) {
  if (Array.isArray(value)) return value.map(scrubParameters);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !(value.__rl && CACHED_KEYS.has(key)))
    .map(([key, entry]) => [key, scrubParameters(entry)]));
}

// Longer values are replaced first, so a value that contains another one is never split.
function restorePlaceholders(text, values) {
  const pairs = [
    [values.sheetId, '__RECEIPTS_SHEET_ID__'],
    [values.userEmail, '__USER_EMAIL__'],
    [values.geminiModel, '__GEMINI_MODEL__'],
  ].filter(([value]) => typeof value === 'string' && value !== '').sort((a, b) => b[0].length - a[0].length);
  return pairs.reduce((result, [value, placeholder]) => result.split(value).join(placeholder), text);
}

function scrubExportDir(exportDir, outputDir, values) {
  fs.mkdirSync(outputDir, { recursive: true });
  const written = [];
  for (const file of fs.readdirSync(exportDir).filter((name) => name.endsWith('.json'))) {
    const workflow = JSON.parse(fs.readFileSync(path.join(exportDir, file), 'utf8'));
    const target = WORKFLOW_FILES[workflow.id];
    if (!target) continue;
    fs.writeFileSync(path.join(outputDir, target), `${JSON.stringify(scrubWorkflow(workflow, values), null, 2)}\n`);
    written.push(target);
  }
  return written;
}

function main(args) {
  const [exportDir, outputDir, sheetId, userEmail, geminiModel] = args;
  const written = scrubExportDir(exportDir, outputDir, { sheetId, userEmail, geminiModel });
  const missing = Object.values(WORKFLOW_FILES).filter((name) => !written.includes(name));
  if (missing.length > 0) {
    console.error(`scrub-export: not found in n8n: ${missing.join(', ')}`);
    process.exitCode = 1;
  }
  console.log(written.join('\n'));
}

module.exports = { scrubWorkflow, restorePlaceholders, WORKFLOW_FILES };

if (require.main === module) main(process.argv.slice(2));
