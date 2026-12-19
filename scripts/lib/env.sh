# SHARED ENVIRONMENT HELPERS
# Sourced by the import and export scripts. `.env` is parsed line by line and never sourced, so a value in it can
# never run as shell code. Each value the workflows need is checked against a strict pattern, which also keeps it
# safe to place inside JSON and a `sed` replacement.

read_env_value() {
  local key="$1" file="${2:-.env}" line value=""
  [[ -f "$file" ]] || { echo "Missing $file. Run scripts/init-env.sh first." >&2; exit 1; }
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    if [[ "$line" == "$key="* ]]; then
      value="${line#*=}"
    fi
  done < "$file"
  value="${value%\"}"
  value="${value#\"}"
  printf '%s' "$value"
}

require_value() {
  local key="$1" value="$2" pattern="$3"
  if [[ -z "$value" || "$value" == replace-with-* || "$value" == "you@example.com" ]]; then
    echo "Set $key in .env before running this script." >&2
    exit 1
  fi
  if ! [[ "$value" =~ $pattern ]]; then
    echo "$key in .env has an unexpected format." >&2
    exit 1
  fi
}

SHEET_ID_PATTERN='^[A-Za-z0-9_-]{20,128}$'
EMAIL_PATTERN='^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$'
MODEL_PATTERN='^[a-z0-9][a-z0-9.-]{0,63}$'

load_workflow_values() {
  SHEET_ID=$(read_env_value RECEIPTS_SHEET_ID)
  USER_EMAIL=$(read_env_value USER_EMAIL)
  GEMINI_MODEL=$(read_env_value GEMINI_MODEL)
  require_value RECEIPTS_SHEET_ID "$SHEET_ID" "$SHEET_ID_PATTERN"
  require_value USER_EMAIL "$USER_EMAIL" "$EMAIL_PATTERN"
  require_value GEMINI_MODEL "$GEMINI_MODEL" "$MODEL_PATTERN"
}
