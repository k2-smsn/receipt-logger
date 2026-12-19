#!/usr/bin/env bash
# EXPORT WORKFLOWS
# Exports the three workflows of this project from the running n8n container into `workflows/`. Other workflows on
# the instance are ignored. Real values from `.env` go back to their placeholders, and credential references,
# pinned data, runtime state, and instance identifiers are removed by `scripts/lib/scrub-export.cjs`.
# Code node changes made in the editor belong in `src/`. When Node.js is available, the script reports any workflow
# whose code no longer matches `src/`, so the change can be copied back before the next `npm run build`.
# Usage: `scripts/export-workflows.sh`.

set -euo pipefail

# Global, because the exit trap runs after main has returned and its local variables are gone.
CONTAINER_DIR=""

main() {
  cd "$(dirname "$0")/.."
  source scripts/lib/env.sh
  source scripts/lib/n8n.sh
  load_workflow_values
  require_running_container

  trap cleanup EXIT
  CONTAINER_DIR=$(n8n_exec mktemp -d)

  n8n_exec n8n export:workflow --all --separate --output="$CONTAINER_DIR/raw/" >/dev/null
  n8n_exec sh -c 'cat > "$1"' sh "$CONTAINER_DIR/scrub-export.cjs" < scripts/lib/scrub-export.cjs
  local written
  written=$(n8n_exec node "$CONTAINER_DIR/scrub-export.cjs" "$CONTAINER_DIR/raw" "$CONTAINER_DIR/clean" \
    "$SHEET_ID" "$USER_EMAIL" "$GEMINI_MODEL")
  copy_out_of_container "$CONTAINER_DIR/clean" "$written"
  compare_with_sources
}


copy_out_of_container() {
  local name
  while IFS= read -r name; do
    [[ "$name" =~ ^[a-z-]+\.json$ ]] || continue
    n8n_exec cat "$1/$name" > "workflows/$name"
    echo "exported workflows/$name"
  done <<< "$2"
}

compare_with_sources() {
  if command -v node >/dev/null 2>&1; then
    node scripts/build-workflows.mjs --check || echo "Copy the Code node changes into src/, then run npm run build." >&2
  fi
  echo "Review the changes with git diff and run scripts/check-secrets.sh before committing."
}

cleanup() {
  [[ -n "$CONTAINER_DIR" ]] && n8n_exec rm -rf "$CONTAINER_DIR"
  return 0
}

main "$@"
