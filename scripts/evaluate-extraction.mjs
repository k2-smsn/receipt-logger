// EVALUATE EXTRACTION
// Sends every fixture through the same Code nodes the workflow uses, calls Gemini for real, and compares each
// result with `samples/expected.json`. Only the synthetic fixtures are sent. The run fails when fewer than 90 percent
// of the fixtures match.
// Reads `GEMINI_API_KEY` and `GEMINI_MODEL` from the environment or from `.env`. The key goes in a request header and
// is never printed.
// Usage: `npm run evaluate`. Add `-- --save` to write the results to `.eval/results.json`, which git ignores.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { ROOT, loadNodeCode } from './lib/code-nodes.mjs';
import { runCodeNode } from './lib/run-code-node.mjs';
import { loadFixtures } from './lib/fixtures.mjs';
import { findMismatches } from './lib/extraction-match.mjs';

const WORKFLOW = 'receipt-logger';
const PASS_RATE = 0.9;
// The free tier allows about 10 requests a minute on Flash models, so requests are spaced 6.5 seconds apart.
const REQUEST_SPACING_MS = 6500;
const RATE_LIMIT_WAIT_MS = 30000;
const REQUEST_TIMEOUT_MS = 60000;
const MODEL_PATTERN = /^[a-z0-9][a-z0-9.-]{0,63}$/;

export async function evaluateExtraction(args) {
  const config = readConfig();
  const fixtures = loadFixtures();
  const results = await evaluateFixtures(fixtures, config);
  printReport(results, config.model);
  if (args.includes('--save')) saveResults(results, config.model);
  return passRate(results) >= PASS_RATE;
}

function readConfig() {
  if (existsSync(path.join(ROOT, '.env'))) process.loadEnvFile(path.join(ROOT, '.env'));
  const apiKey = process.env.GEMINI_API_KEY ?? '';
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  if (apiKey === '') throw new Error('Set GEMINI_API_KEY in the environment or in .env');
  if (!MODEL_PATTERN.test(model)) throw new Error('GEMINI_MODEL has an unexpected format');
  return { apiKey, model };
}

async function evaluateFixtures(fixtures, config) {
  const results = [];
  for (const [index, fixture] of fixtures.entries()) {
    if (index > 0) await sleep(REQUEST_SPACING_MS);
    results.push(await evaluateFixture(fixture, config));
    printProgress(results.at(-1));
  }
  return results;
}

async function evaluateFixture(fixture, config) {
  const cleaned = await runCodeNode(loadNodeCode(WORKFLOW, 'Clean body'), { items: [fixture.triggerItem] });
  const requests = await runCodeNode(loadNodeCode(WORKFLOW, 'Build prompt'), { items: cleaned });
  const reply = await callGemini(requests[0].geminiRequest, config);
  const [parsed] = await runCodeNode(loadNodeCode(WORKFLOW, 'Parse JSON'), { items: [reply], nodes: { 'Build prompt': requests } });
  const mismatches = parsed.valid ? findMismatches(fixture.expected, parsed) : ['invalid'];
  return { file: fixture.file, expected: fixture.expected, actual: parsed, mismatches };
}

async function callGemini(body, config, attempt = 1) {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${config.model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': config.apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status === 429 && attempt === 1) {
    console.log(`  rate limited, waiting ${RATE_LIMIT_WAIT_MS / 1000} seconds`);
    await sleep(RATE_LIMIT_WAIT_MS);
    return callGemini(body, config, 2);
  }
  if (!response.ok) throw new Error(`Gemini returned HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  return response.json();
}

function printProgress(result) {
  const status = result.mismatches.length === 0 ? 'pass' : `FAIL (${result.mismatches.join(', ')})`;
  console.log(`${result.file.padEnd(36)} ${status}`);
  if (result.mismatches.length > 0) console.log(`  got ${JSON.stringify(describe(result.actual))}`);
}

function describe(actual) {
  const { valid, reason, isReceipt, vendor, date, items, amount, currency, category } = actual;
  return valid ? { isReceipt, vendor, date, items, amount, currency, category } : { valid, reason };
}

function passRate(results) {
  return results.filter((result) => result.mismatches.length === 0).length / results.length;
}

function printReport(results, model) {
  const passed = results.filter((result) => result.mismatches.length === 0).length;
  console.log(`\n${passed} of ${results.length} fixtures match (${Math.round(passRate(results) * 100)} percent) with ${model}.`);
}

function saveResults(results, model) {
  const dir = path.join(ROOT, '.eval');
  mkdirSync(dir, { recursive: true });
  const report = { model, ranAt: new Date().toISOString(), passRate: passRate(results), results };
  writeFileSync(path.join(dir, 'results.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log('Saved .eval/results.json');
}

evaluateExtraction(process.argv.slice(2))
  .then((passed) => { process.exitCode = passed ? 0 : 1; })
  .catch((error) => { console.error(`evaluate: ${error.message}`); process.exitCode = 2; });
