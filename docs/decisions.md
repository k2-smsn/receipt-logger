# Design decisions

Each decision records what was chosen, what was considered, and why. When a decision changes, edit the entry and
note the reason rather than deleting it.

## 1. Host on a local Ubuntu VM with Docker

**Chosen:** Ubuntu Server 24.04 in a local virtual machine, running n8n with Docker Compose.

**Considered:** a cloud VM, n8n Cloud, a home server.

**Why:** Receipts hold personal financial data. A local VM keeps that data, the n8n database, and the OAuth tokens
on hardware the owner controls, at no cost. The editor needs no domain, no TLS certificate, and no public port.
The trade-off is availability: workflows run only while the VM is on (see the README's known limitations).

**Consequence:** the n8n port is bound to `127.0.0.1` inside the VM by default. The editor is reached through an
SSH tunnel or a browser on the VM itself, never through the VM's network address. See
[Reaching the editor](../README.md#reaching-the-editor).

## 2. Self-hosted n8n, official Docker image, pinned version

**Chosen:** the official `docker.n8n.io/n8nio/n8n` image, pinned to an exact version in `docker-compose.yml`.

**Why:** n8n gives a visual, inspectable workflow with built-in Gmail and Google Sheets nodes, an execution log,
retries, and an error-workflow mechanism, without writing and hosting a service. Pinning the version keeps node
parameters stable, because n8n renames parameters between releases. Upgrades are a deliberate change: bump the tag,
re-import, re-run the fixture tests.

## 3. Gmail through OAuth, not IMAP

**Chosen:** the n8n Gmail Trigger node with a Google OAuth client, filtered by the Gmail label `Receipts`.

**Considered:** the IMAP Email Trigger with an app password.

**Why:** IMAP against Gmail needs an app password, which is a long-lived password with full mailbox access that
cannot be scoped and is easy to leak. OAuth tokens are issued per app, can be revoked from the Google account
page at any time, and never expose the account password. The label filter limits the workflow to mail the owner
has chosen to route to it.

**Least privilege:** n8n 2.x lets each Google credential replace its default scopes. The default Gmail credential
asks for full mailbox access, so this project uses two Gmail credentials with custom scopes instead:

| Credential | Scope | Used by |
|---|---|---|
| Gmail read | `https://www.googleapis.com/auth/gmail.readonly` | `Gmail: New receipt` |
| Gmail send | `https://www.googleapis.com/auth/gmail.send` | `Send` in `weekly-summary` and `error-notifier` |
| Google Sheets | `https://www.googleapis.com/auth/spreadsheets` | `Lookup existing`, `Append to sheet`, `Read rows` |

This was checked against the n8n 2.49.9 source. The trigger only lists and fetches messages. The send operation
calls only `messages.send`, as long as the node's Sender Name option stays empty, because that option reads the
account profile. The Sheets nodes use the Drive API only for the spreadsheet picker and for deleting spreadsheets,
neither of which these workflows use, so the default Drive scopes are dropped. Pick the spreadsheet by ID.

The sending scope was not in the original plan. It is needed because the weekly summary and the error notifier send
mail, and a separate send-only credential keeps the reading credential read-only.

## 4. Google Sheets as storage, not n8n Data Tables

**Chosen:** one Google Sheet with a `Receipts` tab.

**Considered:** n8n Data Tables, SQLite, Postgres.

**Why:** a sheet is visible and editable from any device, easy to correct by hand, and charts without extra tools.
The trade-off is that a sheet has no unique constraint, so duplicate protection happens in the workflow (decision 7).

## 5. Google Gemini free tier for extraction

**Chosen:** a current Gemini Flash model through the `generateContent` REST endpoint, with JSON output constrained
by a response schema, at temperature 0.

**Considered:** regular expressions per vendor, a paid model, a local model.

**Why:** receipt layouts differ per vendor and change without notice. A language model handles new layouts with no
code change, and the free tier costs nothing at personal volume.

**Privacy trade-off:** the cleaned text of each labeled email is sent to Google. On the free tier, Google may use
prompts and responses to improve its products. Only mail carrying the `Receipts` label is sent, the text is
truncated to 8,000 characters, and HTML, scripts, and styles are removed first. Anyone who is not comfortable with
this should use a paid tier, which has different data terms, or swap the HTTP node for a local model.

**Defence in depth:** the model output is never trusted. The `Parse JSON` node validates every field, rejects
anything that does not match the contract, and only then does a row get written. Email content is untrusted input
that could contain instructions aimed at the model, so the prompt marks the email as data, and the strict schema
limits what a manipulated reply can do to, at worst, one wrong row.

## 6. The Gemini API key lives in n8n's credential store

**Chosen:** an n8n "Header Auth" credential that sends the key in the `x-goog-api-key` header.

**Considered:** an environment variable read with `$env` in the workflow.

**Why:** n8n encrypts stored credentials with `N8N_ENCRYPTION_KEY`, never shows them in expressions, Code nodes, or
execution data, and never includes them in workflow exports. Reading `$env` from workflows would require turning off
`N8N_BLOCK_ENV_ACCESS_IN_NODE`, which would expose every container variable, including the encryption key, to every
workflow. Sending the key as a header rather than the `?key=` query parameter keeps it out of URLs and logs.

## 7. Gmail message ID as the deduplication key

**Chosen:** the Gmail message ID is written to column G, and every run reads that column once and skips messages
that are already present.

**Why:** the message ID is stable and unique per email, so replaying an execution, re-running the trigger, or
retrying a failed run never creates a second row. This also makes failure recovery simple: retry the failed
execution from the n8n executions list.

**Limitation:** one row per email. An email that contains several separate receipts is logged as one row.

## 8. Instance-specific values are placeholders, filled in at import

**Chosen:** the committed workflows contain `__RECEIPTS_SHEET_ID__`, `__USER_EMAIL__`, and `__GEMINI_MODEL__`.
`scripts/import-workflows.sh` replaces them with values from `.env` when importing, and
`scripts/export-workflows.sh` puts the placeholders back and removes credential IDs and runtime state when exporting.

**Why:** the repository stays free of personal identifiers, and environment access inside workflows stays blocked
(decision 6). n8n's own Variables feature is not available on the free self-hosted edition.

## 9. Code node logic lives in `src/` and is tested outside n8n

**Chosen:** every Code node's JavaScript is a file in `src/`, and the extraction prompt is `prompts/gemini-extract.txt`.
`npm run build` writes them into the workflow JSON. `npm test` runs the exact same code against synthetic fixtures
with Node's built-in test runner and fails when the workflow JSON is out of date.

**Why:** code inside a JSON string cannot be linted, diffed, or tested. Keeping one source and generating the JSON
from it means the code that is tested is byte for byte the code that runs. The project has no npm dependencies,
so there is no third-party supply chain to audit.

## 10. Spreadsheet values are written raw and guarded against formulas

**Chosen:** the append uses the `RAW` cell format, and any text that starts with `=`, `+`, `-`, `@`, a tab, or a
carriage return is prefixed with an apostrophe.

**Why:** vendor names and item descriptions come from email content that anyone can send. Raw input stops Google
Sheets from evaluating a formula, and the apostrophe also protects a CSV export opened in a desktop spreadsheet
program (formula injection).

## 11. Execution data is pruned after 7 days

**Chosen:** `EXECUTIONS_DATA_PRUNE=true` and `EXECUTIONS_DATA_MAX_AGE=168` hours.

**Why:** n8n stores each execution's input and output, which includes email bodies. Seven days is enough to review
skipped messages and retry failures, and limits how much personal data sits in the database.

## 12. The weekly summary counts receipts by when they were logged

**Chosen:** the summary includes the rows whose `Logged At` falls in the 7 days before the run. A row added by hand
without a readable `Logged At` falls back to its purchase date.

**Considered:** the rows whose purchase date falls in the last 7 calendar days, as first planned.

**Why:** a receipt often arrives after the day of purchase. A purchase on Sunday evening logged after the 20:00
summary, or a billing-period receipt dated weeks earlier, would fall outside every purchase-date window and never
appear in any summary. Because the schedule repeats every 7 days, a window over the logging time counts each receipt
in exactly one summary. The email still shows each charge with its purchase date.

## 13. A receipt with no stated date takes the email send date

**Chosen:** the prompt gives the model the email's send date, as a calendar date in `Asia/Manila`, to complete a date
written without a year. When the receipt states no purchase date at all, `Parse JSON` uses the send date. A date
that is present but malformed is still rejected.

**Why:** some renewal receipts state only the amount. Rejecting them would leave real charges out of the sheet,
while the send date is at most a day or two from the charge.

## 14. Timezone `Asia/Manila`

All schedules, the weekly window, and the `Logged At` timestamp use `Asia/Manila`. Change `GENERIC_TIMEZONE` and
`TZ` in `docker-compose.yml`, and the `timezone` setting of each workflow, to use another zone.
