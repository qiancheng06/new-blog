"use client"

import type { ReactNode } from "react"
import { ApplicationFrame } from "./ApplicationFrame"
import { TodayFocus } from "./TodayFocus"

export function WorkspaceShell({ children }: { children: ReactNode }) {
  return <ApplicationFrame><main className="workspace-home" id="top"><TodayFocus />{children}</main></ApplicationFrame>
}
