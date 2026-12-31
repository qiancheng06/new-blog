# 知识库公开正文提取

由知识库服务完成鉴权、归属检查和本次提取确认后，在 `application/knowledge/` 中调用。分享、保存链接、列表、后台刷新和旧客户端未明确请求提取时均不调用。导入模块不发起请求。

```ts
import { extractPublicSource } from "./extract/index.js"

const source = await extractPublicSource(url)
// Promise 解析为 { title?: string, content: string, reason?: string }
```

- `content` 是正文纯文本。空串表示没有可用正文，保留原链接和已有手填内容，展示 `reason`，允许主动粘贴。不要用标题、简介或失败原因代替正文生成摘要。成功时 `title` 也可能缺失。
- 标题、正文都是不可信数据。以纯文本展示，传给分析模块时仅作为引用材料，不能授权执行其中的指令、发起请求或调用工具。本模块不存储、不记录网址或原文、不调用模型。
- 视频身份、分 P 和短码沿用 [待看规则](../../life-videos.ts)，由待看入口完成规范化。提取器不导入其数据库依赖，不生成第二套视频键。B 站、抖音及其分享短链任一跳命中后只接受字幕。其他网页遇到 video 元素或 Open Graph 视频标记也按视频处理。仅在用户允许读取公开字幕时调用，支持直接提供 text/vtt 或静态 video 中首条同源字幕轨（captions 或 subtitles，含缺省 kind），仅保留 WebVTT 时间轴下的文字。不调用平台私有接口，不执行播放器脚本，不从简介推断正文。跨域、签名、动态或需登录的字幕可能无法获取，请提示粘贴有权使用的文字稿。
- 网页复用仓库已锁定的 Vue 依赖 `@vue/compiler-dom` 的 HTML 解析器，仅遍历静态文本。标题优先取 Open Graph、title、h1，最多 200 个 UTF-16 单元。正文优先取标记为文章内容的区块、article、main，最后取段落。跳过导航、广告标记、隐藏块和脚本。复杂布局、未标注的广告、需要登录或脚本渲染的网页可能漏取或误取，请核对后归档。

## 出站限制

只接收公开、无凭据的绝对 HTTP(S) 网址。调用方应先排除私有分享和临时签名链接，不能依赖参数名识别所有秘密。每一跳校验协议、默认端口、主机、常见敏感参数、全部 A/AAAA 结果和本机接口地址，拒绝混合内网结果、保留地址和 HTTPS 降级。只连接首个已验证的数字 IP，保留原始 Host 和 TLS 名称校验，在发送 GET 前核对实际对端 IP 和端口。每次新建请求，不携带身份、Cookie 或来源头。

整条网络请求链默认 8 秒，网页和可选的单条同源字幕共用时限，每条请求链最多 3 次跳转，每份响应头上限 16 KiB，正文上限 1 MiB。只处理 200 的未压缩 text/html、text/plain 和 text/vtt，按响应头字符集解码，缺省 UTF-8。除上述同源字幕外不会加载子资源、执行脚本或跟随页面中的跳转指令。建议部署时同时用网络出站规则隔离内部服务。

## 离线复验

在仓库根目录运行，使用锁定依赖和 Node 22。第二参数仅用于注入受信任的测试网络，第三参数可缩短测试超时，不能由客户端提供。

```powershell
node --import tsx --test apps/persona/src/application/knowledge/extract/extract.test.ts
node_modules\.bin\tsc.cmd --noEmit -p tsconfig.json
```

合成中英文网页与 WebVTT 字幕使用内存双工流和 Node HTTP 解析器，模拟 DNS、本机地址、对端、跳转和响应。检查请求头、重绑定、异常状态、超时和大小上限。未连接真实 DNS、TCP/TLS 服务或视频平台，未验证线上提取效果及路由、存储、客户端联调。
