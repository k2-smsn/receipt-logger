# Build log

A dated record of each phase: what was done, what failed, and what changed. Newest entries at the bottom.

## 2026-12-19: Repository skeleton

**Done**

- Initialized the repository with `.gitignore`, `.gitattributes` (LF endings everywhere, so shell scripts run on
  Linux even from a Windows clone), `.editorconfig`, and the MIT license.
- Wrote `docs/decisions.md` from the fixed design decisions.
- Added `scripts/check-secrets.sh` and a pre-commit hook in `.githooks/` that runs it on staged content.

**Tested**

- The scanner was run against a throwaway repository seeded with generated fake values: a Google API key, an OAuth
  client secret, a client secret in JSON, an n8n encryption key, a non-example email address, and a staged `.env`
  file. Every one was reported, with file and line only. Placeholders (`replace-with-...`, `${N8N_ENCRYPTION_KEY}`),
  `example.com` addresses, and the `client_secret*.json` ignore pattern were not reported.

**Changed from the original plan**

- The scanner matches `client_secret` and `refresh_token` only when followed by a value, so documentation and ignore
  rules that name them do not trigger false positives.
- Matched text is never printed, so a hit cannot leak the secret into terminal history or CI logs.

## 2026-12-19: Docker environment

**Done**

- `docker-compose.yml` runs `docker.n8n.io/n8nio/n8n:2.49.9`, the stable release at the time, with a named data
  volume, a health check against `/healthz`, log rotation, and `no-new-privileges`.
- The port is bound to `127.0.0.1` by default (`N8N_BIND_ADDRESS`), so the editor is never exposed to the network
  by accident.
- Only named variables are passed to the container. `.env` is read by Compose for substitution, so values such as
  `GEMINI_API_KEY` never enter the container.
- Compose refuses to start when `N8N_ENCRYPTION_KEY` is missing.
- `scripts/init-env.sh` creates `.env` with mode 600 and a generated key, never prints the key, and refuses to
  overwrite an existing `.env`.

**Verified against n8n 2.49.9**

- Every environment variable name was checked against the `@n8n/config` and `n8n-workflow` packages of that version.
- `N8N_RUNNERS_ENABLED` no longer exists, because task runners are always on, so it was dropped.
- `WEBHOOK_URL` is now `N8N_WEBHOOK_URL`. No workflow uses webhooks, so it was dropped.
- Defaults in this version: execution pruning is on with a 336 hour maximum age, reduced here to 168. The excluded
  node list already contains `executeCommand` and `localFileTrigger`, and is stated explicitly anyway.
- The compose file parses as valid YAML and the image tag exists on Docker Hub.

**Not yet run**

- `docker compose up -d` and the `curl -I http://localhost:5678` check need the Ubuntu VM. See the pending manual
  steps in the README.

**Changed from the original plan**

- `env_file: .env` was replaced by an explicit `environment` list, so secrets meant for host tools stay on the host.
- `restart: unless-stopped` instead of `always`, so a deliberate `docker compose stop` is respected after a reboot.

## 2026-12-19: Main workflow, weekly summary, and error notifier

**Done**

- `prompts/gemini-extract.txt` (prompt version 1) and three workflows in `workflows/`, with every Code node kept as a
  file in `src/` and embedded by `npm run build`.
- `scripts/import-workflows.sh` and `scripts/export-workflows.sh`, with placeholders for the sheet ID, the email
  address, and the model name, and a scrub that removes credentials, static data, pinned data, and instance IDs.
- `scripts/verify-nodes.cjs` checks the workflows against the node definitions of a real n8n release.

**Verified against n8n 2.49.9**

- Every node passed `scripts/verify-nodes.cjs` with `n8n-nodes-base` 2.49.9, `n8n-workflow` 2.49.7, and `n8n-core`
  2.49.9: known type and version, every parameter recognized and visible, no missing required parameter. The check
  caught a planted wrong version, an inverted IF operator, and a misspelled option when tested against a broken copy.
- Both IF nodes were evaluated with n8n's own filter engine for true, false, and missing values.
- The poll schedule becomes the cron `*/15` minutes. The weekly schedule becomes `0 20 * * 0` plus a random second,
  in the workflow's `Asia/Manila` timezone.
- The `import:workflow --separate --input` and `export:workflow --all --separate --output` flags were read from the
  CLI source. Import keeps the workflow IDs, so the error workflow links survive. Import skips an invalid file with
  only a warning, so a test asserts every workflow has `nodes` and `connections`.
- Nodes use the versions the 2.49.9 editor creates: Gmail Trigger 1.4, HTTP Request 4.5, IF 2.4, Google Sheets 4.7,
  Schedule Trigger 1.4, Gmail 2.2, Code 2.

**Findings that changed the design**

- The Gmail Trigger's Read Status filter defaults to unread only, which would silently skip any receipt opened before
  the next poll. It is set to read and unread.
- n8n 2.x Google credentials accept custom scopes. The Gmail read credential uses only `gmail.readonly`, the send
  credential only `gmail.send`, and the Sheets credential only `spreadsheets`. The trigger calls only the label list
  (for the editor dropdown) and `messages.list` and `messages.get` in raw format, all covered by `gmail.readonly`. The
  send operation reads the account profile only when Sender Name is set, so that option stays empty.
- The Gmail Trigger keeps Gmail message IDs in workflow static data, so the export scrub removes static data.
- The Gmail node appends an n8n attribution footer by default from version 2.1. It is turned off.
- Sheets append with Minimise API Calls writes with one append request instead of a read followed by an update.
- In n8n 2.x a workflow is turned on by publishing it, not by an Active toggle. The setup steps say so.
- The prompt gained one rule and a delimited data block, so text inside an email is treated as data. The JSON
  contract is unchanged.
- `Build prompt` and `Check duplicates` were added to the node chain. The first keeps the prompt in one versioned file;
  the second reads the sheet once per run and also catches the same message twice in one run.
- Sheets are written in raw mode with an apostrophe guard on text that starts like a formula.

**Tested**

- `npm test`: 76 tests pass. They run each Code node, exactly as embedded in the workflow files, in an isolated
  context that has only what the n8n task runner offers.
- All eight fixtures pass through the main workflow with the expected answers standing in for the model. Six rows
  are written, the shipping notice and the injection attempt are skipped, a second run writes nothing, and the same
  message twice in one run is written once.
- The weekly totals match a hand calculation, with currencies kept apart.
- `npm run evaluate` has not been run, because it needs a Gemini API key. See the pending manual steps.

**Failed and fixed**

- A constant declared after the top-level `return` of a Code node is never initialized, because n8n runs the code as
  a function body. It was caught in review and a test now fails on any such declaration.
- The first n8n install for verification was rolled back because the scratch folder had the same package name as
  n8n, and a second failed on a network reset. Installing only `n8n-workflow`, `n8n-nodes-base`, and `n8n-core`
  worked.
- `N8N_ENCRYPTION_KEY=` inside the secret scanner's own pattern and inside the `sed` call of `init-env.sh` triggered
  the scanner. Both were rewritten so they no longer look like an assignment.

## 2026-12-19: Review fixes

A code review of the whole change gave nine findings. Seven were fixed, one was already handled, and one was a
staging slip.

**Fixed**

- **Quadratic regular expression.** Stripping tags with `<[^>]*>` took about 117 seconds on 300,000 characters of
  unclosed `<`, so one crafted email could stall a poll. The pattern is now `<[^<>]*>` and runs in 2 ms. Two regression
  tests cover it, and ten other adversarial inputs were timed through the whole cleaner, all in linear time.
- **Weekly window.** Rows are chosen by `Logged At` instead of the purchase date, so a receipt logged after the summary
  that covers its date is no longer skipped by every summary. See decision 12.
- **Receipts without a date.** The prompt now carries the email send date, and `Parse JSON` uses it when the receipt
  states none. See decision 13. Prompt version 2.
- **Delimiters in the subject and sender.** They are stripped from the subject and sender too, not only the body.
- **Cached titles in exports.** The export scrub removes `cachedResultName` and `cachedResultUrl`, which n8n stores
  when a spreadsheet is picked from a list and which can hold a personal spreadsheet title.
- **Unclean currency and category in the summary.** Currency is kept only as a three-letter code, and category is
  stripped of control characters and capped at 30 characters.
- **Rate limit margin.** Gemini requests are spaced 6.5 seconds apart instead of 6. The node-level retry, which calls
  Gemini again for every item, is kept on purpose and documented in the architecture.

**Not changed**

- The claim that more than 10 emails in one poll are lost does not hold for Gmail Trigger 1.4: its source queues the
  extra message IDs in `pendingMessageIds` and fetches them on later polls.
- `scripts/lib/n8n.sh` was flagged as unstaged. It was created after the review snapshot and is committed with the
  scripts that use it.

**Also found while testing the scripts**

- The import and export scripts were run end to end against a fake `docker` (`tests/support/fake-docker`). Their exit
  traps referred to local variables that no longer exist when the trap runs, so cleanup failed and temporary folders
  were left behind. The folders are now global variables cleaned by a guarded function, and the round trip is a test:
  an import followed by an export reproduces the committed workflow files byte for byte.

## 2026-12-22: First complete run

The first full run inside n8n stopped at three places before a row reached the sheet.

- **Retired model.** Gemini answered `404 NOT_FOUND`: `gemini-2.5-flash` is no longer available to new API keys, and
  Google named `gemini-3.5-flash-lite` as the replacement. The model name is written into the `Gemini: extract` URL at
  import time, so changing `.env` alone did not help: the URL had to be edited in the editor too. `.env.example` and
  the evaluation script now default to `gemini-3.5-flash-lite`. The request keeps `temperature: 0`. Google advises
  the default temperature for Gemini 3 models, but extraction with a response schema returned complete JSON.
- **Tab name.** The spreadsheet is found by ID and the tab by name. A new spreadsheet's tab is called `Sheet1`, so the
  Sheets nodes failed until it was renamed `Receipts`.
- **Header row.** The append succeeded but filled only `Date`, `Amount`, and `Logged At`. `Append to sheet` maps
  fields to columns by exact header name and drops fields with no match, so the other five headers did not match the
  names in the README. Retyping the header row fixed it. The same header feeds deduplication through
  `Gmail Message ID`, so a wrong header also breaks the duplicate check.

The duplicate, skip, weekly summary, and error notifier checks in the manual test plan are still to be run.
