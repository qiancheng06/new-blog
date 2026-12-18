import type { Metadata } from "next"
import { PlanWorkspacePage } from "@/features/plan/PlanWorkspacePage"

export const metadata: Metadata = {
  title: "计划",
  description: "统一管理 Persona 运行项目、待办行动、等待队列与已完成记录。",
}

export default function PlanPage() {
  return <PlanWorkspacePage initialTab="actions" />
}
