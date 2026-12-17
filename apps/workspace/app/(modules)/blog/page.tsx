import type { Metadata } from "next"
import { BlogPublishingPage } from "@/features/blog/BlogPublishingPage"

export const metadata: Metadata = { title: "博客发布" }

export default function BlogPublishingRoute() {
  return <BlogPublishingPage />
}
