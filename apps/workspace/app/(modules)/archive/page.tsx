import type { Metadata } from "next"
import { PlanWorkspacePage } from "@/features/plan/PlanWorkspacePage"

export const metadata: Metadata = { title: "已完成 · 计划" }

export default function ArchivePage() {
  return <PlanWorkspacePage initialTab="done" />
}
