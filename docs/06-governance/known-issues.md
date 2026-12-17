# 已知问题和验收条件

2026-12-17 复核，对照生产基线 [v1.0.6](https://github.com/qiancheng06/new-blog/tree/v1.0.6)。本页区分已复现的问题和未验证的风险。关闭条目时附上验证结果、提交或运行记录。不要在公开记录里粘贴私人内容、密钥或真实用户消息。

## 优先处理

| 编号 | 状态 | 现象与影响 | 关闭条件 |
| --- | --- | --- | --- |
| P0-01 | 待评估 | 公开仓库的旧提交仍含历史同步数据与本机路径。现有同步脚本已停止写入受跟踪的旧 HTML。 | 在私下确认历史暴露范围，处理发现的有效凭据，记录仓库可见性与历史保留决定。重写历史、变更仓库可见性须单独确认。 |
| P0-02 | 待验证 | Android 调试包默认连接模拟器，设备令牌不替代生产网关认证。 | 通过受保护的 HTTPS 网关在真机验证配对、会话刷新、日历同步和撤销。确认设备无法调用管理接口。 |
| P0-03 | 隔离演练已通过（待生产维护窗口复核） | [发布流程](https://github.com/qiancheng06/new-blog/actions/runs/50015139402)完成了 SQLite 备份与健康检查，部署无自动回滚。2026-12-17 已在 `$env:TEMP` 隔离目录完成 WAL 在线备份（`deploy/nas/backup-sqlite.mjs`，`167.30 ms`）、干净目录恢复（`1.85 ms`）、`PRAGMA integrity_check = ok` / `foreign_key_check = 0`（`6.39 ms`）、真实 Persona API 拉起并读取 9 个核心接口全 `200`（`1193.00 ms`，总恢复验证 `1201.24 ms`）与回滚归档完整性校验（`8.21 ms`），临时目录已清理。详见 [SQLite 备份、恢复与回滚手册](../05-infra/sqlite-backup-restore.md)。 | 隔离目录备份、恢复、完整性、服务读取与回滚步骤已完成并落文档；待后续生产维护窗口按手册在目标 VM 做一次只读备份校验/旧版镜像回退复核后最终关闭。 |
| P0-04 | 就绪待合入 `master` 发布 | 构建和依赖审计发现 [Next.js](https://github.com/advisories/GHSA-2464-fhr4-w9xw)、[Vite](https://github.com/advisories/GHSA-p4f5-76q4-ffq7) 及解析模型输出的 [Zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) 受安全公告影响。2026-12-17 在 `develop`（基线已同步至 `aad8866`）核验：`package-lock.json` 与实装版本一致锁定 Next.js `16.4.6`、Vite `6.4.6`、Zod `4.6.7`（semver `7.8.6`）；`npm.cmd audit` 与 `npm.cmd audit --offline` 均为 `0` 漏洞；`npm.cmd run build:content`、`Dockerfile` 与 Compose 配置全部通过；`deploy/vm/deploy-release.sh` 已支持部署成功后自动打印容器内 `next`/`vite`/`zod` 实装版本。详见 [发布前就绪核查报告](../05-infra/release-readiness.md)。 | `develop` 已满足合并 `master` 条件；待通过 PR 合入 `master`、打 `v*` tag 完成 VM 部署后，核对 `deploy-release.sh` 输出的容器内 `next`/`vite`/`zod` 版本即可关闭。 |

## 影响日常使用

| 编号 | 位置 | 现象与影响 | 关闭条件 |
| --- | --- | --- | --- |
| P1-01 | `runtimeWorkApi.ts` | 项目、行动只取前 100 条，筛选、关联项目、专注和归档可能遗漏记录。 | 用至少 101 条混合状态记录验证列表可达、筛选和总数一致。 |
| P1-02 | `WorkspaceSidebar.tsx`、`RuntimeTodosPanel.tsx` | 导航只统计同步待办，页面还展示数据库行动，数量含义不清晰。 | 各入口明确来源，分别验证仅同步、仅运行数据和同时存在两类数据时的数量与刷新。 |
| P1-03 | `WorkspaceOverview.tsx` | 概览把全天日程的排他结束日期算成当日结束，且混用本地日期和 UTC 字符串。 | 一日全天事件在次日零点从待办日程消失，跨时区的定时事件按时间先后展示。 |
| P1-04 | `RuntimeTodosPanel.tsx`、`application/todos.ts` | 允许创建 500 字的标题，自动拼接的变更原因可能超过 500 字，造成完成、取消或关联项目失败。 | 最长合法标题可完成全部状态切换，用户输入的等待原因保留，后端长度限制继续生效。 |
| P1-05 | `WorkspaceOverview.tsx`、`TodayFocus.tsx` | 当前时间只在挂载时读取，长时间打开可能跨日不更新。 | 模拟跨午夜与休眠恢复，无需刷新即可看到正确日期、到期状态与日程。 |

## 工程维护

| 编号 | 跟踪项 | 验收方式 |
| --- | --- | --- |
| P2-01 | 数据来源与统计 | 标明 Vault、SQLite、客户端缓存各自读写范围和冲突处理，验证离线再连接后状态一致。 |
| P2-02 | Hermes 迁移 | 本地已验收，生产未切换。上线前按 [部署与验收](../02-persona/hermes-migration.md) 在目标 VM 配置专用实例，用无敏感信息的消息验证实际模型和回退。 |
| P2-03 | GitHub Actions 运行环境警告（已升级至 Node 24，待 PR CI 复验关闭） | 已于 `develop`（`aad8866` 之后）将 `.github/workflows/ci.yml` 与 `.github/workflows/android.yml` 全部官方 Actions 升级至经验证的 Node 24 主版本（`actions/checkout@v7`、`actions/setup-node@v7`、`actions/setup-java@v6`、`actions/upload-artifact@v7`、`docker/setup-buildx-action@v4`、`docker/login-action@v4`、`docker/metadata-action@v6`、`docker/build-push-action@v7`、`gradle/actions/setup-gradle@v6`、`android-actions/setup-android@v4`），并由 `check:deploy` 契约锁定。待 PR 触发双平台验证、镜像构建与 Android 打包通过且确认无旧 Node 20 运行环境警告后正式关闭。 |
| P2-04 | 客户端交付 | Windows 安装包缺少正式构建和安装验收，Android CI 尚缺模拟器交互测试。以独立的安装、启动和配对测试验证。 |
| P2-05 | 部署手册与历史分支 | 部署手册部分已完成收敛：统一权威入口见 [deploy.md](../../deploy.md)，已清理 `docs/05-infra/` 过时/冲突描述并补齐 `check:ops` 一键自检。剩余事项：归档前核对远端旧 Android 分支（`origin/feature/android-client`）中的独有变更。 |

## 已处理的基线问题

2026-12-17 在隔离目录运行 `npm.cmd ci`、`npm.cmd audit`、`npm.cmd run verify:local` 和 `npm.cmd run build:content`，均通过，依赖审计报告 0 个已知漏洞。Hermes 本地联调用真实 API Server 和本地测试模型，验证了连续对话、重复请求、会话隔离、记忆分析和每日总结。容器另行验证鉴权、禁用工具和无效密钥拒绝启动。未访问真实模型或切换生产配置。

[PR #6](https://github.com/qiancheng06/new-blog/pull/6) 处理了博客撤回后旧链接继续可见、异常草稿公开、并发覆盖、测试污染真实库、模拟模式调用真实服务、日志暴露消息以及旧 HTML 写入私人数据的问题。历史数据的暴露范围单列为 P0-01。
