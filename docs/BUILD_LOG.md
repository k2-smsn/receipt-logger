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
