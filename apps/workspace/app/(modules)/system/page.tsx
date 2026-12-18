import type { Metadata } from "next"
import { SystemWorkspacePage } from "@/features/system/SystemWorkspacePage"

export const metadata: Metadata = {
  title: "系统",
  description: "Persona 工作台系统状态、多端口拓扑、模型连接与服务设置。",
}

export default function SystemRoutePage() {
  return <SystemWorkspacePage initialTab="overview" />
}
