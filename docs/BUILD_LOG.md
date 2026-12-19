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
