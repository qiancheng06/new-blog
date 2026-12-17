import type { Metadata } from "next"
import { AiReviewPage } from "@/features/ai-console/AiReviewPage"

export const metadata: Metadata = { title: "每日复盘" }

export default function AiReviewRoute() {
  return <AiReviewPage />
}
