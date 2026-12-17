# SQLite 备份、恢复与回滚操作手册（P0-03）

本文记录 Persona SQLite 数据库的标准在线备份、隔离恢复验证、生产维护窗口恢复与失败回滚步骤，以及在隔离环境完成的 P0-03 演练实测证据。

> **核心原则**
> 1. Persona 使用 SQLite WAL 模式（`persona-os.db` + `-wal` + `-shm`）。在线备份必须使用 `deploy/nas/backup-sqlite.mjs`（内部调用 `better-sqlite3` 的 `await db.backup(...)`），**严禁直接 `cp` 正在写入的主库文件**。
> 2. 恢复前必须停止写入进程，并先归档故障现场的旧数据库文件，防止二次覆盖。
> 3. 恢复完成后必须通过 `PRAGMA integrity_check`、`PRAGMA foreign_key_check` 与 Persona API 实际读取验证，才视为恢复成功。

---

## 1. 在线一致性备份

### NAS / PVE VM 生产备份

```bash
# 每日例行备份（默认标签 daily，保留 30 天）
docker compose --project-name persona-nas --env-file /opt/persona/deploy/nas/.env \
  -f /opt/persona/deploy/nas/compose.yaml \
  -f /opt/persona/deploy/nas/compose.existing-tunnel.yaml \
  --profile maintenance run --rm backup

# 升级或变更前备份（自定义标签）
PERSONA_BACKUP_LABEL=pre-upgrade \
docker compose --project-name persona-nas --env-file /opt/persona/deploy/nas/.env \
  -f /opt/persona/deploy/nas/compose.yaml \
  -f /opt/persona/deploy/nas/compose.existing-tunnel.yaml \
  --profile maintenance run --rm backup
```

### 本地或隔离目录演练备份

`deploy/nas/backup-sqlite.mjs` 默认读取 `/app/data/persona-os.db` 并写入 `/app/backups`（兼容 Docker Compose），同时支持通过环境变量覆写路径用于隔离演练：

```powershell
$env:PERSONA_BACKUP_SOURCE_PATH = "C:\temp\source\persona-os.db"
$env:PERSONA_BACKUP_TARGET_DIR  = "C:\temp\backups"
$env:PERSONA_BACKUP_LABEL       = "drill"
node deploy/nas/backup-sqlite.mjs
```

---

## 2. 标准恢复步骤（PVE VM / NAS 维护窗口）

以下示例假设生产数据目录为 `/srv/persona/data`，备份目录为 `/srv/persona/backups`，目标恢复文件为 `$BACKUP_FILE`。

### Step 1：选定备份文件并先做离线完整性核查

```bash
export BACKUP_FILE="/srv/persona/backups/persona-<timestamp>-<label>.sqlite"
ls -lh "$BACKUP_FILE"

# 使用容器内 Node + better-sqlite3 对备份文件做只读完整性检查（不触碰生产库）
docker compose --project-name persona-nas --env-file /opt/persona/deploy/nas/.env \
  -f /opt/persona/deploy/nas/compose.yaml \
  -f /opt/persona/deploy/nas/compose.existing-tunnel.yaml \
  --profile maintenance run --rm --entrypoint node backup -e \
  "const D=require('better-sqlite3'); const db=new D('/app/backups/' + process.env.TARGET, {readonly:true}); console.log('integrity:', db.pragma('integrity_check',{simple:true}), 'fk_errors:', db.pragma('foreign_key_check').length); db.close();" \
  -e "" 2>/dev/null || \
docker run --rm -v /srv/persona/backups:/app/backups:ro "${PERSONA_IMAGE:-persona-nas:local}" \
  node -e "import('better-sqlite3').then(({default:D})=>{const db=new D('/app/backups/$(basename "$BACKUP_FILE")',{readonly:true}); console.log('integrity:', db.pragma('integrity_check',{simple:true}), 'fk_errors:', db.pragma('foreign_key_check').length); db.close();})"
```

确认输出 `integrity: ok fk_errors: 0` 后再继续。

### Step 2：停止应用容器（阻止并发写入）

```bash
docker compose --project-name persona-nas --env-file /opt/persona/deploy/nas/.env \
  -f /opt/persona/deploy/nas/compose.yaml \
  -f /opt/persona/deploy/nas/compose.existing-tunnel.yaml \
  stop persona-api workspace gateway
```

### Step 3：归档当前数据目录（为回滚保留现场）

```bash
export ROLLBACK_DIR="/srv/persona/backups/pre-restore-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$ROLLBACK_DIR"
cp -a /srv/persona/data/persona-os.db* "$ROLLBACK_DIR/"
ls -lh "$ROLLBACK_DIR"
```

### Step 4：清理旧 WAL/SHM 并写入目标备份

```bash
rm -f /srv/persona/data/persona-os.db /srv/persona/data/persona-os.db-wal /srv/persona/data/persona-os.db-shm
cp "$BACKUP_FILE" /srv/persona/data/persona-os.db
chown 1000:1000 /srv/persona/data/persona-os.db
chmod 640 /srv/persona/data/persona-os.db
```

> **重要**：恢复单文件备份时必须同时移除旧的 `-wal` 与 `-shm` 文件，否则 SQLite 重启时会把旧 WAL 重放到新恢复的库文件上导致数据损坏。

### Step 5：启动服务并执行健康与读取验证

```bash
docker compose --project-name persona-nas --env-file /opt/persona/deploy/nas/.env \
  -f /opt/persona/deploy/nas/compose.yaml \
  -f /opt/persona/deploy/nas/compose.existing-tunnel.yaml \
  up -d --no-build --wait

# 1. 容器内端点检查
docker compose --project-name persona-nas --env-file /opt/persona/deploy/nas/.env \
  -f /opt/persona/deploy/nas/compose.yaml \
  -f /opt/persona/deploy/nas/compose.existing-tunnel.yaml \
  exec -T persona-api node -e "Promise.all(['/health','/ready','/api/status','/api/events','/api/todos','/api/projects'].map(p=>fetch('http://127.0.0.1:3001'+p).then(r=>({p,status:r.status})))).then(r=>console.log(JSON.stringify(r)))"

# 2. 一键运维自检
node /opt/persona/deploy/ops-health.mjs --mode nas --env-file /opt/persona/deploy/nas/.env
```

---

## 3. 回滚步骤（恢复失败或版本不兼容时）

当新镜像启动失败或恢复后的数据库不符合预期时，按以下顺序回滚：

1. **停止写入服务**：
   ```bash
   docker compose --project-name persona-nas --env-file /opt/persona/deploy/nas/.env \
     -f /opt/persona/deploy/nas/compose.yaml \
     -f /opt/persona/deploy/nas/compose.existing-tunnel.yaml \
     stop persona-api workspace gateway
   ```
2. **还原 Step 3 归档的现场数据库**（包含主库及当时配对的 `-wal`/`-shm`，如存在）：
   ```bash
   rm -f /srv/persona/data/persona-os.db /srv/persona/data/persona-os.db-wal /srv/persona/data/persona-os.db-shm
   cp -a "$ROLLBACK_DIR"/persona-os.db* /srv/persona/data/
   chown -R 1000:1000 /srv/persona/data
   ```
3. **如为版本升级回滚，同时切回上一个已验证的不可变镜像版本**（不修改源码、不本地 `build`）：
   ```bash
   PERSONA_IMAGE="ghcr.io/qiancheng06/persona-nas:<上一个已验证版本>" \
   docker compose --project-name persona-nas --env-file /opt/persona/deploy/nas/.env \
     -f /opt/persona/deploy/nas/compose.yaml \
     -f /opt/persona/deploy/nas/compose.existing-tunnel.yaml \
     up -d --no-build --wait
   ```
4. **重新验证**：运行 `node /opt/persona/deploy/ops-health.mjs --mode nas --env-file /opt/persona/deploy/nas/.env`，并在浏览器验证 `/calendar`、`/ai` 与 `/ai/memory` 数据完整。

---

## 4. P0-03 隔离演练实测记录（2026-12-17）

- **演练基线**：`develop` (`1ccc1b3`) / 分支 `feat/sprint1-infra-ops-guide`
- **隔离环境**：Windows `$env:TEMP` 下全新独立临时目录（演练后已彻底删除，未触碰仓库或任何生产库）
- **演练场景**：在 WAL 模式保持连接打开（`persona-os.db-wal` 大小 `1,244,272 B`）状态下，调用仓库 `deploy/nas/backup-sqlite.mjs` 执行在线一致性备份，将产物恢复到干净目录，执行 `PRAGMA integrity_check` / `PRAGMA foreign_key_check`，再拉起真实 Persona API 服务（`apps/persona/src/index.ts`，`LLM_PROVIDER=mock`，临时端口 `3199`）逐项读取核心接口，并演练回滚归档完整性校验。

### 实测耗时

| 阶段 | 耗时 | 结果 |
| --- | ---: | --- |
| 构造真实 Schema WAL 数据集（13 张业务表 + FTS5 索引） | `31.06 ms` | 通过 |
| 在线一致性备份（`deploy/nas/backup-sqlite.mjs`） | `167.30 ms` | 生成 `persona-2026-12-17T11-52-55-335Z-p0-03-drill.sqlite`（`397,312 B`） |
| 恢复备份至干净目录 | `1.85 ms` | 通过 |
| 恢复库完整性校验（`PRAGMA integrity_check` + `foreign_key_check` + 表计数 + FTS5） | `6.39 ms` | `integrity_check = ok`，`foreign_key_check = 0` 违规，FTS5 命中 `4` 条 |
| 启动真实 Persona API 并校验 9 个 HTTP 读接口 | `1193.00 ms` | 全部返回 HTTP `200` |
| 回滚快照归档与完整性复验 | `8.21 ms` | `rollbackIntegrity = ok` |
| **总恢复 + 验证耗时（RTO，不含镜像拉取）** | **`1201.24 ms`（约 `1.20 s`）** | **全部通过** |

### 恢复库表行数与 Persona API 实际读取结果

- **SQLite 表计数（全部与源库一致）**：`events=4`、`profile=1`、`topics=1`、`timeline_events=1`、`daily_notes=1`、`projects=1`、`todos=1`、`working_state=1`、`calendar_tags=5`（4 默认 + 1 自定义）、`calendar_events=1`、`memory_proposals=1`、`conversation_jobs=1`、`analysis_jobs=1`。
- **Persona API HTTP 读取验证**：
  - `GET /health` → `200`
  - `GET /ready` → `200`
  - `GET /api/status` → `200`（`status: "ok"`）
  - `GET /api/events` → `200`（`4` 条）
  - `GET /api/todos` → `200`（`1` 条）
  - `GET /api/projects` → `200`（`1` 条）
  - `GET /api/calendar?from=2026-12-01&to=2026-12-31` → `200`（`1` 条日程，`5` 个标签）
  - `GET /api/memory/search?q=drill` → `200`（`4` 条 FTS5 命中）
  - `GET /api/memory/proposals?status=pending` → `200`（`1` 条待审核提案）
- **清理确认**：演练结束已在 `finally` 块删除 `$env:TEMP` 下全部临时目录并校验 `TEMP_CLEANED=True`。
