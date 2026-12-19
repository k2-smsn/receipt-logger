#!/usr/bin/env bash
# SECRET SCAN
# Looks for credentials and personal data in the files git would commit. A hit prints only the file, the line
# number and the kind of secret, never the matched text, so the output is safe to show in a terminal or a CI log.
# Usage: `scripts/check-secrets.sh` scans every tracked and untracked file that is not ignored.
# `scripts/check-secrets.sh --staged` scans the staged version of each staged file, which is what the
# pre-commit hook runs.
# Exit status is 0 when clean, 1 when something was found and 2 on a usage error.

set -euo pipefail

# PATTERNS
# Each entry is a label, a tab, then an extended regular expression. The patterns are written so that this
# file never matches itself.
PATTERNS=$(cat <<'EOF'
n8n encryption key	N8N_ENCRYPTION_KEY[=][^[:space:]$]{8,}
Google API key	AIza[0-9A-Za-z_-]{35}
Google OAuth client secret	GOCSPX-[0-9A-Za-z_-]{20,}
OAuth client secret value	client_secret["']?[[:space:]]*[:=][[:space:]]*["']?[0-9A-Za-z_-]{10,}
OAuth refresh token value	refresh_token["']?[[:space:]]*[:=][[:space:]]*["']?[0-9A-Za-z_./-]{10,}
Google OAuth access token	ya29\.[0-9A-Za-z_-]{20,}
private key block	BEGIN( [A-Z]+)? PRIVATE KEY
EOF
)

# Any address outside the reserved example domains counts as personal data.
EMAIL_PATTERN='[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}'
ALLOWED_EMAIL_PATTERN='@([A-Za-z0-9-]+\.)*example\.(com|org|net)$'

# The encryption key placeholder in `.env.example` is allowed.
PLACEHOLDER_PATTERN='replace-with-'

# File names that must never be committed, whatever they contain.
FORBIDDEN_NAMES='(^|/)(\.env|.*\.env\.local|.*\.pem|.*\.key|.*\.p12|client_secret.*\.json|credentials.*\.json)$'

main() {
  local mode
  mode=$(parse_mode "$@")
  cd "$(git rev-parse --show-toplevel)"

  local files findings
  files=$(list_files "$mode")
  findings=$(scan_files "$mode" "$files")
  report "$findings"
}

parse_mode() {
  case "${1:-}" in
    "") echo "all" ;;
    --staged) echo "staged" ;;
    *) echo "usage: $0 [--staged]" >&2; exit 2 ;;
  esac
}

list_files() {
  if [[ "$1" == "staged" ]]; then
    git diff --cached --name-only --diff-filter=ACMR
  else
    git ls-files --cached --others --exclude-standard
  fi
}

scan_files() {
  local mode="$1" files="$2" file
  [[ -z "$files" ]] && return 0
  while IFS= read -r file; do
    check_name "$file"
    read_file "$mode" "$file" | scan_content "$file"
  done <<< "$files"
}

check_name() {
  if [[ "$1" =~ $FORBIDDEN_NAMES ]]; then
    printf '%s\tforbidden file name\n' "$1"
  fi
}

# The staged mode reads the index, so a secret removed from the working tree but still staged is caught.
read_file() {
  if [[ "$1" == "staged" ]]; then
    git show ":$2" 2>/dev/null || true
  elif [[ -f "$2" ]]; then
    cat -- "$2"
  fi
}

scan_content() {
  local file="$1" content
  content=$(cat)
  [[ -z "$content" ]] && return 0
  is_binary "$content" && return 0
  scan_patterns "$file" "$content"
  scan_emails "$file" "$content"
}

is_binary() {
  ! printf '%s' "$1" | grep -qI .
}

scan_patterns() {
  local file="$1" content="$2" label pattern line
  while IFS=$'\t' read -r label pattern; do
    while IFS= read -r line; do
      [[ -n "$line" ]] && printf '%s:%s\t%s\n' "$file" "$line" "$label"
    done < <(printf '%s\n' "$content" | grep -nE -- "$pattern" | grep -vE -- "$PLACEHOLDER_PATTERN" | cut -d: -f1)
  done <<< "$PATTERNS"
}

scan_emails() {
  local file="$1" content="$2" line address
  while IFS=: read -r line address; do
    if [[ -n "$address" ]] && ! [[ "$address" =~ $ALLOWED_EMAIL_PATTERN ]]; then
      printf '%s:%s\temail address outside example domains\n' "$file" "$line"
    fi
  done < <(printf '%s\n' "$content" | grep -noE -- "$EMAIL_PATTERN" || true)
}

report() {
  if [[ -z "$1" ]]; then
    echo "check-secrets: clean"
    return 0
  fi
  echo "check-secrets: possible secrets or personal data found" >&2
  printf '%s\n' "$1" | sort -u >&2
  exit 1
}

main "$@"
