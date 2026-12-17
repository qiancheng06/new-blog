import { BellRing } from "lucide-react"
import { RuntimeTodosPanel } from "@/features/todos/RuntimeTodosPanel"

export default function WaitingPage() {
  return <main className="utility-page workspace-data-page waiting-page">
    <div className="page-heading compact-page-heading"><div><p className="eyebrow">工作区 / 行动工作流</p><h1>等待中</h1><p className="heading-subtitle">集中查看正在等待他人或外部条件推进的事项。</p></div></div>
    <RuntimeTodosPanel initialFilter="waiting" />
    <p className="waiting-boundary-note"><BellRing size={14} />等待状态只存在于 Persona 运行行动中；Obsidian 同步待办保持只读并单独呈现。</p>
  </main>
}
