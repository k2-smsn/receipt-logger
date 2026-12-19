# Security policy

## Reporting a vulnerability

Please report security problems privately through GitHub's **Report a vulnerability** button on the Security tab of
this repository. Do not open a public issue. Include the steps to reproduce and the affected file or workflow node.
Reports are acknowledged within 7 days.

## Scope

In scope: the workflow files, the Code node sources in `src/`, the prompt, the scripts, and the Docker Compose
configuration in this repository.

Out of scope: vulnerabilities in n8n itself, Google APIs, or Docker. Report those to their maintainers.

## Threat model in brief

- **Untrusted input:** the content of any email that carries the `Receipts` label, because anyone can send a message
  that matches the filter. It is treated as data, validated after extraction, and written as raw text.
- **Secrets:** the n8n encryption key lives only in `.env` on the host. OAuth tokens and the Gemini key live only in
  n8n's encrypted credential store. None of them may appear in the repository; `scripts/check-secrets.sh` enforces
  this before every commit and in CI.
- **Exposure:** the n8n editor is bound to `127.0.0.1` and is meant to be reached through an SSH tunnel. Setting
  `N8N_BIND_ADDRESS` to anything else exposes the editor and its API and is not supported.

The design choices behind these rules are recorded in [docs/decisions.md](docs/decisions.md).
