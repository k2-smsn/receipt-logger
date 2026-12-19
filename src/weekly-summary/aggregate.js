// AGGREGATE
// Totals the week's receipts per currency. Amounts in different currencies are never added together, and the
// largest charges are ranked within each currency, because comparing amounts across currencies means nothing.
// Rows with no currency are grouped under `null`.

const TOP_CHARGES = 3;

const week = $input.first().json;

return [{
  json: {
    windowStart: week.windowStart,
    windowEnd: week.windowEnd,
    receiptCount: week.rows.length,
    unreadableCount: week.unreadableCount,
    currencies: groupByCurrency(week.rows).map(summarizeCurrency),
  },
}];

function groupByCurrency(rows) {
  const groups = new Map();
  for (const row of rows) groups.set(row.currency, [...(groups.get(row.currency) ?? []), row]);
  return [...groups.entries()].map(([currency, entries]) => ({ currency, rows: entries }));
}

function summarizeCurrency(group) {
  return {
    currency: group.currency,
    total: sumAmounts(group.rows),
    receiptCount: group.rows.length,
    categories: totalByCategory(group.rows),
    topCharges: largestCharges(group.rows, TOP_CHARGES),
  };
}

// Summing whole cents avoids floating point drift, such as `0.1 + 0.2` giving `0.30000000000000004`.
function sumAmounts(rows) {
  return rows.reduce((cents, row) => cents + Math.round(row.amount * 100), 0) / 100;
}

function totalByCategory(rows) {
  const categories = [...new Set(rows.map((row) => row.category))];
  return categories
    .map((category) => ({ category, total: sumAmounts(rows.filter((row) => row.category === category)) }))
    .sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));
}

function largestCharges(rows, count) {
  return [...rows]
    .sort((a, b) => b.amount - a.amount || a.date.localeCompare(b.date))
    .slice(0, count)
    .map(({ date, vendor, amount }) => ({ date, vendor, amount }));
}
