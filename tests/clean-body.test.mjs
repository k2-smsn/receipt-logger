import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runNode } from './helpers.mjs';

const message = (fields) => ({ id: 'msg-1', subject: 'Receipt', from: { text: 'Shop <shop@example.com>' }, date: '2026-12-01T00:00:00.000Z', ...fields });

async function clean(fields) {
  const [result] = await runNode('receipt-logger', 'Clean body', { items: [message(fields)] });
  return result;
}

test('outputs the fields the next nodes read', async () => {
  const result = await clean({ html: '<p>Total ₱10.00</p>' });
  assert.deepEqual(Object.keys(result).sort(), ['cleanText', 'from', 'messageId', 'receivedAt', 'subject']);
  assert.equal(result.messageId, 'msg-1');
  assert.equal(result.from, 'Shop <shop@example.com>');
  assert.equal(result.receivedAt, '2026-12-01T00:00:00.000Z');
});

test('removes style, script, head, and comment content', async () => {
  const html = '<head><title>T</title></head><style>.a{color:red}</style><!-- hidden --><script>alert(1)</script><p>Paid</p>';
  assert.equal((await clean({ html })).cleanText, 'Paid');
});

test('drops everything after an unclosed script tag', async () => {
  assert.equal((await clean({ html: '<p>Total</p><script>var secret = 1;' })).cleanText, 'Total');
});

test('decodes named and numeric entities once', async () => {
  const html = '<p>A&amp;B &#8369;499.95 &#x20B1;1 &#39;q&#39; &nbsp;x &amp;lt;tag&amp;gt;</p>';
  assert.equal((await clean({ html })).cleanText, "A&B ₱499.95 ₱1 'q' x &lt;tag&gt;");
});

test('leaves invalid entities untouched', async () => {
  assert.equal((await clean({ html: '<p>&#xFFFFFFF; &#55296; &bogus;</p>' })).cleanText, '&#xFFFFFFF; &#55296; &bogus;');
});

test('keeps table rows on separate lines', async () => {
  const html = '<table><tr><td>Item</td><td>Price</td></tr><tr><td>Game</td><td>10</td></tr></table>';
  assert.equal((await clean({ html })).cleanText, 'Item Price\nGame 10');
});

test('removes zero-width padding characters', async () => {
  assert.equal((await clean({ html: '<p>Re\u200bceipt\u034f\ufeff</p>' })).cleanText, 'Receipt');
});

test('falls back to the plain text part when there is no HTML part', async () => {
  assert.equal((await clean({ html: false, text: '  Total:\n\n\n  PHP 5.00  ' })).cleanText, 'Total:\nPHP 5.00');
});

test('truncates the text to 8,000 characters', async () => {
  assert.equal((await clean({ html: `<p>${'a'.repeat(20000)}</p>` })).cleanText.length, 8000);
});

test('never cuts a surrogate pair in half', async () => {
  const text = (await clean({ html: `<p>${'a'.repeat(7999)}😀</p>` })).cleanText;
  assert.equal(text.length, 7999);
  assert.ok(!/[\ud800-\udbff]$/.test(text));
});

test('handles very large HTML quickly', async () => {
  const started = Date.now();
  await clean({ html: '<style>'.repeat(50000) + '<p>'.repeat(50000) });
  assert.ok(Date.now() - started < 2000, 'cleaning a pathological input took too long');
});

for (const [label, html] of [['unclosed angle brackets', '<'.repeat(300000)], ['unclosed tags', '<a '.repeat(100000)]]) {
  test(`strips ${label} in linear time`, async () => {
    const started = Date.now();
    await clean({ html });
    assert.ok(Date.now() - started < 1000, `cleaning ${label} took too long`);
  });
}

test('reads the sender from the address list when there is no text form', async () => {
  const result = await clean({ html: '<p>x</p>', from: { value: [{ name: 'Shop', address: 'shop@example.com' }] } });
  assert.equal(result.from, 'Shop <shop@example.com>');
});

test('gives null for a missing or invalid date', async () => {
  assert.equal((await clean({ html: '<p>x</p>', date: 'not a date' })).receivedAt, null);
});

test('fails the run when the message has no id', async () => {
  await assert.rejects(clean({ id: undefined, html: '<p>x</p>' }), /no id/);
});
