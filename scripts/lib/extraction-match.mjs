// EXTRACTION MATCHING
// Compares one extraction with its expected values and lists the fields that differ. `isReceipt`, `date`,
// `currency`, and `category` must be equal. `amount` may differ by less than half a cent. `vendor` matches when one
// name contains the other, ignoring case, so "Steam" matches "Steam Store". `items` matches when every expected item,
// split on ", ", appears in the extracted text, ignoring case.

const EXACT_FIELDS = ['isReceipt', 'date', 'currency', 'category'];
const AMOUNT_TOLERANCE = 0.005;

export function findMismatches(expected, actual) {
  if (expected.isReceipt === false) return actual.isReceipt === false ? [] : ['isReceipt'];
  return [
    ...EXACT_FIELDS.filter((field) => expected[field] !== actual[field]),
    ...(amountMatches(expected.amount, actual.amount) ? [] : ['amount']),
    ...(vendorMatches(expected.vendor, actual.vendor) ? [] : ['vendor']),
    ...(itemsMatch(expected.items, actual.items) ? [] : ['items']),
  ];
}

function amountMatches(expected, actual) {
  if (expected === null || actual === null) return expected === actual;
  return typeof actual === 'number' && Math.abs(expected - actual) < AMOUNT_TOLERANCE;
}

function vendorMatches(expected, actual) {
  if (expected === null || typeof actual !== 'string') return expected === actual;
  const a = expected.toLowerCase();
  const b = actual.toLowerCase();
  return a.includes(b) || b.includes(a);
}

function itemsMatch(expected, actual) {
  if (expected === null) return true;
  if (typeof actual !== 'string') return false;
  const text = actual.toLowerCase();
  return expected.split(', ').every((item) => text.includes(item.toLowerCase()));
}
