# 客户端双端发版 CI/CD 与 VM 原子发布手册

本文记录 `today`（Android APK 与 Windows Tauri 安装包）随 `master` 上的 `v*` tag 自动构建、签名、产物校验及生产 PVE VM 原子发布的完整设计、密钥治理与运维边界。

> **治理提醒**：
> - PR 与普通 `master` 推送保持轻量，**不触发**客户端发版 job，也**不依赖** Android 签名 Secrets。
> - 纯安卓日常实验或 PR 仍由 `.github/workflows/android.yml`（仅监听 `apps/android/**`）产出 Debug APK，**不要打 `v*` tag**。
> - 只有合入 `master` 后推送 `vMAJOR.MINOR.PATCH` tag，才会同步构建服务端 NAS 镜像 + Android Release APK + Windows 安装包，并在 GitHub `production` Environment 审批后发布到生产 VM。

---

## 1. `v*` 流水线拓扑（`.github/workflows/ci.yml`）

```text
push tag vMAJOR.MINOR.PATCH (on master)
  └─ verify (ubuntu-latest, windows-latest)
       └─ nas-image (ubuntu-latest: 校验 HEAD ∈ origin/master + Compose + 推送 GHCR)
            ├─ build-android-release (ubuntu-latest: 签名 Release APK + manifest.json)
            ├─ build-windows-release (windows-latest: Workspace 静态导出 + cargo test + Tauri NSIS + manifest.json)
            └─ deploy-vm (production 人工审批 → self-hosted VM runner)
                 ├─ 下载 client-release-android / client-release-windows
                 ├─ 执行 deploy/vm/deploy-release.sh <tag> --releases-staging-dir <tmp>
                 ├─ 原子发布安装包至 ${PERSONA_DATA_DIR}/releases/{android,windows}/
                 └─ 探针校验 /api/releases/latest 与 Caddy /persona-api/api/releases/latest
```

关键边界：
- `build-android-release` 与 `build-windows-release` 均设置 `if: startsWith(github.ref, 'refs/tags/v')` 且 `needs: nas-image`，因此自动继承 `nas-image` 的 `git merge-base --is-ancestor HEAD refs/remotes/origin/master` 门禁：非 `master` 提交即使被打 tag 也不会触碰签名 Secrets。
- `deploy-vm` 依赖 `[nas-image, build-android-release, build-windows-release]`，并在结束后通过 `if: always()` 清理 `${{ runner.temp }}/client-releases`；`build-android-release` 通过 `if: always()` 删除临时解码的 `${{ runner.temp }}/today-release.jks`；`build-windows-release` 仅使用 `contents: read` 且在结束时通过 `if: always()` 清理临时生成的 `apps/desktop/frontend`，不会将构建产物回写到 Git。
- 全部 Actions 均使用 Node 24 兼容主版本（`actions/checkout@v7`、`actions/setup-node@v7`、`actions/setup-java@v6`、`android-actions/setup-android@v4`、`gradle/actions/setup-gradle@v6`、`actions/upload-artifact@v7`、`actions/download-artifact@v8`）或 composite action（`dtolnay/rust-toolchain@stable`）。

---

## 2. 版本号映射与 Changelog 提取

1. **严格 SemVer 校验**：`GITHUB_REF_NAME` 必须匹配 `^v([0-9]+)\.([0-9]+)\.([0-9]+)$`，且 `MINOR < 100`、`PATCH < 100`：
   - `APP_VERSION_NAME` = `MAJOR.MINOR.PATCH`（如 `v1.0.9` → `1.0.9`）
   - `APP_VERSION_CODE` = `MAJOR * 10000 + MINOR * 100 + PATCH`（如 `v1.0.9` → `10009`，严格单调递增且 `> 2`）
2. **Android 构建参数**：
   - `./gradlew :app:assembleRelease -PpersonaApiBaseUrl=https://workbench.knotcloud.me/persona-api/ -PappVersionName=$APP_VERSION_NAME -PappVersionCode=$APP_VERSION_CODE --no-daemon`
   - 签名凭据通过环境变量传入 Gradle：`ANDROID_KEYSTORE_PATH`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`。
3. **Windows 本地静态导出、Rust 单测门禁与 NSIS 打包**：
   - 在 runner 临时工作区将 `apps/desktop/src-tauri/tauri.conf.json` 与 `apps/desktop/src-tauri/Cargo.toml`（以及如存在的 `apps/desktop/package.json`）中的版本同步为 `$APP_VERSION_NAME`。
   - **静态前端导出**：先清空 `apps/desktop/frontend` 中的旧占位/缓存文件，再执行 `apps/workspace` 的 `NEXT_EXPORT=1` 静态导出（自动检测 `apps/workspace/package.json` 是否定义 `scripts["export:desktop"]`：存在则运行 `npm run export:desktop --prefix apps/workspace -- --out-dir ../desktop/frontend`，否则回退仓库根 `npm run export:desktop -- --out-dir apps/desktop/frontend`），并在导出后立即校验 `apps/desktop/frontend/index.html`、`apps/desktop/frontend/plan/index.html`、`apps/desktop/frontend/system/index.html` 均已生成（任一缺失即快速失败）。
   - **Rust 单元测试门禁**：在耗时的 NSIS 打包前，于 `apps/desktop/src-tauri` 执行 `cargo test`（此前步骤已将 `Cargo.toml` 版本同步为 `$APP_VERSION_NAME`，因此不使用 `--locked`，允许 Cargo 同步更新已追踪的 `Cargo.lock` 中 `today` 包版本），优先拦截 URL 白名单、路径安全与 SHA-256 校验回归。
   - **NSIS 安装包构建与清理**：随后运行 `npm run desktop:build -- --bundles nsis` 产出 NSIS `.exe`（若无则回退 MSI `.msi`），打包上传后通过 `if: always()` 清理临时 `apps/desktop/frontend`。
4. **Changelog 安全提取**：
   - 优先读取 annotated tag 正文；若为空则提取自上一个 `v*` tag 以来的近期提交标题（`git log --no-merges`），截断至 `<= 2000` 字符并写入临时文件，不经 shell 插值，杜绝命令注入。

---

## 3. Android Release 签名密钥与 Secrets 治理

| 项目 | 值 / 约束 |
| --- | --- |
| **本地主 Keystore 路径** | `C:\Users\33831\.android\today-release.jks`（位于仓库外，**严禁提交到 Git**） |
| **Keystore 格式与别名** | PKCS12，alias `today-release`，RSA 2048 (`SHA256withRSA`)，有效期 `2026-12-19` 至 `2051-12-13` |
| **公钥证书 SHA-256 指纹** | `C9:C1:A4:EA:83:1C:8E:B7:86:DC:B5:AD:C4:BF:C4:CA:13:A2:3D:E2:13:2A:37:DC:EA:51:03:E9:A0:B1:FA:73` |
| **GitHub Repository Secrets** | `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD` |

> **安全红线**：严禁在仓库、文档、日志或终端输出中打印任何 keystore 密码或 Base64 内容。

### 备份与轮换指引

- **离线备份**：将 `C:\Users\33831\.android\today-release.jks` 与对应口令加密保存在独立离线备份介质及密码管理器中；Android 覆盖安装严格校验签名证书，**一旦丢失主 keystore，存量设备无法原地覆盖升级，只能卸载重装**。
- **密钥轮换（仅在疑似泄露时）**：
  1. 在仓库外重新生成新的 PKCS12 keystore 并记录新公钥 SHA-256 指纹。
  2. 将新 keystore 编码为单行 Base64 并更新 GitHub 仓库的 4 个 Secrets。
  3. 同步更新本文档中的公钥指纹，并在下一个 `v*` 版本发布说明中提示用户需要卸载旧签名 APK 后重新安装。

---

## 4. `manifest.json` 契约（Schema v1）

每个平台上传的 workflow artifact（`client-release-android`、`client-release-windows`）及 VM 落盘目录均包含唯一安装包与 `manifest.json`：

```json
{
  "schemaVersion": 1,
  "platform": "android",
  "appName": "today",
  "version": "1.0.9",
  "versionCode": 10009,
  "fileName": "today-android-v1.0.9.apk",
  "contentType": "application/vnd.android.package-archive",
  "sizeBytes": 12345678,
  "sha256": "<64-char-lowercase-hex>",
  "publishedAt": "2026-12-19T00:00:00Z",
  "changelog": "...",
  "minSupportedVersionCode": 1
}
```

- Android：`fileName` 为 `today-android-v<version>.apk`，`contentType` 为 `application/vnd.android.package-archive`。
- Windows：`fileName` 为 `today-windows-v<version>-setup.exe`（或 `.msi`），`contentType` 为 `application/octet-stream`。

---

## 5. VM 原子发布、挂载卷与反向代理边界

1. **原子同步脚本（`deploy/vm/sync-client-releases.sh`）**：
   - **第一阶段（全量前置校验）**：在改动生产目标目录前，先对 staging 中存在的全部平台（`android`、`windows`）校验 `manifest.json` schema v1、安全文件名（拒绝 `/`, `\`, `..` 及非法后缀）、真实文件字节数（`sizeBytes`）与流式计算的 `sha256`。任意平台校验失败即非零退出，**已在线的旧版本完全不受影响**。
   - **第二阶段（同文件系统原子切换）**：在 `${PERSONA_DATA_DIR}/releases/<platform>/.tmp.<pid>/` 落盘并设定 `0644` 权限（若以 `root` 运行则 `chown 1000:1000`），按 **先安装包、后 `manifest.json`** 顺序执行 `mv -f` 原子重命名，最后清理同目录遗留的旧 `.apk`/`.exe`/`.msi` 文件。
   - 同时兼容 `node` 与 `python3`（Debian/Ubuntu VM 无宿主机 Node 时自动回退 `python3`）。
2. **容器挂载卷与权限（`deploy/nas/compose.yaml`）**：
   - `persona-api` 以 `USER node`（UID/GID `1000:1000`）运行，并将宿主机 `${PERSONA_DATA_DIR}` 绑定挂载至 `/app/data`。因此宿主机 `${PERSONA_DATA_DIR}/releases/<platform>/` 在原子切换后立即可由容器内 `/app/data/releases/<platform>/` 读取，无需重建容器。
3. **大文件下载流式反代（`deploy/nas/Caddyfile`）**：
   - `@compressible` 排除 `/persona-api/api/releases/*` 与 `/persona-api/api/mobile/v1/releases/*`，避免 Caddy 对已压缩的 `.apk`/`.exe` 做二次压缩或破坏 `Content-Length`。
   - `reverse_proxy persona-api:3001` 启用 `flush_interval -1` 与 `response_header_timeout 60s`（且不设会中断慢速大文件下载的 `read_timeout`），确保 `/persona-api/api/mobile/v1/releases/latest?platform={android,windows}` 与 `/persona-api/api/mobile/v1/releases/{android,windows}/download` 对 Android 与 Windows 完全一致地边读边发、不缓冲截断（20–60 MiB 客户端安装包）。
4. **部署后健康探针（`deploy/vm/deploy-release.sh`）**：
   - 支持可选参数 `--releases-staging-dir <dir>`（省略时完全兼容原有调用方式）。
   - 在容器健康后执行原子同步，并探测 `http://127.0.0.1:3001/api/releases/latest`；当后端路由已就绪并返回 HTTP `200` 时，继续通过 `gateway` 验证 `http://127.0.0.1/persona-api/api/releases/latest`。
5. **Cloudflare Access 零变更边界**：
   - Windows 桌面端切换为本地静态包模式（`apps/workspace` 静态导出内置于安装包）后，**无需新增或修改任何 Cloudflare Access 规则**。
   - 原因：内置静态前端直接从本地资源加载页面，业务与更新请求统一走既有的 `/persona-api/api/mobile/v1/*`（后端对应 `/api/mobile/v1/*`）Cloudflare Access **Bypass** 规则 + 设备 **Bearer Token** 鉴权；同时 `/persona-api/api/mobile/v1/releases/*` 更新元数据与安装包流式下载对 Android 与 Windows 复用完全相同的路径与鉴权/反代边界。

---

## 6. 本地验收命令

```powershell
# 1. 原子发布脚本单测（覆盖正常发布、旧包清理、SHA256 篡改拒绝与路径穿越拒绝）
node --test deploy/vm/sync-client-releases.test.mjs

# 2. 部署与基础设施契约
npm.cmd run check:deploy
npm.cmd run check:infra

# 3. 完整本地门禁
npm.cmd run verify:local
```
