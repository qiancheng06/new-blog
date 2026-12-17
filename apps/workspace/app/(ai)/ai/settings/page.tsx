import type { Metadata } from "next"
import { SystemWorkspacePage } from "@/features/system/SystemWorkspacePage"

export const metadata: Metadata = { title: "外观与服务 · 系统" }

export default function AiSettingsRoute() {
  return <SystemWorkspacePage initialTab="settings" />
}
