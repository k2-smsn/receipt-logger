#!/usr/bin/env bash
# IMPORT WORKFLOWS
# Imports the three workflows in `workflows/` into the running n8n container. The placeholders
# `__RECEIPTS_SHEET_ID__`, `__USER_EMAIL__`, and `__GEMINI_MODEL__` are replaced with the values in `.env` on the way
# in. Files are streamed into a private temporary folder inside the container and removed afterwards.
# Importing a workflow whose ID already exists replaces it, so changes made only in the editor are lost. Run
# `scripts/export-workflows.sh` first to keep them.
# Credentials are never part of a workflow file. Attach them in the editor after the first import.
# Usage: `scripts/import-workflows.sh`.

set -euo pipefail

WORKFLOWS=(error-notifier receipt-logger weekly-summary)
# Global, because the exit trap runs after main has returned and its local variables are gone.
LOCAL_DIR=""
CONTAINER_DIR=""

main() {
  cd "$(dirname "$0")/.."
  source scripts/lib/env.sh
  source scripts/lib/n8n.sh
  load_workflow_values
  require_running_container

  trap cleanup EXIT
  LOCAL_DIR=$(mktemp -d)
  render_workflows "$LOCAL_DIR"
  CONTAINER_DIR=$(n8n_exec mktemp -d)
  copy_into_container "$LOCAL_DIR" "$CONTAINER_DIR"
  n8n_exec n8n import:workflow --separate --input="$CONTAINER_DIR"
  print_next_steps
}



# The values were checked against strict patterns, so they hold no character that is special to sed or JSON.
render_workflows() {
  local name
  for name in "${WORKFLOWS[@]}"; do
    sed -e "s|__RECEIPTS_SHEET_ID__|${SHEET_ID}|g" \
        -e "s|__USER_EMAIL__|${USER_EMAIL}|g" \
        -e "s|__GEMINI_MODEL__|${GEMINI_MODEL}|g" \
        "workflows/${name}.json" > "$1/${name}.json"
  done
}

# Each file is written by the container's own user through standard input, so the import folder stays private to
# that user and can be removed afterwards without root.
copy_into_container() {
  local name
  for name in "${WORKFLOWS[@]}"; do
    n8n_exec sh -c 'cat > "$1"' sh "$2/${name}.json" < "$1/${name}.json"
  done
}

print_next_steps() {
  cat <<'EOF'
import-workflows: done.
Next, in the n8n editor:
  1. Open each workflow and select a credential on every Gmail, Google Sheets, and Gemini node.
  2. Publish all three workflows. Publishing is what turns their triggers on.
EOF
}

cleanup() {
  [[ -n "$LOCAL_DIR" ]] && rm -rf "$LOCAL_DIR"
  [[ -n "$CONTAINER_DIR" ]] && n8n_exec rm -rf "$CONTAINER_DIR"
  return 0
}

main "$@"
