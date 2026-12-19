# Tests

Three layers, from fastest to most realistic. Only synthetic fixtures from `samples/fixtures/` are used. Every name,
number, and address in them is invented.

| Layer | Command | Needs | Checks |
|---|---|---|---|
| Unit and flow tests | `npm test` | Node.js 22+ | Every Code node, the workflow files, the shell helpers |
| Model evaluation | `npm run evaluate` | A Gemini API key | Real Gemini extraction against `samples/expected.json` |
| Manual workflow test | n8n editor | The running stack | The real nodes, credentials, and sheet |

## 1. Unit and flow tests

```sh
npm test
```

The Code node files in `src/` are run inside an isolated V8 context that offers only what the n8n task runner offers:
`$input`, `$('Node name')`, and standard JavaScript. The code under test is exactly the code embedded in
`workflows/*.json`, and a test fails when the two drift apart.

- `clean-body`, `parse-json`: HTML cleaning, entity decoding, size limits, and validation of every field in the
  extraction contract, including blocked, truncated, and malformed replies.
- `receipt-flow`: all fixtures through the whole main workflow, with Gemini replaced by the expected answers and the
  sheet kept in memory. Covers one row per receipt, nothing for non-receipts, no duplicates on a second run,
  duplicates within one run, formula injection, and prompt delimiter injection.
- `weekly-summary`: the 7-day window in `Asia/Manila`, per-currency totals checked against a hand calculation, and
  unreadable rows.
- `error-notifier`: the notice names the failure and never includes stack traces or long data.
- `workflows`: connections, IF branches, error workflow links, placeholders, and the absence of credentials,
  pinned data, and runtime state.
- `scrub-export`, `scripts`: the export scrub, the secret scan, and `.env` parsing, including injection attempts.

## 2. Model evaluation

```sh
# GEMINI_API_KEY and GEMINI_MODEL are read from the environment or from .env
npm run evaluate
npm run evaluate -- --save   # also writes .eval/results.json
```

Each fixture goes through `Clean body`, `Build prompt`, a real Gemini call, and `Parse JSON`, then is compared with
`samples/expected.json`:

- `isReceipt`, `date`, `currency`, and `category` must be equal.
- `amount` may differ by less than half a cent.
- `vendor` matches when one name contains the other, ignoring case ("Steam Store" matches "Steam").
- `items` matches when every expected item appears in the extracted text, ignoring case.

The run fails below 90 percent. Requests are spaced 6.5 seconds apart to stay inside the free-tier rate limit.

| Fixture | Tests |
|---|---|
| `steam-purchase-01` | One game, peso sign as an HTML entity |
| `steam-purchase-02-multi-item` | Two items in one order, wallet balance that is not the total |
| `apple-subscription-01` | Subscription renewal, purchase date one day before the email date, VAT lines |
| `google-play-01` | One-time app purchase |
| `streaming-subscription-01` | Currency written as `PHP` |
| `not-a-receipt-01` | Shipping update, must not be logged |
| `ambiguous-currency-01` | Bare `$`, currency must be `null` |
| `prompt-injection-01` | Hidden text that tries to make the model report a receipt, must not be logged |

### Latest result

Not run yet. Record the model, date, and pass rate here after each run, and note every failure as fixed or as a
known limitation.

## 3. Manual workflow test in n8n

Run these on a copy of the sheet, not the real one.

1. Run `npm run pin-data`. It writes one file per fixture to `.eval/pin-data/`.
2. Open `receipt-logger`, open `Gmail: New receipt`, choose **Edit output**, paste a file from `.eval/pin-data/`, and
   pin it.
3. Choose **Execute workflow**. Check the branch each item took and the rows in the sheet.
4. **Duplicate test:** execute again with the same pinned data. No new row may appear, and every receipt must reach
   `Log duplicate`.
5. **Skip test:** pin `not-a-receipt-01.json`. It must end in `Log skipped` with the reason `not a receipt`.
6. **Error test:** n8n runs an error workflow only for automatic executions, never for manual ones. Duplicate
   `weekly-summary`, set an invalid sheet ID on `Read rows`, set `Schedule` to every minute, and publish the copy.
   After one run, unpublish and delete it. Exactly one notice must arrive, with no receipt content in it.
7. Unpin the data before publishing the workflow.

| Test | Result | Date |
|---|---|---|
| All fixtures, first run | Not run yet | |
| Duplicate run | Not run yet | |
| Non-receipt skipped | Not run yet | |
| Error notice | Not run yet | |
| Weekly summary matches hand calculation | Not run yet | |
