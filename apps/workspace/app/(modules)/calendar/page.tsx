import type { Metadata } from "next"
import { CalendarWorkspace } from "@/features/calendar/CalendarWorkspace"

export const metadata: Metadata = {
  title: "日历",
  description: "Persona SQLite 日程与时间安排（月/周/日视图）。",
}

export default function CalendarPage() {
  return <CalendarWorkspace />
}
