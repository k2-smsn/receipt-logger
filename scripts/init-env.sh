#!/usr/bin/env bash
# CREATE .env
# Copies `.env.example` to `.env`, readable only by the current user, with a freshly generated
# `N8N_ENCRYPTION_KEY`. The key is never printed. An existing `.env` is never overwritten, because replacing the key
# makes every credential already stored in n8n unreadable.
# Usage: `scripts/init-env.sh`, then edit `.env` to fill in the remaining values.

set -euo pipefail

main() {
  cd "$(dirname "$0")/.."
  refuse_existing_env
  local key
  key=$(generate_key)
  write_env "$key"
  print_next_steps
}

refuse_existing_env() {
  if [[ -e .env ]]; then
    echo "init-env: .env already exists, nothing changed." >&2
    exit 1
  fi
}

generate_key() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32
  else
    head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

# The file is created with a restrictive umask, so the key is never readable by other users, not even briefly.
write_env() {
  local name="N8N_ENCRYPTION_KEY"
  (
    umask 077
    sed "s|^${name}=.*|${name}=$1|" .env.example > .env
  )
}

print_next_steps() {
  cat <<'EOF'
init-env: created .env with a new N8N_ENCRYPTION_KEY (mode 600).
Next:
  1. Back up the N8N_ENCRYPTION_KEY line from .env to a password manager.
  2. Fill in RECEIPTS_SHEET_ID and USER_EMAIL in .env.
  3. Run: docker compose up -d
EOF
}

main "$@"
