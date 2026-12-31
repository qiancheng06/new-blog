# 错题与复习 · 本机预览

在 `StudyWorkspacePage.tsx` 的对应页签渲染面板，沿用现有科目选择、已加载大纲与学习日。

```tsx
import { StudyMistakeReviewPanel } from "./mistake-review"

<StudyMistakeReviewPanel subject={selectedSubject} outline={selectedOutline} todayKey={todayKey} />
```

- `subject` 为 `StudySubject | null`，`outline` 为 `StudyOutlineResponse | null`。大纲只提供同科目知识点选项。没有大纲也能录入，原关联暂不可用时保留节点 ID。
- `todayKey` 用页面学习日（YYYY-MM-DD），不要传日历浏览日期。新题默认当天复习。「待复习」包含到期项，「已到期」包含当天及逾期项。完成后进入「已掌握」，恢复沿用原复习日，修改已掌握题的复习日期会重新加入待复习。
- 当前单用户工作区由独立的计划 UUID 区分，`localStorage` 按 `subject.planId` 和 `subject.id` 分区。桌面端还通过 `useDesktopSession()` 加入当前配对的 `deviceId`。缺少必要标识时不读写。重新配对、切换计划或更换浏览器不会迁移数据。若引入同一计划下的多账号，须先加入可信账号 ID 才能复用。
- 本机明文保存，清除站点数据会丢失，不同步。现有大纲打卡、学习块和背词记录均不表示单道错题，面板不写入这些数据、日历或提醒。

在仓库根目录运行 `node --import tsx --test apps/workspace/src/features/study/mistake-review/mistakes.test.ts`，测试仅使用内存存储。
