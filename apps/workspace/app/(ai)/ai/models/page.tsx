import type { Metadata } from "next"
import { SystemWorkspacePage } from "@/features/system/SystemWorkspacePage"

export const metadata: Metadata = { title: "模型连接 · 系统" }

export default function AiModelSettingsPage() {
  return <SystemWorkspacePage initialTab="models" />
}
