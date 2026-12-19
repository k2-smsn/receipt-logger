// SHELL SCRIPTS
// Runs the shell helpers in throwaway folders. Secret-like values are assembled at run time, so this file never
// holds one and never trips the secret scan itself. Skipped when bash is not available.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ROOT } from '../scripts/lib/code-nodes.mjs';

const hasBash = spawnSync('bash', ['-c', 'exit 0']).status === 0;
const bashPath = (file) => file.replaceAll('\\', '/');

function withTempDir(run) {
  const dir = mkdtempSync(path.join(tmpdir(), 'receipt-logger-test-'));
  try {
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function bash(script, cwd) {
  return spawnSync('bash', ['-c', script], { cwd, encoding: 'utf8' });
}

function scanRepo(files) {
  return withTempDir((dir) => {
    bash('git init -q && git config core.autocrlf false', dir);
    for (const [name, content] of Object.entries(files)) writeFileSync(path.join(dir, name), content);
    bash('git add -A', dir);
    return bash(`bash "${bashPath(path.join(ROOT, 'scripts', 'check-secrets.sh'))}" --staged`, dir);
  });
}

test('check-secrets reports each kind of secret without printing it', { skip: !hasBash }, () => {
  const apiKey = ['AI', 'za', 'B'.repeat(35)].join('');
  const clientSecret = ['GOC', 'SPX-', 'c'.repeat(28)].join('');
  const result = scanRepo({
    'a.txt': `key ${apiKey}\n`,
    'b.txt': `secret ${clientSecret}\n`,
    'c.txt': ['N8N_ENCRYPTION', '_KEY=', 'd'.repeat(64), '\n'].join(''),
    'd.txt': ['contact ', 'person', '@', 'gmail.com', '\n'].join(''),
    'e.txt': ['-----BEGIN ', 'PRIVATE KEY-----', '\n'].join(''),
  });
  assert.equal(result.status, 1);
  for (const label of ['Google API key', 'Google OAuth client secret', 'n8n encryption key', 'email address outside example domains', 'private key block']) {
    assert.match(result.stderr, new RegExp(label));
  }
  assert.ok(!result.stderr.includes(apiKey) && !result.stderr.includes(clientSecret), 'a secret was printed');
});

test('check-secrets accepts placeholders and example addresses', { skip: !hasBash }, () => {
  const result = scanRepo({
    '.env.example': 'N8N_ENCRYPTION_KEY=replace-with-a-long-random-string\nUSER_EMAIL=you@example.com\n',
    'compose.yml': 'key: ${N8N_ENCRYPTION_KEY}\nmail: billing@shop.example.org\n',
  });
  assert.equal(result.status, 0, result.stderr);
});

test('check-secrets refuses a staged .env file whatever it holds', { skip: !hasBash }, () => {
  const result = scanRepo({ '.env': 'EMPTY=\n' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /forbidden file name/);
});

const envHelpers = bashPath(path.join(ROOT, 'scripts', 'lib', 'env.sh'));

function loadEnv(envText) {
  return withTempDir((dir) => {
    writeFileSync(path.join(dir, '.env'), envText);
    return bash(`source "${envHelpers}" && load_workflow_values && printf '%s|%s|%s' "$SHEET_ID" "$USER_EMAIL" "$GEMINI_MODEL"`, dir);
  });
}

test('env.sh reads values without running them', { skip: !hasBash }, () => {
  const result = loadEnv('RECEIPTS_SHEET_ID=1AbCdEfGhIjKlMnOpQrStUvWxYz012345\r\nUSER_EMAIL="owner@example.org"\nGEMINI_MODEL=gemini-2.5-flash\n');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '1AbCdEfGhIjKlMnOpQrStUvWxYz012345|owner@example.org|gemini-2.5-flash');
});

test('env.sh rejects values that could break the JSON or the sed replacement', { skip: !hasBash }, () => {
  for (const sheetId of ['abc|def$(touch pwned)xxxxxxxxxxxx', '1AbCdEfGhIjKlMnOp"QrStUvWxYz', 'short']) {
    const result = loadEnv(`RECEIPTS_SHEET_ID=${sheetId}\nUSER_EMAIL=owner@example.org\nGEMINI_MODEL=gemini-2.5-flash\n`);
    assert.equal(result.status, 1, sheetId);
    assert.match(result.stderr, /RECEIPTS_SHEET_ID/);
  }
});

test('env.sh rejects placeholders left from .env.example', { skip: !hasBash }, () => {
  const result = loadEnv('RECEIPTS_SHEET_ID=replace-with-spreadsheet-id\nUSER_EMAIL=you@example.com\nGEMINI_MODEL=gemini-2.5-flash\n');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Set RECEIPTS_SHEET_ID/);
});

// The import and export scripts run in a copy of the repository against `tests/support/fake-docker`, so a broken
// export can never overwrite the real workflow files.
test('import fills the placeholders and export restores the committed files exactly', { skip: !hasBash }, () => {
  withTempDir((dir) => {
    const repo = path.join(dir, 'repo');
    const db = path.join(dir, 'db');
    mkdirSync(db);
    cpSync(path.join(ROOT, 'scripts'), path.join(repo, 'scripts'), { recursive: true });
    cpSync(path.join(ROOT, 'workflows'), path.join(repo, 'workflows'), { recursive: true });
    cpSync(path.join(ROOT, 'src'), path.join(repo, 'src'), { recursive: true });
    cpSync(path.join(ROOT, 'prompts'), path.join(repo, 'prompts'), { recursive: true });
    mkdirSync(path.join(repo, 'bin'));
    cpSync(path.join(ROOT, 'tests', 'support', 'fake-docker'), path.join(repo, 'bin', 'docker'));
    writeFileSync(path.join(repo, '.env'), 'RECEIPTS_SHEET_ID=1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789\nUSER_EMAIL=owner@example.org\nGEMINI_MODEL=gemini-2.5-flash\n');

    const run = (script) => spawnSync('bash', ['-c', `chmod +x bin/docker && export PATH="$(pwd)/bin:$PATH" && ${script}`], {
      cwd: repo, encoding: 'utf8', env: { ...process.env, FAKE_N8N_DB: bashPath(db) },
    });

    const imported = run('bash scripts/import-workflows.sh');
    assert.equal(imported.status, 0, imported.stderr);
    const live = readFileSync(path.join(db, 'receipt-logger.json'), 'utf8') + readFileSync(path.join(db, 'weekly-summary.json'), 'utf8');
    assert.ok(live.includes('1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789') && live.includes('owner@example.org'));
    assert.ok(!/__(RECEIPTS_SHEET_ID|USER_EMAIL|GEMINI_MODEL)__/.test(live), 'a placeholder reached n8n');

    const exported = run('bash scripts/export-workflows.sh');
    assert.equal(exported.status, 0, exported.stderr);
    for (const name of ['receipt-logger.json', 'weekly-summary.json', 'error-notifier.json']) {
      assert.equal(readFileSync(path.join(repo, 'workflows', name), 'utf8'), readFileSync(path.join(ROOT, 'workflows', name), 'utf8'), name);
    }
    assert.ok(!existsSync(path.join(repo, 'workflows', 'UnrelatedFlow001.json')), 'an unrelated workflow was exported');
  });
});
