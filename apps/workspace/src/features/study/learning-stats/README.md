# 学习统计接入

在 `StudyWorkspacePage.tsx` 的统计标签选中时挂载，直接复用页面状态。

```tsx
import { StudyLearningStatsPanel } from "./learning-stats"

<StudyLearningStatsPanel overview={overview} loading={loading} unavailable={unavailable} />
```

仅 `overview: StudyOverviewResponse | null` 必传。建议同时传入两个布尔状态，区分概览加载、失败和学习日缺失。面板独立筛选全部或单科，包含已归档科目。每次挂载或页面更新概览时，按 `currentStudyDate` 向前含当日读取 30 个学习日的 `GET /api/study/blocks`，近 7、14、30 天本地切换。跨日后以页面刷新概览为准。

- 上海 03:00 切日。沿用服务端 `block.date`，同一 ID 只计一次，跨日不拆分。重叠的不同 ID 分别计入。缺字段、同 ID 统计字段冲突或找不到科目时提示数据不完整。
- 沿用 `summarizeStudyBlocksDuration`。计划为 `scheduled + done`，完成为 `done`，均排除 `skipped`。完成率为完成块数除以计划块数，按百分比四舍五入。无分母显示「无可统计计划」。每日趋势分别累加两组的 `durationMinutes`，悬停可看明细。
- 区间接口只提供时间块当前保留的计划时长和状态，改期、补勾、删除会改变历史结果。没有分科实测时长序列。墨墨当日快照、已合并打卡的周汇总和累计值均不参与统计，结果可能与顶栏周进度不同。

仓库根目录运行 `node --import tsx --test apps/workspace/src/features/study/learning-stats/stats.test.ts`。测试使用隔离响应。
