// PARSE JSON
// Reads the Gemini reply for each email and validates it against the extraction contract. The reply is untrusted:
// a value that does not match the contract makes the item invalid, and invalid items are logged, never written.
// Each output item carries `valid`, plus `reason` when it is invalid.

const CATEGORIES = ['games', 'software', 'subscription', 'shopping', 'food', 'transport', 'other'];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const MIN_YEAR = 2000;
const MAX_AMOUNT = 1e9;
const MAX_VENDOR_LENGTH = 200;
const MAX_ITEMS_LENGTH = 500;

const requests = $('Build prompt').all();

return $input.all().map((item, index) => ({ json: parseReply(item.json, requests[index]?.json ?? {}) }));

function parseReply(response, request) {
  const source = { messageId: request.messageId ?? null, subject: request.subject ?? '' };
  const sentDate = request.sentDate ?? null;
  try {
    const text = readModelText(response);
    const data = parseModelJson(text);
    const fields = validateFields(data, sentDate);
    return { valid: true, ...fields, ...source };
  } catch (error) {
    return { valid: false, reason: error.message, isReceipt: false, ...source };
  }
}

function readModelText(response) {
  if (response.error) throw new Error(`model error: ${String(response.error.message ?? response.error).slice(0, 200)}`);
  if (response.promptFeedback?.blockReason) throw new Error(`blocked: ${response.promptFeedback.blockReason}`);
  const candidate = Array.isArray(response.candidates) ? response.candidates[0] : undefined;
  if (!candidate) throw new Error('no model reply');
  if (candidate.finishReason && candidate.finishReason !== 'STOP') throw new Error(`incomplete reply: ${candidate.finishReason}`);
  const parts = candidate.content?.parts ?? [];
  return parts.map((part) => (typeof part.text === 'string' ? part.text : '')).join('');
}

function parseModelJson(text) {
  const unfenced = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(unfenced);
  } catch {
    throw new Error('unparseable');
  }
}

function validateFields(data, sentDate) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('reply is not an object');
  if (typeof data.isReceipt !== 'boolean') throw new Error('isReceipt invalid');
  if (!data.isReceipt) return emptyFields();
  return {
    isReceipt: true,
    vendor: validateVendor(data.vendor),
    date: validateDate(data.date ?? sentDate),
    items: normalizeItems(data.items),
    amount: validateAmount(data.amount),
    currency: normalizeCurrency(data.currency),
    category: normalizeCategory(data.category),
  };
}

function emptyFields() {
  return { isReceipt: false, vendor: null, date: null, items: null, amount: null, currency: null, category: null };
}

function validateVendor(vendor) {
  if (typeof vendor !== 'string' || vendor.trim() === '') throw new Error('vendor invalid');
  return vendor.trim().slice(0, MAX_VENDOR_LENGTH);
}

// A receipt that states no purchase date takes the email send date, given as `sentDate` by `Build prompt`. A date
// that is present but malformed is still rejected. The pattern alone accepts dates such as 2026-02-31, so the date
// is also checked against the calendar.
function validateDate(date) {
  if (typeof date !== 'string' || !DATE_PATTERN.test(date)) throw new Error('date invalid');
  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  const isCalendarDate = parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
  const latestYear = new Date().getUTCFullYear() + 1;
  if (!isCalendarDate || year < MIN_YEAR || year > latestYear) throw new Error('date invalid');
  return date;
}

function validateAmount(amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || amount >= MAX_AMOUNT) {
    throw new Error('amount invalid');
  }
  return amount;
}

function normalizeItems(items) {
  if (typeof items !== 'string') return null;
  const trimmed = items.trim();
  return trimmed === '' ? null : trimmed.slice(0, MAX_ITEMS_LENGTH);
}

function normalizeCurrency(currency) {
  if (typeof currency !== 'string') return null;
  const code = currency.trim().toUpperCase();
  return CURRENCY_PATTERN.test(code) ? code : null;
}

function normalizeCategory(category) {
  const value = typeof category === 'string' ? category.trim().toLowerCase() : '';
  return CATEGORIES.includes(value) ? value : 'other';
}
