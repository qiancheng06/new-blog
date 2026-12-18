#!/usr/bin/env bash
set -euo pipefail

release_tag="${1:-}"
if [[ ! "$release_tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "release tag must match vMAJOR.MINOR.PATCH" >&2
  exit 2
fi

version="${release_tag#v}"
repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
compose_file="$repository_root/deploy/nas/compose.yaml"
compose_tunnel_file="$repository_root/deploy/nas/compose.existing-tunnel.yaml"
runtime_env_file="${PERSONA_RUNTIME_ENV_FILE:-/etc/persona/runtime.env}"
image_repository="${PERSONA_IMAGE_REPOSITORY:-ghcr.io/${GITHUB_REPOSITORY_OWNER:-qiancheng06}/persona-nas}"
image="${image_repository}:${version}"
compose_project="${PERSONA_COMPOSE_PROJECT:-persona-nas}"
lock_file="${PERSONA_DEPLOY_LOCK_FILE:-/tmp/persona-deploy.lock}"
backup_label="pre-${release_tag}"
backup_label_sanitized="${backup_label//./-}"

if [[ ! -r "$runtime_env_file" ]]; then
  echo "runtime env file is not readable: $runtime_env_file" >&2
  exit 1
fi
if [[ ! -f "$compose_file" || ! -f "$compose_tunnel_file" ]]; then
  echo "Compose files are missing under $repository_root" >&2
  exit 1
fi

mkdir -p "$(dirname -- "$lock_file")"
exec 9>"$lock_file"
if ! flock -n 9; then
  echo "another Persona deployment is already running" >&2
  exit 1
fi

read_env_value() {
  local file="$1"
  local key="$2"
  local line value=""
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    [[ "$line" =~ ^[[:space:]]*# ]] && continue
    if [[ "$line" =~ ^[[:space:]]*${key}[[:space:]]*=(.*)$ ]]; then
      value="${BASH_REMATCH[1]}"
      value="${value#"${value%%[![:space:]]*}"}"
      value="${value%"${value##*[![:space:]]}"}"
      if [[ "$value" =~ ^\"(.*)\"$ || "$value" =~ ^\'(.*)\'$ ]]; then
        value="${BASH_REMATCH[1]}"
      fi
    fi
  done < "$file"
  printf '%s' "$value"
}

compose=(
  docker compose
  --project-name "$compose_project"
  --env-file "$runtime_env_file"
  -f "$compose_file"
  -f "$compose_tunnel_file"
)

llm_provider="$(read_env_value "$runtime_env_file" "LLM_PROVIDER")"
llm_provider="${llm_provider:-deepseek}"

prev_container_id="$("${compose[@]}" ps -q persona-api 2>/dev/null || true)"
prev_image=""
if [[ -n "$prev_container_id" ]]; then
  prev_image="$(docker inspect --format '{{.Config.Image}}' "$prev_container_id" 2>/dev/null || true)"
fi

deploy_started=false
print_rollback_instructions() {
  local rollback_image="${prev_image:-${image_repository}:<previous-version>}"
  cat >&2 <<EOF

=== ROLLBACK INSTRUCTIONS (DATA VOLUMES LEFT UNTOUCHED) ===
Deployment of ${release_tag} (${image}) failed after service rollout started.
Do NOT delete or mutate SQLite data/backup volumes.

1. Roll back containers to the previous image (${prev_image:-none detected; specify previous version}):
   PERSONA_IMAGE="${rollback_image}" docker compose \\
     --project-name "${compose_project}" \\
     --env-file "${runtime_env_file}" \\
     -f "${compose_file}" \\
     -f "${compose_tunnel_file}" \\
     up -d --no-build --wait --wait-timeout 180

2. Pre-release SQLite backup label created before rollout:
   ${backup_label} (file pattern: persona-*-${backup_label_sanitized}.sqlite)
   If database restoration is also required, follow docs/05-infra/sqlite-backup-restore.md.
===========================================================
EOF
}

on_exit() {
  local exit_code=$?
  if [[ $exit_code -ne 0 && "$deploy_started" == "true" ]]; then
    print_rollback_instructions
  fi
}
trap on_exit EXIT

echo "Deploying $image from $release_tag (previous image: ${prev_image:-none}, LLM_PROVIDER=$llm_provider)"
echo "Creating pre-release SQLite backup ($backup_label)"
PERSONA_BACKUP_LABEL="$backup_label" "${compose[@]}" --profile maintenance run --rm backup

echo "Pulling immutable image"
PERSONA_IMAGE="$image" "${compose[@]}" --profile maintenance pull

echo "Starting services without a local build"
deploy_started=true
PERSONA_IMAGE="$image" "${compose[@]}" up -d --no-build --wait --wait-timeout 180

health_status() {
  local service="$1"
  shift
  local container_id
  container_id="$(PERSONA_IMAGE="$image" "${compose[@]}" "$@" ps -q "$service")"
  [[ -n "$container_id" ]] || return 1
  docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$container_id"
}

for service in persona-api workspace gateway; do
  status="$(health_status "$service" || echo "not_running")"
  if [[ "$status" != "healthy" ]]; then
    echo "$service is not healthy: $status" >&2
    PERSONA_IMAGE="$image" "${compose[@]}" ps >&2 || true
    exit 1
  fi
done

if [[ "$llm_provider" == "hermes" ]]; then
  echo "Checking hermes-agent health (LLM_PROVIDER=hermes)"
  hermes_status="$(health_status hermes-agent --profile hermes || echo "not_running")"
  if [[ "$hermes_status" != "healthy" ]]; then
    cat >&2 <<EOF
ERROR: LLM_PROVIDER=hermes is configured in ${runtime_env_file}, but hermes-agent is not healthy (status: ${hermes_status}).
Refusing to mark deploy successful to prevent silent broken chat.
Start and verify hermes-agent first (see deploy.md 方案三 / docs/02-persona/hermes-migration.md):
  docker compose --project-name "${compose_project}" --env-file "${runtime_env_file}" \\
    -f "${compose_file}" -f "${compose_tunnel_file}" \\
    --profile hermes up -d --build --wait hermes-agent
Or switch LLM_PROVIDER=deepseek in ${runtime_env_file} and redeploy.
EOF
    PERSONA_IMAGE="$image" "${compose[@]}" --profile hermes ps >&2 || true
    exit 1
  fi
fi

check_http_ok() {
  local service="$1"
  local url="$2"
  PERSONA_IMAGE="$image" "${compose[@]}" exec -T "$service" node -e \
    "fetch(process.argv[1]).then(r=>{if(r.status!==200){console.error(process.argv[1]+' returned HTTP '+r.status);process.exit(1)}}).catch(e=>{console.error(process.argv[1]+' failed: '+e.message);process.exit(1)})" \
    "$url"
}

echo "Checking internal HTTP endpoints"
# Persona API: GET /health, /api/status, /api/reviews/daily, and /api/orca/snapshot all return HTTP 200
# on internal requests (no Origin header), regardless of whether ORCA_SYNC_TOKEN is set.
for path in /health /api/status /api/reviews/daily /api/orca/snapshot; do
  check_http_ok persona-api "http://127.0.0.1:3001${path}"
done

for path in / /calendar /system; do
  check_http_ok workspace "http://127.0.0.1:5173${path}"
done

PERSONA_IMAGE="$image" "${compose[@]}" exec -T gateway wget -q --spider http://127.0.0.1/healthz

installed_versions="$(PERSONA_IMAGE="$image" "${compose[@]}" exec -T workspace node -e \
  "const fs=require('node:fs');const v=p=>JSON.parse(fs.readFileSync('./node_modules/'+p+'/package.json','utf8')).version;console.log('next='+v('next')+' vite='+v('vite')+' zod='+v('zod'))")"
echo "Installed package versions (P0-04): $installed_versions"

digest="$(docker image inspect "$image" --format '{{index .RepoDigests 0}}' 2>/dev/null || true)"
if [[ -z "$digest" ]]; then
  digest="$(docker image inspect "$image" --format '{{.Id}}')"
fi
deploy_started=false
echo "Deployment successful: release=$release_tag image=$image prev_image=${prev_image:-none} digest=$digest backup=$backup_label packages=($installed_versions)"
