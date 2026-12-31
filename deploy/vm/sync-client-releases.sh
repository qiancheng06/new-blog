#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat >&2 <<'EOF'
Usage:
  sync-client-releases.sh <staging_dir> <target_releases_dir>
  sync-client-releases.sh --staging-dir <dir> --target-dir <dir> [--request publish|rollback|joint <android_version_or_empty> <windows_version_or_empty>]
EOF
  exit 2
}

staging_dir=""
target_dir=""
positional=()
operation=""
declare -A requested=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --request)
      [[ $# -ge 4 && ( "$2" == publish || "$2" == rollback || "$2" == joint ) ]] || usage
      [[ -n "$3" || -n "$4" ]] || usage
      operation="$2"
      requested[android]="$3"
      requested[windows]="$4"
      shift 4
      ;;
    --staging-dir)
      [[ $# -ge 2 ]] || usage
      staging_dir="$2"
      shift 2
      ;;
    --staging-dir=*)
      staging_dir="${1#*=}"
      shift
      ;;
    --target-dir)
      [[ $# -ge 2 ]] || usage
      target_dir="$2"
      shift 2
      ;;
    --target-dir=*)
      target_dir="${1#*=}"
      shift
      ;;
    -h|--help)
      usage
      ;;
    -*)
      echo "Unknown option: $1" >&2
      usage
      ;;
    *)
      positional+=("$1")
      shift
      ;;
  esac
done

if [[ ${#positional[@]} -gt 0 ]]; then
  if [[ -z "$staging_dir" && ${#positional[@]} -ge 1 ]]; then
    staging_dir="${positional[0]}"
  fi
  if [[ -z "$target_dir" && ${#positional[@]} -ge 2 ]]; then
    target_dir="${positional[1]}"
  fi
  if [[ ${#positional[@]} -gt 2 ]]; then
    usage
  fi
fi

if [[ -z "$staging_dir" || -z "$target_dir" ]]; then
  usage
fi

if [[ ! -d "$staging_dir" ]]; then
  echo "ERROR: staging directory does not exist: $staging_dir" >&2
  exit 1
fi

validator_runtime=""
if command -v node >/dev/null 2>&1 && node -v >/dev/null 2>&1; then
  validator_runtime="node"
elif command -v python3 >/dev/null 2>&1 && python3 --version >/dev/null 2>&1; then
  validator_runtime="python3"
else
  echo "ERROR: neither node nor python3 is available to validate release manifests" >&2
  exit 1
fi

to_runtime_path() {
  local path="$1"
  if [[ "$validator_runtime" == "node" ]] && command -v cygpath >/dev/null 2>&1; then
    cygpath -w "$path"
  else
    printf '%s' "$path"
  fi
}

validate_platform_staging() {
  local platform="$1"
  local platform_dir="$2"
  local runtime_dir
  runtime_dir="$(to_runtime_path "$platform_dir")"

  if [[ "$validator_runtime" == "node" ]]; then
    node - "$platform" "$runtime_dir" <<'NODE'
const crypto = require("node:crypto")
const fs = require("node:fs")
const path = require("node:path")

const [expectedPlatform, platformDir] = process.argv.slice(2)
const fail = (msg) => {
  console.error(`ERROR [${expectedPlatform}]: ${msg}`)
  process.exit(1)
}

const manifestPath = path.join(platformDir, "manifest.json")
let manifestStat
try {
  manifestStat = fs.lstatSync(manifestPath)
} catch {
  fail(`manifest.json not found in ${platformDir}`)
}
if (!manifestStat.isFile()) {
  fail("manifest.json must be a regular file")
}

let manifest
try {
  manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"))
} catch (err) {
  fail(`manifest.json is not valid JSON: ${err.message}`)
}

if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
  fail("manifest.json must be a JSON object")
}
if (manifest.schemaVersion !== 1) {
  fail(`unsupported schemaVersion: ${String(manifest.schemaVersion)}`)
}
if (manifest.platform !== expectedPlatform) {
  fail(`platform mismatch: expected ${expectedPlatform}, got ${String(manifest.platform)}`)
}
if (manifest.appName !== "today") {
  fail(`appName must be "today", got ${String(manifest.appName)}`)
}
if (
  typeof manifest.version !== "string" ||
  manifest.version.trim().length === 0 ||
  manifest.version.length > 64 ||
  /[\r\n\0]/.test(manifest.version)
) {
  fail("version must be a non-empty single-line string (<= 64 chars)")
}
if (!Number.isInteger(manifest.versionCode) || manifest.versionCode < 1) {
  fail("versionCode must be a positive integer")
}
if (
  typeof manifest.fileName !== "string" ||
  !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(manifest.fileName) ||
  manifest.fileName.includes("..")
) {
  fail(`unsafe fileName: ${String(manifest.fileName)}`)
}
if (expectedPlatform === "android" && !manifest.fileName.endsWith(".apk")) {
  fail(`android fileName must end with .apk: ${manifest.fileName}`)
}
if (
  expectedPlatform === "windows" &&
  !manifest.fileName.endsWith(".exe") &&
  !manifest.fileName.endsWith(".msi")
) {
  fail(`windows fileName must end with .exe or .msi: ${manifest.fileName}`)
}
if (typeof manifest.contentType !== "string" || manifest.contentType.trim().length === 0) {
  fail("contentType must be a non-empty string")
}
if (!Number.isInteger(manifest.sizeBytes) || manifest.sizeBytes <= 0) {
  fail("sizeBytes must be a positive integer")
}
if (typeof manifest.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(manifest.sha256)) {
  fail("sha256 must be a 64-character lowercase hex string")
}
if (typeof manifest.publishedAt !== "string" || manifest.publishedAt.trim().length === 0) {
  fail("publishedAt must be a non-empty string")
}
if (typeof manifest.changelog !== "string" || manifest.changelog.length > 2000) {
  fail("changelog must be a string (<= 2000 chars)")
}
if (!Number.isInteger(manifest.minSupportedVersionCode) || manifest.minSupportedVersionCode < 1) {
  fail("minSupportedVersionCode must be a positive integer")
}

const binPath = path.join(platformDir, manifest.fileName)
let binStat
try {
  binStat = fs.lstatSync(binPath)
} catch {
  fail(`installer binary not found: ${manifest.fileName}`)
}
if (!binStat.isFile()) {
  fail(`installer binary must be a regular file: ${manifest.fileName}`)
}
if (binStat.size !== manifest.sizeBytes) {
  fail(`sizeBytes mismatch for ${manifest.fileName}: manifest=${manifest.sizeBytes}, actual=${binStat.size}`)
}

const hash = crypto.createHash("sha256")
const fd = fs.openSync(binPath, "r")
try {
  const buf = Buffer.allocUnsafe(1024 * 1024)
  let bytesRead = 0
  while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
    hash.update(buf.subarray(0, bytesRead))
  }
} finally {
  fs.closeSync(fd)
}
const actualSha256 = hash.digest("hex")
if (actualSha256 !== manifest.sha256) {
  fail(`sha256 mismatch for ${manifest.fileName}: manifest=${manifest.sha256}, actual=${actualSha256}`)
}

process.stdout.write(
  [manifest.fileName, manifest.version, String(manifest.versionCode), String(manifest.sizeBytes), manifest.sha256].join("\n") + "\n",
)
NODE
  else
    python3 - "$platform" "$runtime_dir" <<'PY'
import hashlib
import json
import os
import re
import stat
import sys

expected_platform, platform_dir = sys.argv[1], sys.argv[2]

def fail(msg):
    sys.stderr.write(f"ERROR [{expected_platform}]: {msg}\n")
    sys.exit(1)

manifest_path = os.path.join(platform_dir, "manifest.json")
try:
    manifest_stat = os.lstat(manifest_path)
except OSError:
    fail(f"manifest.json not found in {platform_dir}")
if not stat.S_ISREG(manifest_stat.st_mode):
    fail("manifest.json must be a regular file")

try:
    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)
except Exception as exc:
    fail(f"manifest.json is not valid JSON: {exc}")

if not isinstance(manifest, dict):
    fail("manifest.json must be a JSON object")

def is_int(val):
    return isinstance(val, int) and not isinstance(val, bool)

if not is_int(manifest.get("schemaVersion")) or manifest.get("schemaVersion") != 1:
    fail(f"unsupported schemaVersion: {manifest.get('schemaVersion')}")
if manifest.get("platform") != expected_platform:
    fail(f"platform mismatch: expected {expected_platform}, got {manifest.get('platform')}")
if manifest.get("appName") != "today":
    fail(f"appName must be \"today\", got {manifest.get('appName')}")

version = manifest.get("version")
if not isinstance(version, str) or not version.strip() or len(version) > 64 or any(c in version for c in ("\r", "\n", "\0")):
    fail("version must be a non-empty single-line string (<= 64 chars)")

version_code = manifest.get("versionCode")
if not is_int(version_code) or version_code < 1:
    fail("versionCode must be a positive integer")

file_name = manifest.get("fileName")
if not isinstance(file_name, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", file_name) or ".." in file_name:
    fail(f"unsafe fileName: {file_name}")
if expected_platform == "android" and not file_name.endswith(".apk"):
    fail(f"android fileName must end with .apk: {file_name}")
if expected_platform == "windows" and not (file_name.endswith(".exe") or file_name.endswith(".msi")):
    fail(f"windows fileName must end with .exe or .msi: {file_name}")

content_type = manifest.get("contentType")
if not isinstance(content_type, str) or not content_type.strip():
    fail("contentType must be a non-empty string")

size_bytes = manifest.get("sizeBytes")
if not is_int(size_bytes) or size_bytes <= 0:
    fail("sizeBytes must be a positive integer")

sha256 = manifest.get("sha256")
if not isinstance(sha256, str) or not re.fullmatch(r"[0-9a-f]{64}", sha256):
    fail("sha256 must be a 64-character lowercase hex string")

published_at = manifest.get("publishedAt")
if not isinstance(published_at, str) or not published_at.strip():
    fail("publishedAt must be a non-empty string")

changelog = manifest.get("changelog")
if not isinstance(changelog, str) or len(changelog) > 2000:
    fail("changelog must be a string (<= 2000 chars)")

min_supported = manifest.get("minSupportedVersionCode")
if not is_int(min_supported) or min_supported < 1:
    fail("minSupportedVersionCode must be a positive integer")

bin_path = os.path.join(platform_dir, file_name)
try:
    bin_stat = os.lstat(bin_path)
except OSError:
    fail(f"installer binary not found: {file_name}")
if not stat.S_ISREG(bin_stat.st_mode):
    fail(f"installer binary must be a regular file: {file_name}")
if bin_stat.st_size != size_bytes:
    fail(f"sizeBytes mismatch for {file_name}: manifest={size_bytes}, actual={bin_stat.st_size}")

hasher = hashlib.sha256()
with open(bin_path, "rb") as f:
    while True:
        chunk = f.read(1024 * 1024)
        if not chunk:
            break
        hasher.update(chunk)
actual_sha256 = hasher.hexdigest()
if actual_sha256 != sha256:
    fail(f"sha256 mismatch for {file_name}: manifest={sha256}, actual={actual_sha256}")

sys.stdout.write("\n".join([file_name, version, str(version_code), str(size_bytes), sha256]) + "\n")
PY
  fi
}

# Phase 1: Validate all present platforms before mutating target_dir.
platforms_to_publish=()
declare -A sources=()
declare -A old_files=()
declare -A old_versions=()
declare -A validated_file_name=()
declare -A validated_version=()
declare -A validated_version_code=()
declare -A validated_size_bytes=()
declare -A validated_sha256=()

for platform in android windows; do
  platform_staging="$staging_dir/$platform"
  if [[ -n "$operation" ]]; then
    expected="${requested[$platform]}"
    if [[ -z "$expected" ]]; then
      [[ ! -e "$platform_staging" ]] || { echo "Unexpected $platform artifact" >&2; exit 1; }
      continue
    fi
    [[ "$expected" =~ ^(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]?)\.(0|[1-9][0-9]?)$ ]] || usage
    expected_code=$(( BASH_REMATCH[1] * 10000 + BASH_REMATCH[2] * 100 + BASH_REMATCH[3] ))
    if [[ "$operation" == rollback ]]; then
      platform_staging="$target_dir/.history/$platform/$expected"
    fi
  elif [[ ! -e "$platform_staging" ]]; then
    continue
  fi
  sources[$platform]="$platform_staging"
  if [[ ! -d "$platform_staging" ]]; then
    echo "ERROR: staging path is not a directory: $platform_staging" >&2
    exit 1
  fi

  validation_output="$(validate_platform_staging "$platform" "$platform_staging")"
  mapfile -t fields <<< "$validation_output"
  if [[ ${#fields[@]} -ne 5 ]]; then
    echo "ERROR: unexpected validation output for $platform" >&2
    exit 1
  fi

  if [[ -n "$operation" ]]; then
    if [[ "${fields[1]}" != "$expected" || "${fields[2]}" != "$expected_code" ]]; then
      echo "Unexpected $platform version or versionCode" >&2
      exit 1
    fi
    live="$target_dir/$platform"
    highest=0
    if [[ -e "$live/manifest.json" ]]; then
      if current="$(validate_platform_staging "$platform" "$live")"; then
        mapfile -t previous <<< "$current"
        [[ "${previous[1]}" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 1
        highest="${previous[2]}"
        old_files[$platform]="${previous[0]}"
        old_versions[$platform]="${previous[1]}"
      elif [[ "$operation" != rollback ]]; then
        exit 1
      else
        echo "Restoring $platform without archiving corrupt live files" >&2
      fi
    fi
    # Devices may still run a withdrawn build. Never reuse its versionCode.
    for archive in "$target_dir/.history/$platform"/*; do
      [[ -d "$archive" && "${archive##*/}" =~ ^(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]?)\.(0|[1-9][0-9]?)$ ]] || continue
      archived_code=$(( BASH_REMATCH[1] * 10000 + BASH_REMATCH[2] * 100 + BASH_REMATCH[3] ))
      if (( archived_code > highest )); then highest="$archived_code"; fi
    done
    if [[ "$operation" != rollback && "$highest" -ge "$expected_code" ]]; then
      if [[ "$operation" == joint ]]; then
        echo "Keeping $platform (joint version $expected is not newer than versionCode $highest)"
        continue
      fi
      echo "Refusing non-increasing $platform release" >&2
      exit 1
    fi
  fi

  platforms_to_publish+=("$platform")
  validated_file_name["$platform"]="${fields[0]}"
  validated_version["$platform"]="${fields[1]}"
  validated_version_code["$platform"]="${fields[2]}"
  validated_size_bytes["$platform"]="${fields[3]}"
  validated_sha256["$platform"]="${fields[4]}"
done

if [[ ${#platforms_to_publish[@]} -eq 0 ]]; then
  if [[ "$operation" == joint ]]; then exit 0; fi
  echo "ERROR: no supported platform directories (android, windows) found under $staging_dir" >&2
  exit 1
fi

# Phase 2: Atomically stage and publish each validated platform.
active_tmp_dir=""
cleanup_tmp() {
  if [[ -n "$active_tmp_dir" && -d "$active_tmp_dir" ]]; then
    rm -rf -- "$active_tmp_dir"
  fi
}
trap cleanup_tmp EXIT

mkdir -p -- "$target_dir"
chmod 0755 -- "$target_dir" 2>/dev/null || true
if [[ "$(id -u)" -eq 0 ]]; then
  chown 1000:1000 -- "$target_dir" 2>/dev/null || true
fi

shopt -s nullglob

for platform in "${platforms_to_publish[@]}"; do
  platform_staging="${sources[$platform]}"
  target_platform_dir="$target_dir/$platform"
  file_name="${validated_file_name[$platform]}"
  version="${validated_version[$platform]}"
  version_code="${validated_version_code[$platform]}"
  size_bytes="${validated_size_bytes[$platform]}"
  sha256="${validated_sha256[$platform]}"

  mkdir -p -- "$target_platform_dir"
  chmod 0755 -- "$target_platform_dir" 2>/dev/null || true
  if [[ "$(id -u)" -eq 0 ]]; then
    chown 1000:1000 -- "$target_platform_dir" 2>/dev/null || true
  fi

  active_tmp_dir="${target_platform_dir}/.tmp.$$"
  rm -rf -- "$active_tmp_dir"
  mkdir -p -- "$active_tmp_dir"

  cp -- "$platform_staging/$file_name" "$active_tmp_dir/$file_name"
  cp -- "$platform_staging/manifest.json" "$active_tmp_dir/manifest.json"
  chmod 0644 -- "$active_tmp_dir/$file_name" "$active_tmp_dir/manifest.json"
  if [[ "$(id -u)" -eq 0 ]]; then
    chown 1000:1000 -- "$active_tmp_dir/$file_name" "$active_tmp_dir/manifest.json" 2>/dev/null || true
  fi

  # Keep the original manifest and bytes together, outside the live catalog.
  if [[ -n "${old_files[$platform]:-}" ]]; then
    history="$target_dir/.history/$platform"
    archive="$history/${old_versions[$platform]}"
    if [[ ! -e "$archive" ]]; then
      mkdir -p -- "$history" "$active_tmp_dir/archive"
      cp -- "$target_platform_dir/manifest.json" "$target_platform_dir/${old_files[$platform]}" "$active_tmp_dir/archive/"
      mv -T -- "$active_tmp_dir/archive" "$archive"
    fi
  fi

  # Atomic rename on the same filesystem: publish binary first, then manifest.json.
  mv -f -- "$active_tmp_dir/$file_name" "$target_platform_dir/$file_name"
  mv -f -- "$active_tmp_dir/manifest.json" "$target_platform_dir/manifest.json"
  rmdir -- "$active_tmp_dir"
  active_tmp_dir=""

  # Remove stale installers from earlier releases in this platform directory.
  for existing_file in "$target_platform_dir"/*.apk "$target_platform_dir"/*.exe "$target_platform_dir"/*.msi; do
    if [[ "$(basename -- "$existing_file")" != "$file_name" ]]; then
      rm -f -- "$existing_file"
    fi
  done

  echo "Published client release: platform=${platform} version=${version} versionCode=${version_code} file=${file_name} sizeBytes=${size_bytes} sha256=${sha256:0:12}..."
done
