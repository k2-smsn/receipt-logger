# SHARED CONTAINER HELPERS
# Sourced by the import and export scripts. Every command runs inside the n8n service of `docker-compose.yml`, as
# the container's own unprivileged user.

n8n_exec() {
  docker compose exec -T n8n "$@"
}

require_running_container() {
  if ! docker compose ps --status running --services 2>/dev/null | grep -qx n8n; then
    echo "The n8n container is not running. Start it with: docker compose up -d" >&2
    exit 1
  fi
}
