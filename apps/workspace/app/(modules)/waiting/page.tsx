import type { Metadata } from "next"
import { PlanWorkspacePage } from "@/features/plan/PlanWorkspacePage"

export const metadata: Metadata = { title: "等待中 · 计划" }

export default function WaitingPage() {
  return <PlanWorkspacePage initialTab="waiting" />
}
