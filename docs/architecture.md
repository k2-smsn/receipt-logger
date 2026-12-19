# Architecture

## Overview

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

Three n8n workflows run in one Docker container on a local Ubuntu VM.

| Workflow | Trigger | Does |
|---|---|---|
| `receipt-logger` | Gmail poll every 15 minutes | Turns each labeled email into one validated sheet row |
| `weekly-summary` | Sunday 20:00, `Asia/Manila` | Emails the past 7 days of spending, per currency |
| `error-notifier` | Any failed run of the other two | Emails the workflow, node, error, and execution link |

## `receipt-logger` node by node

| Node | Type | Purpose |
|---|---|---|
| `Gmail: New receipt` | Gmail Trigger 1.4 | Polls for messages matching `label:receipts`, read or unread, up to 10 per poll, with Simplify off so the full HTML arrives. |
| `Clean body` | Code | Strips styles, scripts, and markup, decodes entities, collapses whitespace, cuts to 8,000 characters. Fails the run if a message has no ID. |
| `Build prompt` | Code | Fills `prompts/gemini-extract.txt` and builds the `generateContent` body with a response schema and temperature 0. |
| `Gemini: extract` | HTTP Request 4.5 | Calls Gemini with the key in the `x-goog-api-key` header from an n8n credential. One request every 6.5 seconds, which stays under the free tier's 10 a minute, 60 second timeout, 3 tries 5 seconds apart. |
| `Parse JSON` | Code | Validates the reply against the contract and normalizes currency and category. A receipt with no stated date takes the email send date. Invalid replies become `{ valid: false, reason }`. |
| `Is receipt?` | IF | True when `valid` and `isReceipt` are both true. |
| `Log skipped` | Code | Records the subject and reason of each skipped message in the execution output. |
| `Lookup existing` | Google Sheets 4.7 | Reads column G once per run, not once per message. |
| `Check duplicates` | Code | Marks receipts whose message ID is in the sheet or earlier in the same run. |
| `Is duplicate?` | IF | True for marked receipts. |
| `Log duplicate` | Code | Records each duplicate. Nothing is written. |
| `Normalize row` | Code | Builds the eight sheet columns, guards text against formula injection, stamps `Logged At` in `Asia/Manila`. |
| `Append to sheet` | Google Sheets 4.7 | Appends with raw cell input in one API call, mapping fields to columns by header name. |

Two nodes differ from the original design. `Build prompt` was added so the prompt lives in one versioned file and
the request body is built in code, not in an expression. `Check duplicates` was added so the sheet is read once per
run and duplicates inside one batch are caught.

## Sheet layout

First tab, named `Receipts`, header in row 1:

| A | B | C | D | E | F | G | H |
|---|---|---|---|---|---|---|---|
| Date | Vendor | Items | Amount | Currency | Category | Gmail Message ID | Logged At |

`Date` is `YYYY-MM-DD` text. `Amount` is a number. `Currency` is an ISO 4217 code or empty when the receipt did not
say. `Category` is one of `games`, `software`, `subscription`, `shopping`, `food`, `transport`, `other`.

## Failure and recovery

- **Transient Gemini errors** such as HTTP 429 or a timeout are retried by the HTTP node, 3 tries 5 seconds apart.
  n8n retries a node as a whole, so a retry calls Gemini again for every item of the run, not only the one that
  failed. With at most 10 emails per poll this costs at most 30 requests, well inside the free tier's daily quota,
  and keeps failures loud: a call that still fails stops the run and sends a notice, instead of silently skipping a
  receipt that the trigger would never offer again.
- **Persistent failures** fail the whole run. n8n runs each node for every item before the next node starts, so a
  failure anywhere before `Append to sheet` stops the run with nothing written. The error notifier sends one email. Fix the cause, then open the failed execution and
  choose **Retry**. Deduplication makes a retry safe even when the failure happened during the append.
- **Bad model output** is never a failure. It is logged as skipped with its reason, and the run continues.
- **More than 10 new emails in one poll** are not lost. The Gmail Trigger queues the message IDs beyond its limit and
  fetches them on the following polls.
- **Messages the trigger could not fetch** are retried by the Gmail Trigger itself on later polls.
- **The VM was off.** The trigger keeps a cursor, so mail that arrived while the VM was off is picked up on the
  next poll.

## Security boundaries

| Boundary | Protection |
|---|---|
| Editor and API | Bound to `127.0.0.1` in the VM, reached through an SSH tunnel. |
| Stored credentials | Encrypted by n8n with `N8N_ENCRYPTION_KEY`. Workflows cannot read environment variables. |
| Google access | Gmail read-only for the trigger, Gmail send-only for notices, Sheets only. See the README. |
| Email content to the model | Truncated, stripped of markup, and placed in a delimited data block with an instruction to ignore embedded instructions. |
| Model output to the sheet | Strict validation, length limits, raw cell input, and formula guarding. |
| Notices and summaries | Plain text only, no stack traces, error text shortened, vendor names stripped of control characters. |
| Execution history | Pruned after 7 days. |
| Repository | Placeholders instead of IDs, a pre-commit secret scan, and the same scan in CI. |
