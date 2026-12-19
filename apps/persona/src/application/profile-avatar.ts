import { z } from "zod"
import { queryOne, run } from "../infra/db/pool.js"

export interface ProfileAvatar {
  contentType: string
  bytes: Buffer
  updatedAt: string
}

const inputSchema = z.strictObject({ dataUrl: z.string() })
const png = Buffer.from("89504e470d0a1a0a", "hex")
const jpeg = Buffer.from("ffd8ff", "hex")

function matchesHeader(contentType: string, bytes: Buffer): boolean {
  switch (contentType) {
    case "image/png": return bytes.subarray(0, 8).equals(png)
    case "image/jpeg": return bytes.subarray(0, 3).equals(jpeg)
    case "image/webp": return bytes.subarray(0, 4).equals(Buffer.from("RIFF")) &&
      bytes.subarray(8, 12).equals(Buffer.from("WEBP"))
    default: return false
  }
}

export function getProfileAvatar(): ProfileAvatar | null {
  return queryOne("SELECT content_type AS contentType, bytes, updated_at AS updatedAt FROM user_avatar WHERE id = 1")
}

export function saveProfileAvatar(input: unknown): ProfileAvatar | null {
  const parsed = inputSchema.safeParse(input)
  if (!parsed.success) return null
  const { dataUrl } = parsed.data
  const prefix = /^data:(image\/(?:png|jpeg|webp));base64,/.exec(dataUrl)
  if (!prefix) return null
  const contentType = prefix[1]
  const encoded = dataUrl.slice(prefix[0].length)
  const bytes = Buffer.from(encoded, "base64")
  // Node's decoder accepts whitespace, ignored characters and nonstandard padding.
  if (!bytes.length || bytes.length > 256 * 1024 || bytes.toString("base64") !== encoded ||
      !matchesHeader(contentType, bytes)) return null

  const updatedAt = new Date().toISOString()
  run(
    `INSERT INTO user_avatar (id, content_type, bytes, updated_at) VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET content_type = excluded.content_type,
       bytes = excluded.bytes, updated_at = excluded.updated_at`,
    [contentType, bytes, updatedAt],
  )
  return { contentType, bytes, updatedAt }
}

export function deleteProfileAvatar(): void {
  run("DELETE FROM user_avatar WHERE id = 1")
}
