# receipt-logger

Automatically logs email receipts to a spreadsheet using Gemini extraction, with a weekly spending summary.
Self-hosted in Docker.

![n8n 2.49.9](https://img.shields.io/badge/n8n-2.49.9-EA4B71)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## The problem

Receipts from game stores and subscriptions arrive by email from a dozen senders, in a dozen layouts, and are never
tracked. Steam purchases, app store renewals, and streaming plans add up without anyone seeing the total.

receipt-logger reads every email that carries the Gmail label `Receipts`, asks Gemini to extract the vendor, date,
items, total, currency, and category, validates the answer, and appends one row per receipt to a Google Sheet. Every
Sunday evening it emails a summary of the week's spending.

## Architecture

```mermaid
flowchart LR
  A[Gmail label: Receipts] -->|Gmail Trigger| B[Clean body]
  B --> C[Gemini: extract fields]
  C --> D{Valid receipt?}
  D -->|no| E[Log skipped]
  D -->|yes| F{Duplicate?}
  F -->|yes| G[Log duplicate]
  F -->|no| H[Append to Google Sheet]
  H --> I[(Receipts sheet)]
  I -->|Sunday 20:00| J[Weekly summary email]
  K[Any failure] --> L[Error notifier email]
```

| Workflow | Trigger | Does |
|---|---|---|
| [`receipt-logger`](workflows/receipt-logger.json) | Gmail poll every 15 minutes | Turns each labeled email into one validated sheet row |
| [`weekly-summary`](workflows/weekly-summary.json) | Sunday 20:00, `Asia/Manila` | Emails the past 7 days of spending, per currency |
| [`error-notifier`](workflows/error-notifier.json) | Any failed run of the other two | Emails the workflow, node, error, and execution link |

Node-by-node details, the sheet layout, and the failure model are in [docs/architecture.md](docs/architecture.md).

```text
receipt-logger/
├── docker-compose.yml        n8n, pinned and bound to localhost
├── prompts/                  the versioned extraction prompt
├── src/                      JavaScript of every Code node, one file per node
├── workflows/                importable n8n workflows, built from src/ and prompts/
├── samples/                  synthetic receipt emails and their expected extraction
├── scripts/                  setup, import, export, secret scan, and model evaluation
├── tests/                    Node.js test suite and the manual test plan
└── docs/                     architecture, design decisions, and build log
```

## Stack

- **n8n 2.49.9**, self-hosted with the official Docker image
- **Ubuntu Server 24.04** VM running Docker Engine and the Compose plugin
- **Gmail API** through OAuth, read-only for the trigger and send-only for notices
- **Google Sheets API** through OAuth
- **Google Gemini API**, free tier, a Flash model with schema-constrained JSON output
- **Node.js 22+** for the build and the tests, with no npm dependencies

## Design decisions

All decisions and their trade-offs are in [docs/decisions.md](docs/decisions.md). The three that shape the project:

1. **OAuth over IMAP.** IMAP against Gmail needs an app password with full mailbox access. OAuth tokens are scoped,
   revocable, and never expose the account password. The trigger's credential is limited to `gmail.readonly`.
2. **Gemini free tier, with a privacy trade-off.** A model handles every vendor's layout without per-vendor parsing
   code and costs nothing at personal volume. In exchange, the cleaned text of labeled emails is sent to Google, and
   free-tier prompts may be used to improve Google's products. The model's answer is never trusted: it is validated
   field by field before anything is written.
3. **A local VM over cloud hosting.** Receipts, OAuth tokens, and the n8n database stay on hardware the owner
   controls, with no public port. Workflows run only while the VM is on.

## Setup

You need a Google account, an Ubuntu VM with Docker, and Node.js 22+ wherever you run the tests.

### 1. Gmail label

1. In Gmail, create a label named `Receipts`.
2. Create a filter that matches the senders of your receipts, such as Steam, Apple, Google Play, and each
   subscription service. Check the exact sender address in the From field of a real receipt rather than guessing.
3. Set the filter to apply the `Receipts` label, and optionally to skip the inbox.

### 2. Google Cloud project and OAuth client

1. At [console.cloud.google.com](https://console.cloud.google.com), create a project such as `receipt-logger`.
2. Under **APIs & Services, Library**, enable the **Gmail API** and the **Google Sheets API**.
3. Configure the **OAuth consent screen** as **External**. Add these scopes, and add your own Gmail address as a
   test user:
   - `https://www.googleapis.com/auth/gmail.readonly`
   - `https://www.googleapis.com/auth/gmail.send`
   - `https://www.googleapis.com/auth/spreadsheets`
4. **Publish the app** to move it out of Testing. In Testing, refresh tokens expire after 7 days and the workflows
   stop every week. An unverified app is fine for personal use; Google shows an "unverified app" warning at sign-in.
5. Create an **OAuth client ID** of type **Web application** with the authorized redirect URI
   `http://localhost:5678/rest/oauth2-credential/callback`.
6. Keep the client ID and secret for step 6. Enter them only in the n8n credential screen, never in a file.

### 3. Gemini API key

Create an API key at [aistudio.google.com](https://aistudio.google.com). It is entered in n8n's credential store in
step 6. To run `npm run evaluate`, also put it in `.env` as `GEMINI_API_KEY`; that value never reaches the container.
While in AI Studio, note the current free-tier Flash model name for `GEMINI_MODEL`.

### 4. Google Sheet

Create a spreadsheet whose first tab is named `Receipts`, with this header row:

| A | B | C | D | E | F | G | H |
|---|---|---|---|---|---|---|---|
| Date | Vendor | Items | Amount | Currency | Category | Gmail Message ID | Logged At |

The spreadsheet ID is the part of its URL between `/d/` and `/edit`.

### 5. Configure and start n8n on the VM

```sh
git clone <this repository> receipt-logger && cd receipt-logger
git config core.hooksPath .githooks   # enables the pre-commit secret scan
scripts/init-env.sh                   # creates .env with a generated N8N_ENCRYPTION_KEY
nano .env                             # set RECEIPTS_SHEET_ID, USER_EMAIL, GEMINI_MODEL
docker compose up -d
docker compose ps                     # n8n should be running, then healthy
```

**Back up `N8N_ENCRYPTION_KEY`** from `.env` to a password manager. Without it, stored credentials cannot be
decrypted.

#### Reaching the editor

n8n listens on `127.0.0.1:5678` inside the VM, so it is not reachable from the network. From your computer, open an
SSH tunnel, then browse to `http://localhost:5678`:

```sh
ssh -L 5678:localhost:5678 <user>@<vm-address>
```

The OAuth redirect only works when the browser reaches n8n as `localhost`, never through the VM's IP address. Create
the owner account on first visit.

### 6. Credentials in n8n

In the n8n editor, under **Credentials**, create:

| Name | Type | Settings |
|---|---|---|
| Gmail read | Gmail OAuth2 API | Client ID and secret from step 2. Turn on custom scopes and enter only `https://www.googleapis.com/auth/gmail.readonly`. Sign in. |
| Gmail send | Gmail OAuth2 API | Same client. Custom scopes: only `https://www.googleapis.com/auth/gmail.send`. Sign in. |
| Google Sheets | Google Sheets OAuth2 API | Same client. Custom scopes: only `https://www.googleapis.com/auth/spreadsheets`. Sign in. |
| Gemini API key | Header Auth | Name `x-goog-api-key`, value: the key from step 3. |

### 7. Import the workflows

```sh
scripts/import-workflows.sh
```

The script replaces the placeholders `__RECEIPTS_SHEET_ID__`, `__USER_EMAIL__`, and `__GEMINI_MODEL__` with the values
in `.env`. Then, in the editor:

1. Select **Gmail read** on `Gmail: New receipt`, **Gemini API key** on `Gemini: extract`, **Google Sheets** on
   `Lookup existing`, `Append to sheet`, and `Read rows`, and **Gmail send** on both `Send` nodes.
2. **Publish** all three workflows. In n8n 2.x, publishing is what turns a trigger on. Publishing `error-notifier`
   is harmless, because an Error Trigger only fires when another workflow fails.

After editing workflows in the editor, run `scripts/export-workflows.sh` to bring them back into `workflows/` with
the placeholders restored.

## Testing

```sh
npm test            # unit and flow tests, no network, about one second
npm run evaluate    # real Gemini calls on the synthetic fixtures, needs GEMINI_API_KEY
npm run check       # workflows up to date with src/, and the secret scan
```

`npm test` runs every Code node, exactly as embedded in the workflow files, against eight synthetic fixtures: Steam
purchases with one and two items, an Apple renewal, a Google Play purchase, a streaming plan in pesos, a shipping
notice, an ambiguous `$` price, and a prompt injection attempt. It covers deduplication, skipping, validation,
formula injection, the weekly totals against a hand calculation, and the error notice.

**Current pass rate:** `npm test` passes all tests. The Gemini evaluation has not been run yet. See
[tests/README.md](tests/README.md) for the procedure, the matching rules, and the results table, including the manual
test inside n8n.

## Development

- **Code nodes live in `src/`**, one file per node, named after the node. Edit them there, then run `npm run build` to
  write them into `workflows/`. The prompt lives in `prompts/gemini-extract.txt`; bump its `prompt-version` line on
  every change and note it in [docs/BUILD_LOG.md](docs/BUILD_LOG.md).
- **Changes made in the n8n editor** come back with `scripts/export-workflows.sh`. Copy any Code node change into
  `src/`, because `npm run check` fails while the two differ.
- **Upgrading n8n:** change the image tag in `docker-compose.yml`, install the matching packages without saving them,
  and run `node scripts/verify-nodes.cjs`, which checks every node and parameter against that release. The comment at
  the top of the script gives the exact command.
- **Before committing:** `git config core.hooksPath .githooks` once per clone enables the secret scan on staged files.

## Screenshots

| | |
|---|---|
| Workflow canvas | _screenshot pending: `docs/screenshots/canvas.png`_ |
| Sheet with rows | _screenshot pending: `docs/screenshots/sheet.png`_ |
| Weekly summary email | _screenshot pending: `docs/screenshots/weekly-summary.png`_ |
| Error notification | _screenshot pending: `docs/screenshots/error-notice.png`_ |

## Privacy and security

- **Receipts are personal data.** They stay on the VM and in your own Google account. The repository contains only
  invented fixtures, and `scripts/check-secrets.sh` runs before every commit and in CI to keep it that way.
- **Email text is sent to Gemini.** Only mail with the `Receipts` label is sent, cut to 8,000 characters and stripped
  of markup. On the free tier, Google may use prompts and responses to improve its products. Use a paid tier if that
  is not acceptable.
- **Email content is untrusted.** Anyone can send a message that matches the label filter. The prompt fences the email
  as data and tells the model to ignore instructions inside it, the reply must match a strict schema, and text is
  written raw with a guard against spreadsheet formulas. The worst a crafted email can do is add one wrong row.
- **Least-privilege Google access.** Reading uses `gmail.readonly`, sending uses `gmail.send`, and the sheet uses
  `spreadsheets` only.
- **Secrets are encrypted at rest** by n8n with `N8N_ENCRYPTION_KEY`, which must be backed up. Workflows cannot read
  environment variables, and the Gemini key travels in a header, never in a URL.
- **The editor is not exposed.** It is bound to `127.0.0.1` and reached through an SSH tunnel.
- **Execution history is pruned** after 7 days, because it contains email bodies.

See [SECURITY.md](SECURITY.md) to report a vulnerability.

## Known limitations

- **One row per email.** An email that contains several separate receipts becomes one row.
- **Model accuracy is not 100 percent.** Fields can be wrong even when they pass validation. Rows can be corrected
  by hand in the sheet.
- **Only new mail is seen.** The Gmail Trigger starts from the moment the workflow is published. Older receipts are not logged.
- **The machine must be running.** Nothing runs while the VM is off. Mail that arrived meanwhile is picked up on the
  next poll.
- **Free-tier rate limits apply.** Requests are spaced 6.5 seconds apart and retried, and each poll fetches at most 10
  emails, so a large backlog takes several polls.
- **Hidden text reaches the model.** Text styled to be invisible is still extracted from the HTML. Validation limits
  the effect of such text, but a crafted email can still produce a plausible wrong row.
- **Ambiguous currencies stay empty.** A bare `$` gives an empty currency rather than a guess, and the weekly summary
  reports those amounts separately.

## What's next

- OCR for receipts that arrive as images or PDF attachments
- A proper database with a unique key on the message ID
- Per-currency spending charts
- A small dashboard over the sheet

## License

[MIT](LICENSE)
