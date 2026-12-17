# Persona Mobile API v1

Workspace 的设备管理和 Android 数据同步使用两组独立路由。开发时默认连接本机 Persona API，部署时路径前加网关前缀 `/persona-api`。

## Workspace 设备管理

这些路由沿用单用户工作台的访问边界。默认只监听本机。远端部署必须由 Cloudflare Access 或等价的上游认证保护管理路由，且不可直接暴露 Persona API 端口。服务端拒绝持有移动端 Bearer 的管理请求。浏览器来源检查不能代替用户认证。

| 路由 | 行为 |
| --- | --- |
| `POST /api/mobile/pairing-code` | 返回一次性 `code` 和 `expiresAt`，有效期 5 分钟 |
| `GET /api/mobile/devices` | 列出设备名称、平台、版本、时间与撤销状态，响应不含令牌或哈希 |
| `PATCH /api/mobile/devices/:id` | 提交 `{name}` 重命名，最多 80 字符 |
| `DELETE /api/mobile/devices/:id` | 撤销设备，同时使该设备的访问和刷新令牌失效 |

## Android 会话

以下路径均相对于 `/api/mobile/v1`。会话不读取浏览器 Cookie。移动端需要能访问这些路由的受信网络或符合部署要求的网关，设备令牌无法替代网关认证。

1. `POST /pair` 提交 `{code, name, appVersion}`。每个连接来源在 5 分钟内最多尝试 10 次。成功后返回 `deviceId`、`accessToken`、`accessExpiresAt`、`refreshToken` 和 `refreshExpiresAt`。
2. 数据接口使用 `Authorization: Bearer <accessToken>`。访问令牌有效期 15 分钟。
3. `POST /token/refresh` 通过 `{refreshToken}` 更新会话。刷新令牌有效期 90 天，轮换成功后前一对令牌均失效。客户端应串行刷新，并保存整体响应。
4. `POST /session/revoke` 使用访问令牌撤销本机。已过期、已使用或已撤销的凭据返回 401。

服务端只在 SQLite 持久化凭据的 SHA-256 哈希。一次性配对码的消费、设备创建与令牌签发在同一事务中完成。令牌轮换与撤销也分别在事务内执行。

## 数据接口

- `GET /bootstrap?from=YYYY-MM-DD&to=YYYY-MM-DD` 返回 `deviceId`、`calendar` 和最近的 `captures`。
- `GET /calendar?from=...&to=...` 返回 `events`、`tags` 和 `timeZone`。
- `POST /calendar/events`、`PATCH /calendar/events/:id`、`DELETE /calendar/events/:id` 复用 Calendar 应用服务。更新和删除须携带 `version`，冲突返回 409。
- `POST /chat` 接收 `{text, requestId?}`，返回 `reply`、`eventId` 等字段，仅使用服务端配置的模型。服务端用已认证的设备 ID 隔离会话和重复请求。客户端传入的 `conversationId` 不生效，重新配对会建立新会话。
- `GET /captures` 支持 `limit` 和 `offset`。`POST /captures` 接收 `{type, text, requestId?}`，类型可为 `note`、`idea` 或 `journal`。聊天和速记均沿用 Event 流程，幂等键按设备和操作隔离。

日程的 `reminder` 默认是 `{"kind":"none"}`。定时事件支持 `{"kind":"before","minutes":15}`，分钟数可选 0、5、15、30、60 或 1440。全天事件支持 `{"kind":"allDayAt","time":"08:15"}`，采用本地 24 小时制。修改日程类型时需同时提交兼容的提醒或显式关闭提醒。

在仓库根目录运行 `npm.cmd run contract:mobile`。测试使用独立 SQLite 和本机临时端口，覆盖旧日历迁移、配对、数据读写、版本冲突、过期、刷新与撤销。
