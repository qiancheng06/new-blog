import type { Metadata } from "next"
import { AiReviewPage } from "@/features/ai-console/AiReviewPage"

export const metadata: Metadata = { title: "复盘与记忆" }

export default function ReviewAliasRoute() {
  return <AiReviewPage />
}
