// FIXTURES
// Loads the synthetic receipt emails in `samples/fixtures/` together with their headers from
// `samples/fixtures/messages.json` and their expected extraction from `samples/expected.json`. Each fixture becomes an
// item shaped like the output of the Gmail Trigger with Simplify off, so it can run through the workflow code or be
// pinned in the n8n editor.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './code-nodes.mjs';

const FIXTURE_DIR = path.join(ROOT, 'samples', 'fixtures');
const EXPECTED_FILE = path.join(ROOT, 'samples', 'expected.json');

export function loadFixtures() {
  const messages = readJson(path.join(FIXTURE_DIR, 'messages.json'));
  const expected = readJson(EXPECTED_FILE);
  return Object.keys(messages).map((file) => ({
    file,
    triggerItem: toTriggerItem(messages[file], readFileSync(path.join(FIXTURE_DIR, file), 'utf8')),
    expected: requireExpected(expected, file),
  }));
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function requireExpected(expected, file) {
  if (!(file in expected)) throw new Error(`samples/expected.json has no entry for ${file}`);
  return expected[file];
}

// Mirrors the fields the mail parser gives the Gmail Trigger. Fields the workflow never reads are kept small.
export function toTriggerItem(message, html) {
  const sender = `${message.from.name} <${message.from.address}>`;
  return {
    id: message.id,
    threadId: message.id,
    labelIds: ['Label_receipts', 'INBOX'],
    sizeEstimate: html.length,
    headers: {
      from: `From: ${sender}`,
      to: 'To: user@example.com',
      subject: `Subject: ${message.subject}`,
      date: `Date: ${new Date(message.date).toUTCString()}`,
    },
    html,
    text: false,
    textAsHtml: false,
    subject: message.subject,
    date: message.date,
    from: { value: [{ address: message.from.address, name: message.from.name }], html: '', text: sender },
    to: { value: [{ address: 'user@example.com', name: '' }], html: '', text: 'user@example.com' },
    messageId: `<${message.id}@mail.example.com>`,
  };
}
