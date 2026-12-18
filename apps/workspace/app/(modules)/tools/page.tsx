import type { Metadata } from "next"
import { SystemWorkspacePage } from "@/features/system/SystemWorkspacePage"

export const metadata: Metadata = { title: "运行诊断 · 系统" }

export default function ToolsRoutePage() {
  return <SystemWorkspacePage initialTab="overview" />
}
