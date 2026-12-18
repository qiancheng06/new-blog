import type { Metadata } from "next"
import { AiConsoleShell } from "@/features/ai-console/AiConsoleShell"
import { PwaRegister } from "@/features/pwa/PwaRegister"
import { pwaMetadata, pwaViewport } from "@/features/pwa/pwaMetadata"
import "../globals.css"
import "../workspace-theme.css"
import "../ai-console.css"
import "../modules.css"
import "../demo-workspace.css"

export const metadata: Metadata = {
  ...pwaMetadata,
  title: {
    default: "AI 中心 | Persona",
    template: "%s | Persona AI",
  },
  description: "Persona 的 AI 对话、模型连接与记忆管理模块。",
}
export const viewport = pwaViewport

export default function AiLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var v=JSON.parse(localStorage.getItem('persona-workspace-appearance')||'{}');var t=v.theme||'light';document.documentElement.dataset.theme=t==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.content=document.documentElement.dataset.theme==='dark'?'#0d1116':'#f6f7f8';});document.documentElement.dataset.motion=v.motion===false?'off':'on';document.documentElement.style.setProperty('--accent-hue',String(v.accentHue||165));}catch(e){document.documentElement.dataset.theme='light';document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.content='#f6f7f8';});}})();`,
          }}
        />
      </head>
      <body>
        <PwaRegister />
        <AiConsoleShell>{children}</AiConsoleShell>
      </body>
    </html>
  )
}
