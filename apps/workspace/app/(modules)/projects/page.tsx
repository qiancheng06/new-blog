import { ProjectsPanel } from "@/features/projects/ProjectsPanel"
import { RuntimeProjectsPanel } from "@/features/projects/RuntimeProjectsPanel"

export default function ProjectsPage() {
  return <main className="utility-page workspace-data-page">
    <div className="page-heading compact-page-heading">
      <div><p className="eyebrow">工作区 / 项目</p><h1>项目</h1><p className="heading-subtitle">运行项目与 Markdown 项目资料分栏呈现，来源和写入边界清晰可见。</p></div>
    </div>
    <div className="workspace-data-columns">
      <RuntimeProjectsPanel />
      <ProjectsPanel />
    </div>
  </main>
}
