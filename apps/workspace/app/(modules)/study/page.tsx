import type { Metadata } from "next"
import { StudyWorkspacePage } from "@/features/study/StudyWorkspacePage"

export const metadata: Metadata = {
  title: "28 考研",
  description: "2028 考研强时间盒计划与学期课表日程。",
}

export default function StudyPage() {
  return <StudyWorkspacePage />
}
