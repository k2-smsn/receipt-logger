// BUILD PROMPT
// Fills the extraction prompt with each cleaned email and builds the Gemini `generateContent` request body. The
// prompt text is embedded from `prompts/gemini-extract.txt` when the workflow is built, so the file in the
// repository and the prompt in n8n are always the same.

const PROMPT_TEMPLATE = __PROMPT_TEMPLATE__;
const PROMPT_VERSION = __PROMPT_VERSION__;
const TIMEZONE = 'Asia/Manila';

// The response schema makes Gemini return exactly these keys. `Parse JSON` still validates every value.
const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    isReceipt: { type: 'BOOLEAN' },
    vendor: { type: 'STRING', nullable: true },
    date: { type: 'STRING', nullable: true },
    items: { type: 'STRING', nullable: true },
    amount: { type: 'NUMBER', nullable: true },
    currency: { type: 'STRING', nullable: true },
    category: { type: 'STRING', nullable: true },
  },
  required: ['isReceipt', 'vendor', 'date', 'items', 'amount', 'currency', 'category'],
  propertyOrdering: ['isReceipt', 'vendor', 'date', 'items', 'amount', 'currency', 'category'],
};

return $input.all().map((item) => ({ json: buildRequestItem(item.json) }));

function buildRequestItem(email) {
  const sentDate = toLocalDate(email.receivedAt, TIMEZONE);
  return {
    messageId: email.messageId,
    subject: email.subject,
    sentDate,
    promptVersion: PROMPT_VERSION,
    geminiRequest: buildGeminiRequest(fillPrompt(email, sentDate)),
  };
}

// The send date as a calendar date in the local timezone, or null when the email had no readable date.
function toLocalDate(timestamp, timeZone) {
  const date = new Date(timestamp);
  if (!timestamp || Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function fillPrompt(email, sentDate) {
  const values = {
    subject: removeDelimiterTags(email.subject || '(no subject)'),
    from: removeDelimiterTags(email.from || '(unknown sender)'),
    sentDate: sentDate ?? 'unknown',
    cleanText: removeDelimiterTags(email.cleanText || ''),
  };
  return PROMPT_TEMPLATE.replace(/\{\{(subject|from|sentDate|cleanText)\}\}/g, (placeholder, key) => values[key]);
}

// The subject, the sender, and the body are all set by whoever sent the email. Any of them could otherwise hold
// the delimiter, end the data block early, and place its own text where the prompt's rules are.
function removeDelimiterTags(text) {
  return text.replace(/<\s*\/?\s*email_body\s*>/gi, ' ');
}

function buildGeminiRequest(prompt) {
  return {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json',
      responseSchema: RESPONSE_SCHEMA,
    },
  };
}
