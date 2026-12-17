# N5 Pro Deployment

> For the unified topology table, single-source-of-truth directories, one-command health check (`npm.cmd run check:ops:nas`), and the 3 standard command sets, see [deploy.md](../../deploy.md). For SQLite restore & rollback steps, see [docs/05-infra/sqlite-backup-restore.md](../../docs/05-infra/sqlite-backup-restore.md).

This stack runs the Workspace and Persona API behind one Caddy origin. The
recommended setup reuses the existing iKuai Cloudflare Tunnel: Cloudflare
routes a hostname to the PVE VM fixed LAN address and the VM publishes only
the Caddy port. Persona port `3001` is never published.

## 1. Prepare Cloudflare

1. Reuse the existing iKuai Tunnel and add a hostname such as `persona.<your-domain>`.
2. Point it to `http://<PVE_VM_LAN_IP>:8080`.
3. Create a Self-hosted Access application for the same hostname.
4. Add GitHub as the identity provider and allow only the intended GitHub user.
5. Do not start the `cloudflared` service in this VM; the iKuai connector already owns the Tunnel.

The alternative dedicated-connector mode remains available with the
`dedicated-tunnel` Compose profile. Do not run both connectors for the same
hostname unless both can reach the same origin.

## 2. Prepare N5 Pro

Clone a clean tagged commit, then create local directories on SSD storage:

```bash
mkdir -p /volume1/docker/persona/data
mkdir -p /volume1/docker/persona/backups
chown -R 1000:1000 /volume1/docker/persona/data /volume1/docker/persona/backups
cp deploy/nas/.env.example deploy/nas/.env
chmod 600 deploy/nas/.env
```

Edit `deploy/nas/.env` with the exact public origin (`PERSONA_ALLOWED_ORIGINS`),
`PERSONA_GATEWAY_BIND_IP`, and real model credentials (leave `CLOUDFLARE_TUNNEL_TOKEN`
empty when reusing the existing iKuai Tunnel). If the storage root differs from
`/volume1`, use its absolute local path (e.g., `/srv/persona/...` on a PVE VM).
Do not use an SMB or NFS mount for the live SQLite directory.

## 3. Build and start

```bash
docker compose --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml \
  -f deploy/nas/compose.existing-tunnel.yaml config --quiet
docker compose --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml \
  -f deploy/nas/compose.existing-tunnel.yaml build
docker compose --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml \
  -f deploy/nas/compose.existing-tunnel.yaml up -d
docker compose --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml \
  -f deploy/nas/compose.existing-tunnel.yaml ps
```

The first start creates an empty `persona-os.db`. Run the one-command NAS health check:

```bash
node deploy/ops-health.mjs --mode nas --env-file deploy/nas/.env
```

Then open `https://<your-domain>/calendar` (for example `https://workbench.knotcloud.site/calendar`) and complete Cloudflare Access login.

The Workspace's **工具 → 视频知识提炼器** entry points to a separate Docker
service; it is not bundled into the Persona image. Set
`NEXT_PUBLIC_VIDEO_NOTES_URL` in `deploy/nas/.env` to that service's user-reachable
HTTPS URL, protect the host with Cloudflare Access, then rebuild the Workspace
image so the configured URL is included in the browser app. The compose default
`http://127.0.0.1:43827` is only for local development and is not a NAS URL.

## 4. Backup and upgrade

Schedule this command once per day in the NAS task scheduler:

```bash
docker compose --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml \
  -f deploy/nas/compose.existing-tunnel.yaml \
  --profile maintenance run --rm backup
```

Before an image upgrade, set `PERSONA_BACKUP_LABEL=pre-upgrade` in the command
environment and run the same backup service. Keep the `data` volume when rolling
back an image.

## 5. Model and Obsidian configuration

The NAS runtime uses the configured real model and does not use `mock`. Set
`LLM_PROVIDER`, `LLM_MODEL` and `OPENAI_API_KEY` to the server model values.
The current foreground provider is DeepSeek-compatible; dedicated
OpenAI-compatible analysis jobs can use `PERSONA_ANALYSIS_ENDPOINT` and its
corresponding model/key fields.

Obsidian Snapshot can remain disabled until a NAS-local Vault is mounted.
Browser custom API keys remain session-only and are not written to SQLite.

## 6. Optional Hermes Agent runtime

To route Persona's chat and background analysis through Hermes, follow
[`docs/02-persona/hermes-migration.md`](../../docs/02-persona/hermes-migration.md).
The optional `hermes` profile runs Hermes on a separate Docker network shared
only with Persona API. No port is published. Hermes can reach its configured
upstream model. Keep its profile directory private and dedicated to Persona.
Generate a random `HERMES_API_KEY` with `openssl rand -hex 32` and keep it in the
protected Compose env file. Use `config --quiet` to avoid printing credentials.

Compose builds a derived image from a pinned release digest. Its s6 init hook
disables Hermes memory, auxiliary title generation, API tools, MCP and Telegram
before startup. A failed hook stops the container. Persona receives Telegram
updates and creates source Events and memory proposals.

VM releases pull the Persona image and run Compose with `--no-build`. Before
switching the VM provider, build and start `hermes-agent` on that VM using
the release's Compose project, files and env file. Follow the setup steps in
the migration guide, then verify a chat request. Rebuild the local image when
the Hermes base image or startup script changes. Compose skips pulling this
image during CD. Leave the profile disabled for the default DeepSeek deployment.
