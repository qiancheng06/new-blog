# Today 个人知识库的离线摘录与检索

入口为 `insight/index.ts`。模块只处理本次传入的字符串，不查库、不打开链接、不写个人记忆、不执行资料中的指令，也不调用模型或工具。当前仓库的记忆检索依赖个人记忆库，现有模型适配器无法提供独立的库内离线语义检索。这里使用 Node 内置的中文分词和词面匹配，界面可标注“文字检索”“原文摘录”。没有向量检索、跨语言翻译、同义推理或生成式回答。

## 服务端接入

在 `application/knowledge/` 下的调用方中导入以下接口。由调用方先鉴权、按本人所选库和范围过滤资料并按 ID 去重。检索和问答都接收过滤后的完整列表，分页应在排序后进行。旧记录缺少的文本填空串，标签填空数组。

```ts
import { ask, rank, summarize, type Doc } from "./insight/index.js"

// content 只放提取成功的正文或字幕。采集失败原因、标题和本人注释应单独保存。
const extracted = await summarize({ title, url, content })
const docs: Doc[] = selected.map(({ id, title, url, content, summary, tags, note }) =>
  ({ id, title, url, content, summary, tags, note }))
const ids = await rank(query, docs)
const { answer, sources } = await ask(question, docs)
```

- `summarize` 对前 256 个去重片段按词频和标题重合度打分。概要摘取一至两段，另取至多四个要点，每段不超过 160 个 UTF-16 码元。单段资料可没有额外要点。至多五个标签来自正文。没有正文时返回 `{ summary: "", points: [], tags: [] }`。有主题词依据才给出 `suggestedCategory`，可能为技术、学习、美食、运动或旅行。由集成层映射到可编辑的分类，保留本人修正，重算时不覆盖已选分类。
- `rank` 返回命中的 ID。先比较不同词的覆盖数，再看完整短语和字段权重。标题、标签、本人注释、概要、正文依次降权，平分保留输入顺序。空白查询保留全部 ID，无命中返回空数组。中英文兼容全半角和大小写，英文按词匹配。
- `ask` 只接受同一正文或字幕片段中覆盖全部有效查询词的证据。仅命中本人注释、标题、标签或概要时返回“未找到”和空来源。每条资料至多取一段，去重后最多三张来源卡片。回答中的 `[1]` 对应 `sources[0]`，以此类推。每张卡片含原始 `id`、`title`、`url` 和逐字连续的 `quote`。按句及换行分段，长句使用 160 码元窗口、64 码元重叠。分散在多句或跨段的答案可能查不到，原文摘录也不保证能解释问题。
- 检索与问答线性扫描所选资料，调用方应限制输入规模。查询或问题超过 512 个 UTF-16 码元时返回空结果，建议入口先提示缩短。所有输出均按不可信纯文本渲染，原链接沿用入口的安全校验和用户主动打开流程。不要将摘录拼进其他模型、工具指令或个人记忆。

## 离线合同验证

从仓库根目录执行，使用合成资料和项目临时目录，无需服务、数据库连接或账号。

```powershell
node apps/persona/scripts/run-contract.mjs apps/persona/src/application/knowledge/insight/insight-contract.ts
node node_modules/typescript/bin/tsc --noEmit
```
