import { TodosPanel } from "@/features/todos/TodosPanel"
import { RuntimeTodosPanel } from "@/features/todos/RuntimeTodosPanel"

export default function ActionsPage() {
  return <main className="utility-page workspace-data-page">
    <div className="page-heading compact-page-heading">
      <div><p className="eyebrow">工作区 / 行动</p><h1>行动</h1><p className="heading-subtitle">可审计的运行行动与 Obsidian 同步待办分栏展示，互不覆盖。</p></div>
    </div>
    <div className="workspace-data-columns">
      <RuntimeTodosPanel />
      <TodosPanel />
    </div>
  </main>
}
