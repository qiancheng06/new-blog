import { createHash, randomUUID } from "node:crypto"
import { existsSync } from "node:fs"
import { lstat, link, mkdir, open, readFile, readdir, realpath, rename, rm, unlink } from "node:fs/promises"
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { config as loadEnv } from "dotenv"

const MODULE_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(MODULE_DIR, "../../../..")
const DEFAULT_VAULT_ROOT = "C:\\Users\\33831\\OneDrive\\obsidian\\obsidian"
const PUBLIC_DATA_DIR = join(REPO_ROOT, "apps", "workspace", "public", "data")
const BLOG_STATUSES = new Set(["draft", "published", "archived"])
const FRONTMATTER = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/
const STATUS_FIELD = /^\s*["']?status["']?\b/i
const MAX_MARKDOWN_LENGTH = 1_000_000

loadEnv({ path: join(REPO_ROOT, ".env"), override: false })

export class BlogPublishingError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.name = "BlogPublishingError"
    this.status = status
  }
}

export function getBlogStatus(frontmatter) {
  const status = Object.hasOwn(frontmatter, "status") ? frontmatter.status : "published"
  if (!BLOG_STATUSES.has(status)) throw new BlogPublishingError("文章状态无效，请检查 frontmatter 的 status。", 422)
  return status
}

export function parseBlogFrontmatter(markdown) {
  const match = markdown.match(FRONTMATTER)
  if (!match) {
    // A partial write from a Markdown editor must not become a legacy public post.
    if (/^\s*---/.test(markdown) || /^\s*["']?status["']?\s*:/im.test(markdown)) {
      throw new BlogPublishingError("文章元数据不完整，请在 Obsidian 中检查分隔符。", 422)
    }
    return { fields: {}, body: markdown }
  }

  const lines = match[1].split(/\r?\n/)
  const fields = Object.create(null)
  let activeListKey = ""
  for (const line of lines) {
    const listItem = line.match(/^\s+-\s+(.+)$/)
    if (activeListKey && listItem) {
      if (!Array.isArray(fields[activeListKey])) fields[activeListKey] = []
      fields[activeListKey].push(parseScalar(listItem[1]))
      continue
    }
    const entry = line.match(/^([A-Za-z0-9_-]+):(?:\s*(.*))?$/)
    if (STATUS_FIELD.test(line) && (entry?.[1] !== "status" || Object.hasOwn(fields, "status"))) {
      throw new BlogPublishingError("文章状态格式无效或重复，请在 Obsidian 中检查 status。", 422)
    }
    if (!entry) continue
    activeListKey = ""
    const [, key, rawValue = ""] = entry
    if (!rawValue.trim()) {
      activeListKey = key
      fields[key] = []
      continue
    }
    if (key === "tags") fields[key] = parseArray(rawValue)
    else fields[key] = parseScalar(rawValue)
  }

  const body = markdown.slice(match[0].length)
    .replace(/^\s*(?:<span class=["']blog-tag["'][\s\S]*?<\/span>\s*)+(?:<a class=["']blog-tag-link["'][\s\S]*?<\/a>)?\s*/i, "")
    .trimStart()
  return { fields, body }
}

function parseScalar(rawValue) {
  const value = rawValue.trim()
  if (value.startsWith('"') && value.endsWith('"')) {
    try { return JSON.parse(value) } catch { return value.slice(1, -1) }
  }
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replace(/''/g, "'")
  if (value === "true") return true
  if (value === "false") return false
  return value
}

function parseArray(rawValue) {
  const value = rawValue.trim()
  if (!value.startsWith("[") || !value.endsWith("]")) return [parseScalar(value)].filter(Boolean)
  const inner = value.slice(1, -1).trim()
  if (!inner) return []
  try {
    const parsed = JSON.parse(value)
    if (Array.isArray(parsed)) return parsed.map(String)
  } catch { /* accept the simple YAML list syntax used by the existing vault */ }
  return inner.split(",").map((item) => parseScalar(item)).filter(Boolean)
}

function safeFilenameBase(value) {
  const base = String(value || "")
  if (base.length > 120 || base === "." || base === ".." || /[\\/:*?"<>|\u0000-\u001f]/u.test(base) || /[. ]$/u.test(base)) {
    throw new BlogPublishingError("文章标识不合法。", 400)
  }
  if (!/^[\p{L}\p{N}._-][\p{L}\p{N} ._-]*$/u.test(base)) throw new BlogPublishingError("文章标识不合法。", 400)
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base)) throw new BlogPublishingError("文章标识不可用于文件名。", 400)
  return base
}

function normalizePublicSlug(value) {
  const slug = String(value)
    .normalize("NFC")
    .trim()
    .replace(/[/\\?#%]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
  if (!slug || slug === "." || slug === ".." || slug.length > 180) {
    throw new BlogPublishingError("文章公开地址不合法。", 422)
  }
  return slug
}

function configuredVaultRoot() {
  const value = process.env.OBSIDIAN_VAULT_PATH || DEFAULT_VAULT_ROOT
  if (!isAbsolute(value)) throw new BlogPublishingError("博客 Vault 路径必须是绝对路径。", 503)
  return resolve(value)
}

async function resolveBlogDirectory(vaultRoot = configuredVaultRoot()) {
  try {
    const canonicalRoot = await realpath(resolve(vaultRoot))
    const rootInfo = await lstat(canonicalRoot)
    if (!rootInfo.isDirectory()) throw new Error("vault is not a directory")
    const expectedBlogDirectory = join(canonicalRoot, "blog")
    const canonicalBlogDirectory = await realpath(expectedBlogDirectory)
    const blogInfo = await lstat(expectedBlogDirectory)
    const relativePath = relative(canonicalRoot, canonicalBlogDirectory)
    if (!blogInfo.isDirectory() || relativePath !== "blog" || canonicalBlogDirectory !== expectedBlogDirectory) {
      throw new Error("blog directory is not a direct vault child")
    }
    return canonicalBlogDirectory
  } catch (error) {
    if (error instanceof BlogPublishingError) throw error
    throw new BlogPublishingError("博客 Vault 或 blog/ 目录不可用，请检查本机配置。", 503)
  }
}

function metadataFor(filename, text) {
  const { fields, body } = parseBlogFrontmatter(text)
  const base = filename.replace(/\.md$/i, "")
  return {
    id: base,
    slug: normalizePublicSlug(fields.slug || base),
    title: typeof fields.title === "string" && fields.title.trim() ? fields.title.trim() : base,
    date: typeof fields.date === "string" ? fields.date : "",
    tags: Array.isArray(fields.tags) ? fields.tags.filter((tag) => typeof tag === "string") : [],
    status: getBlogStatus(fields),
    body,
    fields,
  }
}

async function getRegularMarkdownFiles(blogDirectory) {
  const entries = await readdir(blogDirectory, { withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".md") && !["index.md", "tags.md"].includes(entry.name.toLowerCase()))
    .map((entry) => entry.name)
}

export async function listBlogSourcePosts({ vaultRoot } = {}) {
  const blogDirectory = await resolveBlogDirectory(vaultRoot)
  const posts = []
  for await (const post of validSourcePosts(blogDirectory)) {
    const { body, fields, ...summary } = post
    posts.push(summary)
  }
  return posts.sort((left, right) => right.date.localeCompare(left.date) || left.title.localeCompare(right.title, "zh-CN"))
}

async function* validSourcePosts(blogDirectory) {
  for (const filename of await getRegularMarkdownFiles(blogDirectory)) {
    const text = await readFile(join(blogDirectory, filename), "utf8")
    try {
      yield metadataFor(filename, text)
    } catch (error) {
      if (!(error instanceof BlogPublishingError) || error.status !== 422) throw error
      // Keep rebuilding, so an old published copy of this file is removed too.
      console.warn("已跳过一篇元数据无效的博客文章，请在 Obsidian 中检查。")
    }
  }
}

function sourceRevision(text) {
  return createHash("sha256").update(text).digest("hex")
}

function sourcePost(filename, text) {
  const { fields, ...post } = metadataFor(filename, text)
  return { ...post, revision: sourceRevision(text) }
}

async function readSource(id, vaultRoot) {
  const filename = `${safeFilenameBase(decodeURIComponent(id))}.md`
  const blogDirectory = await resolveBlogDirectory(vaultRoot)
  const filePath = join(blogDirectory, filename)
  try {
    const info = await lstat(filePath)
    if (!info.isFile() || info.isSymbolicLink()) throw new BlogPublishingError("文章文件不可读取。", 404)
    const text = await readFile(filePath, "utf8")
    return { filePath, filename, text }
  } catch (error) {
    if (error instanceof BlogPublishingError) throw error
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      throw new BlogPublishingError("文章不存在。", 404)
    }
    throw error
  }
}

export async function getBlogSourcePost(id, { vaultRoot } = {}) {
  const { filename, text } = await readSource(id, vaultRoot)
  return sourcePost(filename, text)
}

function validatePostInput(input) {
  const title = typeof input.title === "string" ? input.title.trim() : ""
  const date = typeof input.date === "string" ? input.date.trim() : ""
  const body = typeof input.body === "string" ? input.body : ""
  const tags = input.tags === undefined ? [] : Array.isArray(input.tags) ? input.tags : null
  if (!title || title.length > 200 || /[\r\n]/.test(title)) throw new BlogPublishingError("标题必填，且不能超过 200 个字符。")
  const dateParts = date.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const parsedDate = dateParts ? new Date(Date.UTC(Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3]))) : null
  if (!dateParts || !parsedDate || parsedDate.toISOString().slice(0, 10) !== date) {
    throw new BlogPublishingError("日期格式应为 YYYY-MM-DD。")
  }
  if (body.length > MAX_MARKDOWN_LENGTH) throw new BlogPublishingError("正文不能超过 1 MB。", 413)
  if (!tags || tags.length > 20 || tags.some((tag) => typeof tag !== "string" || !tag.trim() || tag.trim().length > 40 || /[\r\n,]/.test(tag))) {
    throw new BlogPublishingError("标签最多 20 个，每个标签不超过 40 个字符。")
  }
  return { title, date, body, tags: tags.map((tag) => tag.trim()) }
}

function serializeFrontmatter(original, updates, body) {
  const match = original.match(FRONTMATTER)
  const originalBody = match ? original.slice(match[0].length) : original
  const existingLines = match ? match[1].split(/\r?\n/) : []
  const keys = new Set(Object.keys(updates))
  const preserved = []
  let skipping = false
  for (const line of existingLines) {
    if (/^\s*#/.test(line)) {
      preserved.push(line)
      continue
    }
    if (/^[^\s#][^:]*:/.test(line)) {
      const key = line.slice(0, line.indexOf(":")).trim()
      skipping = keys.has(key)
    }
    if (!skipping) preserved.push(line)
  }
  const updatedLines = Object.entries(updates).map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
  const lines = [...preserved.filter((line) => line.trim()), ...updatedLines]
  return `---\n${lines.join("\n")}\n---\n${body ?? originalBody}`
}

function conflict() {
  return new BlogPublishingError("文章已被其他编辑器修改或正在保存，请先复制当前修改，再刷新文章。", 409)
}

async function atomicWriteBlogFile(filePath, contents, { createOnly = false, revision } = {}) {
  const directory = dirname(filePath)
  // An exclusive temporary file serializes competing writes to the same source.
  const temporaryPath = join(directory, `.persona-${revision ? basename(filePath) : randomUUID()}.tmp`)
  let temporary
  try {
    temporary = await open(temporaryPath, "wx", 0o600)
    try {
      await temporary.writeFile(contents, "utf8")
    } finally {
      await temporary.close()
    }
    if (createOnly) {
      await link(temporaryPath, filePath)
    } else {
      if (revision) {
        const info = await lstat(filePath)
        if (!info.isFile() || sourceRevision(await readFile(filePath, "utf8")) !== revision) throw conflict()
      }
      await rename(temporaryPath, filePath)
      temporary = undefined
    }
  } catch (error) {
    if (error instanceof BlogPublishingError) throw error
    if (revision && (error.code === "EEXIST" || error.code === "ENOENT")) throw conflict()
    if (error && typeof error === "object" && "code" in error && error.code === "EEXIST") {
      throw new BlogPublishingError("同名文章已存在，请刷新列表后重试。", 409)
    }
    throw new BlogPublishingError("文章写入失败，请检查 Vault 文件权限。", 500)
  } finally {
    if (temporary) await rm(temporaryPath, { force: true }).catch(() => undefined)
  }
}

function slugifyTitle(title, date) {
  const latin = title.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60)
  return `${date.replace(/-/g, "")}-${latin || "post"}-${randomUUID().slice(0, 6)}`
}

export async function createBlogDraft(input, { vaultRoot } = {}) {
  const post = validatePostInput(input)
  const blogDirectory = await resolveBlogDirectory(vaultRoot)
  const id = safeFilenameBase(slugifyTitle(post.title, post.date))
  const filePath = join(blogDirectory, `${id}.md`)
  const markdown = serializeFrontmatter("", { title: post.title, date: post.date, tags: post.tags, status: "draft" }, post.body)
  await atomicWriteBlogFile(filePath, markdown, { createOnly: true })
  return sourcePost(`${id}.md`, markdown)
}

export async function updateBlogSourcePost(id, input, options = {}) {
  return saveBlogSource(id, input.revision, { ...validatePostInput(input), status: input.status }, options)
}

export async function changeBlogSourceStatus(id, status, revision, options = {}) {
  if (!BLOG_STATUSES.has(status)) throw new BlogPublishingError("文章状态无效。")
  return saveBlogSource(id, revision, { status }, options)
}

async function saveBlogSource(id, revision, changes, { vaultRoot, publicDataDir }) {
  if (typeof revision !== "string" || !revision) throw new BlogPublishingError("缺少文章版本，请刷新文章。", 428)
  const { filename, filePath, text } = await readSource(id, vaultRoot)
  if (revision !== sourceRevision(text)) throw conflict()
  const current = metadataFor(filename, text)
  const { body, status = current.status, ...fields } = changes
  if (!BLOG_STATUSES.has(status)) throw new BlogPublishingError("文章状态无效。")
  const markdown = serializeFrontmatter(text, { ...fields, status }, body)
  const saved = sourcePost(filename, markdown)
  await atomicWriteBlogFile(filePath, markdown, { revision })
  if (current.status === "published" || status === "published") {
    await refreshPublicBlog({ vaultRoot, publicDataDir })
  }
  return saved
}

export function syncPublicBlog({ vaultRoot, publicDataDir } = {}) {
  return syncBlogDirectory({ vaultRoot: vaultRoot ?? configuredVaultRoot(), publicDataDir: publicDataDir ?? PUBLIC_DATA_DIR })
}

async function refreshPublicBlog({ vaultRoot, publicDataDir } = {}) {
  try {
    await syncPublicBlog({ vaultRoot, publicDataDir })
  } catch (error) {
    throw new BlogPublishingError("文章已写入 Vault，但公开索引刷新失败；请检查其他文章的 frontmatter 后运行 npm.cmd run sync -- --blog-only。", 503)
  }
}

export async function syncBlogDirectory({ vaultRoot, publicDataDir }) {
  const effectiveVaultRoot = vaultRoot ?? configuredVaultRoot()
  let blogDirectory
  try {
    blogDirectory = await resolveBlogDirectory(effectiveVaultRoot)
  } catch (error) {
    if (error instanceof BlogPublishingError && error.status === 503 && !existsSync(join(resolve(effectiveVaultRoot), "blog"))) return false
    throw error
  }

  const posts = []
  for await (const post of validSourcePosts(blogDirectory)) {
    if (post.status !== "published") continue
    posts.push({ slug: post.slug, title: post.title, date: post.date, tags: post.tags, markdown: post.body })
  }
  posts.sort((left, right) => {
    if (!left.date && !right.date) return left.title.localeCompare(right.title, "zh-CN")
    if (!left.date) return 1
    if (!right.date) return -1
    return right.date.localeCompare(left.date)
  })
  const seenSlugs = new Set()
  for (const post of posts) {
    if (seenSlugs.has(post.slug)) throw new BlogPublishingError(`公开文章 slug 重复：${post.slug}`, 422)
    seenSlugs.add(post.slug)
  }

  const dataDirectory = resolve(publicDataDir)
  await mkdir(dataDirectory, { recursive: true })
  const canonicalDataDirectory = await realpath(dataDirectory)
  const dataInfo = await lstat(dataDirectory)
  if (!dataInfo.isDirectory() || dataInfo.isSymbolicLink() || canonicalDataDirectory !== dataDirectory) {
    throw new BlogPublishingError("公开博客读模型目录不是安全的本机目录。", 500)
  }
  const generatedBlogDirectory = join(dataDirectory, "blog")
  await mkdir(generatedBlogDirectory, { recursive: true })
  const blogDataInfo = await lstat(generatedBlogDirectory)
  const canonicalBlogDataDirectory = await realpath(generatedBlogDirectory)
  if (!blogDataInfo.isDirectory() || blogDataInfo.isSymbolicLink() || canonicalBlogDataDirectory !== generatedBlogDirectory) {
    throw new BlogPublishingError("公开博客文章目录不是安全的本机目录。", 500)
  }
  const desiredFiles = new Set(posts.map((post) => `${post.slug}.md`))
  for (const entry of await readdir(generatedBlogDirectory, { withFileTypes: true })) {
    if (entry.name.toLowerCase().endsWith(".md") && !desiredFiles.has(entry.name)) await unlink(join(generatedBlogDirectory, entry.name))
  }
  for (const post of posts) await atomicWriteBlogFile(join(generatedBlogDirectory, `${post.slug}.md`), post.markdown)
  await atomicWriteBlogFile(
    join(dataDirectory, "blog-posts.json"),
    `${JSON.stringify(posts.map(({ slug, title, date, tags }) => ({ slug, title, date, tags })), null, 2)}\n`,
  )
  return true
}
