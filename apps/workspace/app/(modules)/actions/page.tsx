import type { Metadata } from "next"
import { PlanWorkspacePage } from "@/features/plan/PlanWorkspacePage"

export const metadata: Metadata = { title: "行动 · 计划" }

export default function ActionsPage() {
  return <PlanWorkspacePage initialTab="actions" />
}
