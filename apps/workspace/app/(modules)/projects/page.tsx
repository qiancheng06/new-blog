import type { Metadata } from "next"
import { PlanWorkspacePage } from "@/features/plan/PlanWorkspacePage"

export const metadata: Metadata = { title: "项目 · 计划" }

export default function ProjectsPage() {
  return <PlanWorkspacePage initialTab="projects" />
}
