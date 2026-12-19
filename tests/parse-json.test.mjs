import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geminiReply, runNode } from './helpers.mjs';

const receipt = {
  isReceipt: true, vendor: 'Steam', date: '2026-11-02', items: 'Hollow Lantern', amount: 499.95, currency: 'php', category: 'Games',
};

async function parse(response) {
  const [result] = await runNode('receipt-logger', 'Parse JSON', {
    items: [response],
    nodes: { 'Build prompt': [{ messageId: 'msg-1', subject: 'Your receipt' }] },
  });
  return result;
}

test('accepts a valid receipt and normalizes currency and category', async () => {
  assert.deepEqual(await parse(geminiReply(receipt)), {
    valid: true, isReceipt: true, vendor: 'Steam', date: '2026-11-02', items: 'Hollow Lantern', amount: 499.95,
    currency: 'PHP', category: 'games', messageId: 'msg-1', subject: 'Your receipt',
  });
});

test('strips code fences around the JSON', async () => {
  assert.equal((await parse(geminiReply(`\`\`\`json\n${JSON.stringify(receipt)}\n\`\`\``))).valid, true);
});

test('nulls every field of a non-receipt', async () => {
  const result = await parse(geminiReply({ isReceipt: false, vendor: 'Shop', amount: 5 }));
  assert.equal(result.valid, true);
  assert.equal(result.isReceipt, false);
  assert.equal(result.vendor, null);
  assert.equal(result.amount, null);
});

test('maps an unknown category to other', async () => {
  assert.equal((await parse(geminiReply({ ...receipt, category: 'groceries' }))).category, 'other');
  assert.equal((await parse(geminiReply({ ...receipt, category: null }))).category, 'other');
});

test('gives a null currency for anything but a three-letter code', async () => {
  for (const currency of ['$', 'peso', null, 12, 'US']) {
    assert.equal((await parse(geminiReply({ ...receipt, currency }))).currency, null, String(currency));
  }
});

const invalidCases = [
  ['unparseable', 'not json at all'],
  ['reply is not an object', '[1, 2]'],
  ['isReceipt invalid', { ...receipt, isReceipt: 'true' }],
  ['vendor invalid', { ...receipt, vendor: '  ' }],
  ['date invalid', { ...receipt, date: '02/11/2026' }],
  ['date invalid', { ...receipt, date: '2026-02-31' }],
  ['date invalid', { ...receipt, date: '1999-12-31' }],
  ['amount invalid', { ...receipt, amount: '499.95' }],
  ['amount invalid', { ...receipt, amount: 0 }],
  ['amount invalid', { ...receipt, amount: -5 }],
  ['amount invalid', { ...receipt, amount: 1e12 }],
];

for (const [reason, reply] of invalidCases) {
  test(`rejects a reply with ${reason}: ${JSON.stringify(reply).slice(0, 60)}`, async () => {
    const result = await parse(geminiReply(reply));
    assert.equal(result.valid, false);
    assert.equal(result.reason, reason);
    assert.equal(result.messageId, 'msg-1');
  });
}

test('rejects a blocked prompt', async () => {
  assert.equal((await parse({ promptFeedback: { blockReason: 'SAFETY' } })).reason, 'blocked: SAFETY');
});

test('rejects a reply cut off by the token limit', async () => {
  assert.equal((await parse(geminiReply(receipt, 'MAX_TOKENS'))).reason, 'incomplete reply: MAX_TOKENS');
});

test('rejects an empty response', async () => {
  assert.equal((await parse({})).reason, 'no model reply');
});

test('shortens long vendor and item text', async () => {
  const result = await parse(geminiReply({ ...receipt, vendor: 'v'.repeat(500), items: 'i'.repeat(900) }));
  assert.equal(result.vendor.length, 200);
  assert.equal(result.items.length, 500);
});

test('pairs each reply with its request by position', async () => {
  const results = await runNode('receipt-logger', 'Parse JSON', {
    items: [geminiReply(receipt), geminiReply({ isReceipt: false })],
    nodes: { 'Build prompt': [{ messageId: 'a', subject: 'A' }, { messageId: 'b', subject: 'B' }] },
  });
  assert.deepEqual(results.map((result) => result.messageId), ['a', 'b']);
});

async function parseWithSentDate(response, sentDate) {
  const [result] = await runNode('receipt-logger', 'Parse JSON', {
    items: [response],
    nodes: { 'Build prompt': [{ messageId: 'msg-1', subject: 'Your receipt', sentDate }] },
  });
  return result;
}

test('a receipt with no stated date takes the email send date', async () => {
  const result = await parseWithSentDate(geminiReply({ ...receipt, date: null }), '2026-12-03');
  assert.equal(result.valid, true);
  assert.equal(result.date, '2026-12-03');
});

test('a stated date wins over the send date', async () => {
  assert.equal((await parseWithSentDate(geminiReply(receipt), '2026-12-03')).date, '2026-11-02');
});

test('a malformed date is rejected even when a send date exists', async () => {
  assert.equal((await parseWithSentDate(geminiReply({ ...receipt, date: 'yesterday' }), '2026-12-03')).reason, 'date invalid');
});

test('a receipt with no date and no send date is rejected', async () => {
  assert.equal((await parseWithSentDate(geminiReply({ ...receipt, date: null }), null)).reason, 'date invalid');
});
