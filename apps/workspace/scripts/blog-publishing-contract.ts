import assert from "node:assert/strict"
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  changeBlogSourceStatus,
  createBlogDraft,
  getBlogSourcePost,
  listBlogSourcePosts,
  syncBlogDirectory,
  updateBlogSourcePost,
} from "../src/server/blogPublishing.js"

// Windows runners can expose TEMP via a short name or junction. Give the
// publisher a canonical sandbox while retaining its strict output path checks.
const sandbox = await mkdtemp(join(await realpath(tmpdir()), "workspace-blog-contract-"))
const vaultRoot = join(sandbox, "vault")
const blogDirectory = join(vaultRoot, "blog")
const publicDataDirectory = join(sandbox, "public-data")

try {
  await mkdir(blogDirectory, { recursive: true })
  await writeFile(join(blogDirectory, "legacy-post.md"), [
    "---",
    'title: "既有文章"',
    "date: 2026-10-01",
    "tags:",
    "  - 工作流",
    "  - 写作",
    "cover: images/cover.png",
    "---",
    "既有正文。",
    "",
  ].join("\n"), "utf8")
  await writeFile(join(blogDirectory, "private-draft.md"), [
    "---", 'title: "私有草稿"', "date: 2026-10-02", 'status: "draft"', "---", "不能公开。", "",
  ].join("\n"), "utf8")
  await writeFile(join(blogDirectory, "old-post.md"), [
    "---", 'title: "已归档"', "date: 2026-09-01", 'status: "archived"', "---", "旧正文。", "",
  ].join("\n"), "utf8")

  await syncBlogDirectory({ vaultRoot, publicDataDir: publicDataDirectory })
  const initial = await listBlogSourcePosts({ vaultRoot })
  assert.equal(initial.length, 3, "workspace lists published, draft, and archived source files")
  assert.equal(initial.find((post) => post.id === "legacy-post")?.status, "published", "missing status preserves existing public posts")
  const legacy = await getBlogSourcePost("legacy-post", { vaultRoot })
  await updateBlogSourcePost("legacy-post", {
    revision: legacy.revision,
    title: "更新后的既有文章",
    date: "2026-10-01",
    tags: ["工作流", "写作"],
    body: "更新正文。",
  }, { vaultRoot, publicDataDir: publicDataDirectory })
  assert.match(await readFile(join(blogDirectory, "legacy-post.md"), "utf8"), /cover: images\/cover\.png/, "unrelated existing frontmatter is preserved when edited")

  const manifestPath = join(publicDataDirectory, "blog-posts.json")
  const firstManifest = JSON.parse(await readFile(manifestPath, "utf8")) as Array<{ slug: string; title: string }>
  assert.deepEqual(firstManifest.map((post) => post.slug), ["legacy-post"], "only published content enters public index")
  assert.equal(firstManifest.some((post) => post.title === "私有草稿"), false)

  const draft = await createBlogDraft({
    title: "My new note",
    date: "2026-10-08",
    tags: ["产品", "写作"],
    body: "# Draft body\n\nPrivate until published.",
  }, { vaultRoot, publicDataDir: publicDataDirectory })
  assert.equal(draft.status, "draft", "new content starts private")
  assert.match(draft.id, /^20261008-my-new-note-/)

  const updated = await updateBlogSourcePost(draft.id, {
    revision: draft.revision,
    title: "A revised note",
    date: "2026-10-08",
    tags: ["产品"],
    body: "# Revised body\n\nUpdated from Workspace.",
  }, { vaultRoot, publicDataDir: publicDataDirectory })
  assert.equal(updated.status, "draft", "editing a draft does not publish it")
  const afterDraftSave = JSON.parse(await readFile(manifestPath, "utf8")) as Array<{ slug: string }>
  assert.deepEqual(afterDraftSave.map((post) => post.slug), ["legacy-post"])

  const options = { vaultRoot, publicDataDir: publicDataDirectory }
  const published = await changeBlogSourceStatus(draft.id, "published", updated.revision, options)
  assert.equal(published.status, "published")
  const publishedManifest = JSON.parse(await readFile(manifestPath, "utf8")) as Array<{ slug: string; title: string }>
  assert.equal(publishedManifest.length, 2)
  assert.equal(publishedManifest.find((post) => post.slug === draft.slug)?.title, "A revised note")
  assert.equal(await readFile(join(publicDataDirectory, "blog", `${draft.slug}.md`), "utf8"), "# Revised body\n\nUpdated from Workspace.")

  const archived = await changeBlogSourceStatus(draft.id, "archived", published.revision, options)
  const archivedManifest = JSON.parse(await readFile(manifestPath, "utf8")) as Array<{ slug: string }>
  assert.deepEqual(archivedManifest.map((post) => post.slug), ["legacy-post"], "archiving removes public index and body copy")

  const copy = join(publicDataDirectory, "blog", `${draft.slug}.md`)
  await assert.rejects(readFile(copy), { code: "ENOENT" })
  const restored = await changeBlogSourceStatus(draft.id, "draft", archived.revision, options)
  const restoredManifest = JSON.parse(await readFile(manifestPath, "utf8")) as Array<{ slug: string }>
  assert.deepEqual(restoredManifest.map((post) => post.slug), ["legacy-post"], "restoring only returns an article to private draft state")

  const file = join(blogDirectory, `${draft.id}.md`)
  const external = await readFile(file, "utf8") + "\nExternal edit"
  await writeFile(file, external)
  await assert.rejects(updateBlogSourcePost(draft.id, { ...restored, body: "stale" }, options), { status: 409 })
  await assert.rejects(changeBlogSourceStatus(draft.id, "published", restored.revision, options), { status: 409 })
  await assert.rejects(updateBlogSourcePost(draft.id, { ...restored, revision: undefined }, options), { status: 428 })
  await assert.rejects(changeBlogSourceStatus(draft.id, "published", undefined, options), { status: 428 })
  assert.equal(await readFile(file, "utf8"), external, "external edits survive stale or unversioned writes")

  const refreshed = await getBlogSourcePost(draft.id, options)
  const competing = await Promise.allSettled(["first", "second"].map(body =>
    updateBlogSourcePost(draft.id, { ...refreshed, body }, options)))
  assert.equal(competing.filter(result => result.status === "fulfilled").length, 1)
  assert.equal(competing.find(result => result.status === "rejected")?.reason.status, 409)

  const latest = await getBlogSourcePost(draft.id, options)
  const visible = await changeBlogSourceStatus(draft.id, "published", latest.revision, options)
  const hidden = await updateBlogSourcePost(draft.id, { ...visible, status: "draft", body: "Private changes" }, options)
  assert.equal(hidden.status, "draft")
  await assert.rejects(readFile(copy), { code: "ENOENT" })
  await changeBlogSourceStatus(draft.id, "published", hidden.revision, options)
  for (const malformed of [
    "---\ntitle: Incomplete\nstatus: draft\nPrivate draft",
    "---\nstatus: false\n---\nPrivate draft",
    "---\nstatus: draft\nstatus: published\n---\nPrivate draft",
    "---\n status: draft\n---\nPrivate draft",
  ]) {
    await writeFile(file, malformed)
    await syncBlogDirectory(options)
    const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Array<{ slug: string }>
    assert.deepEqual(manifest.map(post => post.slug), ["legacy-post"], "malformed metadata cannot publish a post or block removal")
    await assert.rejects(readFile(copy), { code: "ENOENT" })
  }

  await assert.rejects(getBlogSourcePost("../escape", { vaultRoot }), /标识/)
  console.log("workspace blog publishing contract ok")
} finally {
  await rm(sandbox, { recursive: true, force: true })
}
