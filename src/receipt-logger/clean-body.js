// CLEAN BODY
// Turns each raw Gmail message into short plain text for the model. Styles, scripts, comments, and markup are
// removed, entities are decoded, whitespace is collapsed, and the text is cut to 8,000 characters, which keeps the
// request small and limits how much of the email leaves the machine.

const MAX_TEXT_LENGTH = 8000;
// Very large HTML is cut before any pattern runs, so no regular expression ever scans an unbounded input.
const MAX_HTML_LENGTH = 300000;
const MAX_SUBJECT_LENGTH = 300;
const MAX_SENDER_LENGTH = 200;
const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', trade: '™',
  mdash: '—', ndash: '–', hellip: '…', bull: '•', middot: '·', euro: '€', pound: '£', yen: '¥',
  cent: '¢', times: '×', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', zwnj: '', zwj: '', shy: '',
};

return $input.all().map((item) => ({ json: cleanMessage(item.json) }));

function cleanMessage(message) {
  return {
    messageId: readMessageId(message),
    subject: truncate(collapseLine(message.subject), MAX_SUBJECT_LENGTH),
    from: truncate(collapseLine(readSender(message.from)), MAX_SENDER_LENGTH),
    receivedAt: readReceivedAt(message.date),
    cleanText: readBodyText(message),
  };
}

// The Gmail message ID is the deduplication key, so a message without one stops the run instead of being logged
// in a way that could repeat.
function readMessageId(message) {
  if (typeof message.id !== 'string' || message.id === '') {
    throw new Error('Gmail message has no id. Check that Simplify is off on the Gmail Trigger.');
  }
  return message.id;
}

function readSender(from) {
  if (!from) return '';
  if (typeof from === 'string') return from;
  if (typeof from.text === 'string') return from.text;
  const first = Array.isArray(from.value) ? from.value[0] : undefined;
  return first ? [first.name, first.address && `<${first.address}>`].filter(Boolean).join(' ') : '';
}

function readReceivedAt(date) {
  const parsed = new Date(date);
  return date && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : null;
}

// The mail parser gives `html` as `false` when a message has no HTML part, so the plain text part is the fallback.
function readBodyText(message) {
  if (typeof message.html === 'string' && message.html.trim() !== '') return htmlToText(message.html);
  if (typeof message.text === 'string') return finishText(message.text);
  return '';
}

function htmlToText(html) {
  const bounded = html.slice(0, MAX_HTML_LENGTH);
  const withoutHidden = removeNonContent(bounded);
  const withBreaks = markBlockBreaks(withoutHidden);
  const withoutTags = stripTags(withBreaks);
  return finishText(decodeEntities(withoutTags));
}

// A tag match stops at the next `<`, so input full of unclosed tags is stripped in linear time. With `[^>]*` alone,
// 300,000 characters of `<` took about two minutes.
function stripTags(html) {
  return html.replace(/<[^<>]*>/g, ' ');
}

function finishText(text) {
  return truncate(collapseWhitespace(removeInvisibleCharacters(text)), MAX_TEXT_LENGTH);
}

// An unclosed block runs to the end of the input, so a broken tag cannot leak style or script text into the output.
function removeNonContent(html) {
  return html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replace(/<(style|script|head|noscript|template|svg)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ');
}

function markBlockBreaks(html) {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table|section|article|header|footer|blockquote)\s*>/gi, '\n')
    .replace(/<\/(td|th)\s*>/gi, ' \t ');
}

// One pass over the text, so a decoded `&amp;lt;` stays `&lt;` and is never decoded twice.
function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]{2,8});/gi, (entity, body) => decodeEntity(entity, body));
}

function decodeEntity(entity, body) {
  if (body[0] === '#') return decodeCodePoint(body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : Number(body.slice(1)), entity);
  const named = NAMED_ENTITIES[body.toLowerCase()];
  return named === undefined ? entity : named;
}

function decodeCodePoint(codePoint, entity) {
  const valid = codePoint > 0 && codePoint <= 0x10ffff && !(codePoint >= 0xd800 && codePoint <= 0xdfff);
  return valid ? String.fromCodePoint(codePoint) : entity;
}

// Receipt emails pad their preview text with zero-width and joiner characters that carry no meaning.
function removeInvisibleCharacters(text) {
  return text.replace(/[\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\ufeff\u034f\u00ad]/g, '');
}

function collapseWhitespace(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join('\n');
}

function collapseLine(value) {
  return typeof value === 'string' ? removeInvisibleCharacters(value).replace(/\s+/g, ' ').trim() : '';
}

// A cut never ends on half of a surrogate pair, which would leave an invalid character at the end.
function truncate(text, maxLength) {
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength);
  return /[\ud800-\udbff]$/.test(cut) ? cut.slice(0, -1) : cut;
}
