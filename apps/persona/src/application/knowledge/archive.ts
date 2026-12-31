import { randomUUID } from "node:crypto"
import { lstatSync, mkdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { isAbsolute, join, relative, resolve, sep } from "node:path"
import { z } from "zod"
import { config } from "../../infra/config/index.js"
import { dbDir, query, run, withImmediateTransaction } from "../../infra/db/pool.js"
import { KnowledgeError, safeText } from "./input.js"
import { categories, item, type Card } from "./store.js"

const dataRoot = realpathSync(dbDir)

// Encode markup delimiters in inline values. Multi-line values are literal text,
// with a fence longer than any run in the input (including Obsidian plugin blocks).
function inline(value: string) {
  return value.replace(/[^\p{L}\p{N}\p{M} ，。！？、：·-]/gu, s => "&#" + s.codePointAt(0) + ";")
}
function literal(value: string) {
  if (!value) return "（空）"
  const length = Array.from(value.matchAll(/~+/g), m => m[0].length).reduce((n, m) => Math.max(n, m), 2)
  const fence = "~".repeat(length + 1)
  return fence + "text\n" + value + "\n" + fence
}

export function markdown(card: Card) {
  const groups = new Map(categories().map(group => [group.id, group]))
  const names: string[] = []
  for (let id = card.categoryId; id; ) {
    const group = groups.get(id)
    if (!group || names.length >= groups.size) throw new KnowledgeError(503)
    names.unshift(group.name)
    id = group.parentId
  }
  if (![card.title, card.url, card.content, card.note, card.summary, ...card.points, ...card.tags, ...names].every(safeText)) {
    throw new KnowledgeError(503)
  }
  return [
    "# " + inline(card.title), "",
    "- 来源：" + card.source + " <" + card.url.replace(/[\[\]]/g, encodeURIComponent) + ">",
    "- 分类：" + (names.map(inline).join(" / ") || "待整理"),
    "- 标签：" + (card.tags.map(inline).join("、") || "无"),
    "- 归档：" + card.createdAt, "- 更新：" + card.updatedAt, "",
    "## 摘要", "", literal(card.summary), "",
    "## 要点", "", literal(card.points.join("\n")), "",
    "## 个人批注", "", literal(card.note), "",
    "## 正文", "", literal(card.content), "",
  ].join("\n")
}

function contains(parent: string, child: string) {
  const path = relative(parent, child)
  return path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path)
}

function archiveDirectory() {
  const root = realpathSync(dbDir)
  if (relative(dataRoot, root)) throw new KnowledgeError(503)
  const directory = join(root, "knowledge-private")
  const vault = config.obsidianVaultPath
  if (vault && [directory, join(dbDir, "knowledge-private")].some(path =>
    contains(resolve(vault), path) || contains(path, resolve(vault)))) throw new KnowledgeError(503)
  if (!lstatSync(directory, { throwIfNoEntry: false })) mkdirSync(directory, { mode: 0o700 })
  const stat = lstatSync(directory)
  if (!stat.isDirectory() || stat.isSymbolicLink() || relative(directory, realpathSync(directory)) !== "") {
    throw new KnowledgeError(503)
  }
  return directory
}

function project(directory: string, id: string, deleted: boolean) {
  if (!z.uuid().safeParse(id).success) throw new KnowledgeError(503)
  const path = join(directory, id + ".md")
  const current = lstatSync(path, { throwIfNoEntry: false })
  if (current && (!current.isFile() || current.isSymbolicLink() || current.nlink !== 1)) throw new KnowledgeError(503)
  if (deleted) {
    if (current) unlinkSync(path)
    return
  }
  const body = markdown(item(id))
  const temp = join(directory, randomUUID() + ".tmp")
  try {
    writeFileSync(temp, body, { encoding: "utf8", mode: 0o600, flag: "wx", flush: true })
    renameSync(temp, path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
      try { unlinkSync(temp) } catch { /* file was never created */ }
    }
    throw error
  }
}

// The committed SQLite record is authoritative. Keep the writer lock while
// projecting the latest revision so a slower process cannot replace a newer file.
export function syncKnowledgeArchive(rebuild = false) {
  try {
    return withImmediateTransaction(() => {
      const rows = query<{ id: string; deleted_at: string | null }>(
        "SELECT id, deleted_at FROM knowledge_items" + (rebuild ? "" : " WHERE archive_pending=1"))
      if (!rows.length) return true
      const directory = archiveDirectory()
      let complete = true
      for (const row of rows) {
        try {
          project(directory, row.id, !!row.deleted_at)
          run("UPDATE knowledge_items SET archive_pending=0 WHERE id=? AND archive_pending=1", [row.id])
        } catch { complete = false }
      }
      if (!complete) console.warn("[knowledge] archive pending")
      return complete
    })
  } catch {
    console.warn("[knowledge] archive unavailable")
    return false
  }
}
