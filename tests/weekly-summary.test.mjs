// WEEKLY SUMMARY
// The expected totals below are worked out by hand from the rows in `SHEET`, for a run on Sunday 2026-12-20 at
// 20:00 in Asia/Manila. The window is 2026-12-14 to 2026-12-20.
// PHP rows in the window: 499.95 games, 914.00 games, 149.00 subscription, 0.10 other, 0.20 other.
// Total 1,563.25 across 5 receipts. Games 1,413.95, subscription 149.00, other 0.30.
// USD rows in the window: 4.99 software. Rows with no currency in the window: 2.50 food.
// Outside the window: 2026-12-13 and 2026-12-21. Unreadable: one bad date and one bad amount.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runNode } from './helpers.mjs';

const WORKFLOW = 'weekly-summary';
const NOW = '2026-12-20T12:00:00.000Z';

const row = (Date, Vendor, Amount, Currency, Category) => ({ Date, Vendor, Items: '', Amount, Currency, Category, 'Gmail Message ID': `id-${Vendor}`, 'Logged At': '' });

const SHEET = [
  row('2026-12-13', 'Too early', 100, 'PHP', 'games'),
  row('2026-12-14', 'Steam', 499.95, 'PHP', 'games'),
  row('2026-12-16', 'Steam', '914', 'PHP', 'games'),
  row('2026-12-17', 'Apple', 149, 'PHP', 'subscription'),
  row('2026-12-18', 'Tiny one', 0.1, 'PHP', ''),
  row('2026-12-18', 'Tiny two', 0.2, 'PHP', 'other'),
  row('2026-12-19', 'Gridline Notes', 4.99, 'USD', 'software'),
  row('2026-12-20', 'Corner Cafe', 2.5, '', 'food'),
  row('2026-12-21', 'Too late', 50, 'PHP', 'games'),
  row('20/12/2026', 'Bad date', 10, 'PHP', 'games'),
  row('2026-12-19', 'Bad amount', 'n/a', 'PHP', 'games'),
  {},
];

async function summarize(sheet) {
  const filtered = await runNode(WORKFLOW, 'Filter last 7 days', { items: sheet, now: NOW });
  const aggregated = await runNode(WORKFLOW, 'Aggregate', { items: filtered });
  const [email] = await runNode(WORKFLOW, 'Build email', { items: aggregated });
  return { filtered: filtered[0], aggregated: aggregated[0], email };
}

test('keeps the last 7 days in Asia/Manila and counts unreadable rows', async () => {
  const { filtered } = await summarize(SHEET);
  assert.equal(filtered.windowStart, '2026-12-14');
  assert.equal(filtered.windowEnd, '2026-12-20');
  assert.equal(filtered.rows.length, 7);
  assert.equal(filtered.unreadableCount, 2);
});

test('totals match the hand calculation, per currency', async () => {
  const { aggregated } = await summarize(SHEET);
  const php = aggregated.currencies.find((group) => group.currency === 'PHP');
  assert.equal(php.total, 1563.25);
  assert.equal(php.receiptCount, 5);
  assert.deepEqual(php.categories, [
    { category: 'games', total: 1413.95 },
    { category: 'subscription', total: 149 },
    { category: 'other', total: 0.3 },
  ]);
  assert.deepEqual(php.topCharges.map((charge) => charge.amount), [914, 499.95, 149]);
  assert.equal(aggregated.currencies.find((group) => group.currency === 'USD').total, 4.99);
  assert.equal(aggregated.currencies.find((group) => group.currency === null).total, 2.5);
  assert.equal(aggregated.receiptCount, 7);
});

test('the email reports each currency separately and never adds them together', async () => {
  const { email } = await summarize(SHEET);
  assert.equal(email.subject, 'Weekly receipts: 1,563.25 PHP + 4.99 USD + 2.50 (no currency)');
  assert.match(email.body, /^Receipts logged from 2026-12-14 to 2026-12-20 \(Asia\/Manila\)/);
  assert.match(email.body, /1,563\.25 PHP across 5 receipts/);
  assert.match(email.body, / {2}games {9} {4}1,413\.95/);
  assert.match(email.body, /2026-12-16 {2}Steam {2}914\.00 PHP/);
  assert.match(email.body, /Rows with an unreadable date or amount: 2$/);
});

test('an empty sheet gives a no-receipts email', async () => {
  const { email } = await summarize([{}]);
  assert.equal(email.subject, 'Weekly receipts: no receipts this week');
  assert.match(email.body, /No receipts were logged this week\./);
  assert.match(email.body, /unreadable date or amount: 0$/);
});

test('vendor names lose control characters and the formula guard in the email', async () => {
  const { email } = await summarize([row('2026-12-20', "'=Evil\r\nBcc: x@example.com", 5, 'PHP', 'other')]);
  assert.ok(!email.body.includes('\r'));
  assert.match(email.body, /2026-12-20 {2}=Evil {2}Bcc: x@example\.com {2}5\.00 PHP/);
});

const logged = (Date, Vendor, LoggedAt, extra = {}) => ({ ...row(Date, Vendor, 10, 'PHP', 'games'), 'Logged At': LoggedAt, ...extra });

test('rows are chosen by when they were logged, so none falls between two summaries', async () => {
  const { filtered } = await summarize([
    logged('2026-12-01', 'Old purchase logged this week', '2026-12-18T09:00:00+08:00'),
    logged('2026-12-13', 'Logged just after the previous summary', '2026-12-13T20:15:00+08:00'),
    logged('2026-12-13', 'Logged just before the previous summary', '2026-12-13T19:59:00+08:00'),
    logged('2026-12-20', 'Logged after this run', '2026-12-20T20:01:00+08:00'),
  ]);
  assert.deepEqual(filtered.rows.map((entry) => entry.vendor), ['Old purchase logged this week', 'Logged just after the previous summary']);
});

test('hand-edited currency and category cells are cleaned before the email', async () => {
  const { filtered } = await summarize([
    logged('2026-12-19', 'Shop', '2026-12-19T10:00:00+08:00', { Currency: 'PHP\nBcc: x', Category: `Games\r\n${'x'.repeat(5000)}` }),
  ]);
  assert.equal(filtered.rows[0].currency, null);
  assert.ok(!/[\r\n]/.test(filtered.rows[0].category));
  assert.equal(filtered.rows[0].category.length, 30);
});
