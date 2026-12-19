import type { Metadata } from "next"
import { ApplicationFrame } from "@/features/workspace/ApplicationFrame"
import { PwaRegister } from "@/features/pwa/PwaRegister"
import { pwaMetadata, pwaViewport } from "@/features/pwa/pwaMetadata"
import "../globals.css"
import "../workspace-theme.css"
import "../ai-console.css"
import "../modules.css"
import "../demo-workspace.css"

export const metadata: Metadata = {
  ...pwaMetadata,
  title: { default: "Persona 模块", template: "%s | Persona" },
  description: "Persona 的知识库与 AI 工具模块。",
}
export const viewport = pwaViewport

export default function ModulesLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var v=JSON.parse(localStorage.getItem('persona-workspace-appearance')||'{}');var t=v.theme||'light';document.documentElement.dataset.theme=t==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.content=document.documentElement.dataset.theme==='dark'?'#191816':'#F2EDE4';});document.documentElement.dataset.motion=v.motion===false?'off':'on';document.documentElement.style.setProperty('--accent-hue',String(v.accentHue||130));}catch(e){document.documentElement.dataset.theme='light';document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.content='#F2EDE4';});}})();`,
          }}
        />
      </head>
      <body><PwaRegister /><ApplicationFrame>{children}</ApplicationFrame></body>
    </html>
  )
}
