#!/command/with-contenv sh
set -eu

LC_ALL=C
api_server_key="${API_SERVER_KEY:-}"
if [ "${#api_server_key}" -lt 16 ]; then
  echo "[persona-hermes] API_SERVER_KEY must be configured with at least 16 characters before startup." >&2
  exit 1
fi
key_lower=$(printf '%s' "$api_server_key" | tr '[:upper:]' '[:lower:]')
case "$key_lower" in
  *[![:graph:]]*)
    echo "[persona-hermes] API_SERVER_KEY must contain only printable ASCII without whitespace." >&2
    exit 1
    ;;
  *replace*|*placeholder*|*changeme*|*change-me*|your_bot_token_here|sk-your_key_here|sk-your_deepseek_key_here|your_key_here)
    echo "[persona-hermes] Replace the example API_SERVER_KEY with a random secret before startup." >&2
    exit 1
    ;;
esac

set_hermes_config() {
  /command/s6-setuidgid hermes env HOME="${HERMES_HOME:-/opt/data}" \
    /opt/hermes/.venv/bin/hermes config set "$1" "$2"
}

set_hermes_config memory.memory_enabled false
set_hermes_config memory.user_profile_enabled false
# Do not send Persona conversations to an auxiliary model for session titles.
set_hermes_config auxiliary.title_generation.enabled false
set_hermes_config agent.disabled_toolsets '[memory]'
# Persona owns message provenance and memory review. The Hermes API Server is
# only an inference backend and gets no MCP or persisted chat platform.
set_hermes_config platform_toolsets.api_server '[no_mcp]'
set_hermes_config platforms.telegram.enabled false
set_hermes_config platform_toolsets.telegram '[]'
set_hermes_config TELEGRAM_BOT_TOKEN ""
