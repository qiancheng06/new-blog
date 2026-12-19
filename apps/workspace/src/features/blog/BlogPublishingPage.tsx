"use client"

import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { Archive, ArrowUpRight, BookOpen, Check, FilePlus2, LoaderCircle, PenLine, RefreshCw, Send, Sparkles } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { isDesktopBundle, isDesktopBundleBuild } from "@/shared/desktop/desktopBridge"

type BlogStatus = "draft" | "published" | "archived"
interface BlogPost {
  id: string
  slug: string
  title: string
  date: string
  tags: string[]
  status: BlogStatus
  body?: string
  revision?: string
}
type Filter = "all" | BlogStatus

const publicBlogUrl = (process.env.NEXT_PUBLIC_BLOG_BASE_URL || process.env.NEXT_PUBLIC_BLOG_URL)?.replace(/\/+$/, "") || "http://127.0.0.1:5175"

export function BlogPublishingPage() {
  const [desktopMode, setDesktopMode] = useState(() => isDesktopBundleBuild())
  const [posts, setPosts] = useState<BlogPost[]>([])
  const [selected, setSelected] = useState<BlogPost | null>(null)
  const [isNew, setIsNew] = useState(false)
  const [filter, setFilter] = useState<Filter>("all")
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [mobilePreview, setMobilePreview] = useState(false)
  const [savedSnapshot, setSavedSnapshot] = useState("")
  const [tagsInput, setTagsInput] = useState("")

  useEffect(() => {
    if (isDesktopBundle()) {
      setDesktopMode(true)
    }
  }, [])

  const loadPosts = useCallback(async (preserveId?: string) => {
    if (isDesktopBundle()) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError("")
    try {
      const response = await fetch("/api/blog", { cache: "no-store" })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || "博客列表暂时无法读取。")
      const nextPosts = result.items as BlogPost[]
      setPosts(nextPosts)
      if (preserveId) {
        const next = nextPosts.find((post) => post.id === preserveId)
        if (next) {
          const fullPost = await readPost(next.id)
          setSelected(fullPost)
          setSavedSnapshot(contentSnapshot(fullPost))
          setTagsInput(fullPost.tags.join(", "))
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "博客列表暂时无法读取。")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void loadPosts() }, [loadPosts])

  async function readPost(id: string): Promise<BlogPost> {
    const response = await fetch(`/api/blog/${encodeURIComponent(id)}`, { cache: "no-store" })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || "文章内容暂时无法读取。")
    return result.post as BlogPost
  }

  function startNew() {
    if (hasUnsavedChanges(selected, isNew, savedSnapshot) && !window.confirm("当前文章有未保存更改，确定放弃并新建吗？")) return
    const today = new Date()
    const localDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`
    setSelected({ id: "", slug: "", title: "", date: localDate, tags: [], status: "draft", body: "" })
    setSavedSnapshot("")
    setTagsInput("")
    setIsNew(true)
    setError("")
    setNotice("")
    setMobilePreview(false)
  }

  async function selectPost(post: BlogPost) {
    if (hasUnsavedChanges(selected, isNew, savedSnapshot) && !window.confirm("当前文章有未保存更改，确定切换文章吗？")) return
    setError("")
    setNotice("")
    setMobilePreview(false)
    try {
      const fullPost = await readPost(post.id)
      setSelected(fullPost)
      setSavedSnapshot(contentSnapshot(fullPost))
      setTagsInput(fullPost.tags.join(", "))
      setIsNew(false)
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : "文章内容暂时无法读取。") }
  }

  function changeSelected(patch: Partial<BlogPost>) {
    setSelected((current) => current ? { ...current, ...patch } : current)
  }

  async function createOrSave(status?: BlogStatus, retainBusy = false) {
    if (!selected) return
    setSaving(true)
    setError("")
    setNotice("")
    try {
      const input = {
        title: selected.title,
        date: selected.date,
        tags: selected.tags,
        body: selected.body ?? "",
        revision: selected.revision,
        ...(status ? { status } : {}),
      }
      const response = await fetch(isNew ? "/api/blog" : `/api/blog/${encodeURIComponent(selected.id)}`, {
        method: isNew ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || "文章保存失败。")
      setSelected(result.post as BlogPost)
      setSavedSnapshot(contentSnapshot(result.post as BlogPost))
      setTagsInput((result.post as BlogPost).tags.join(", "))
      setIsNew(false)
      await loadPosts()
      setNotice("更改已保存到本机 Vault。")
      return result.post as BlogPost
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "文章保存失败。")
      return null
    } finally {
      if (!retainBusy) setSaving(false)
    }
  }

  async function changeStatus(status: BlogStatus) {
    if (!selected) return
    const prompts: Record<BlogStatus, string> = {
      draft: "将文章转为草稿？它会从公开博客移除。",
      published: "确认发布？文章将出现在公开博客。",
      archived: "确认归档？文章将从公开博客移除，但 Vault 原文会保留。",
    }
    if (!window.confirm(prompts[status])) return
    setSaving(true)
    setError("")
    setNotice("")
    try {
      // Remove a published post and save any edits in one revision-checked write.
      // Never publish the edited text as an intermediate step before withdrawing.
      if (!isNew && hasUnsavedChanges(selected, false, savedSnapshot)) {
        if (await createOrSave(status, true)) setNotice(statusNotice(status))
        return
      }
      let current = selected
      if (isNew) {
        const created = await createOrSave("draft", true)
        if (!created) return
        current = created
      }
      const response = await fetch(`/api/blog/${encodeURIComponent(current.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, revision: current.revision }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || "文章状态更新失败。")
      setSelected(result.post as BlogPost)
      setSavedSnapshot(contentSnapshot(result.post as BlogPost))
      setTagsInput((result.post as BlogPost).tags.join(", "))
      await loadPosts()
      setNotice(statusNotice(status))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "文章状态更新失败。")
    } finally {
      setSaving(false)
    }
  }

  const visiblePosts = useMemo(() => posts.filter((post) => {
    if (filter !== "all" && post.status !== filter) return false
    const query = search.trim().toLocaleLowerCase()
    return !query || `${post.title} ${post.tags.join(" ")} ${post.slug}`.toLocaleLowerCase().includes(query)
  }), [posts, filter, search])

  const counts = useMemo(() => ({
    all: posts.length,
    draft: posts.filter((post) => post.status === "draft").length,
    published: posts.filter((post) => post.status === "published").length,
    archived: posts.filter((post) => post.status === "archived").length,
  }), [posts])

  const editorClass = `blog-publishing-editor ${mobilePreview ? "preview-active" : ""}`

  if (desktopMode) {
    return (
      <main className="module-page blog-publishing-page">
        <header className="module-page-header blog-publishing-header">
          <div>
            <h1>博客发布</h1>
          </div>
        </header>
        <section className="system-section" aria-label="仅 Web 端可用">
          <div className="blog-editor-empty">
            <span><BookOpen size={19} /></span>
            <strong>仅 Web 端可用</strong>
            <a className="blog-public-link" href={publicBlogUrl} target="_blank" rel="noreferrer">
              <BookOpen size={14} />打开公开博客<ArrowUpRight size={13} />
            </a>
          </div>
        </section>
      </main>
    )
  }

  return <main className="module-page blog-publishing-page">
    <header className="module-page-header blog-publishing-header">
      <div><span className="module-kicker"><PenLine size={14} />本机内容管理</span><h1>博客发布</h1><p>文章写入 Obsidian Vault；草稿保持私有，发布后才同步到公开博客。</p></div>
      <a className="blog-public-link" href={publicBlogUrl} target="_blank" rel="noreferrer"><BookOpen size={15} />打开公开博客<ArrowUpRight size={14} /></a>
    </header>

    <div className="blog-publishing-layout">
      <aside className="blog-post-library" aria-label="博客文章列表" inert={saving}>
        <div className="blog-library-heading"><div><strong>文章</strong><span>{posts.length} 篇</span></div><button type="button" onClick={startNew} aria-label="新建文章"><FilePlus2 size={16} />新建</button></div>
        <label className="blog-search"><BookOpen size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索标题或标签" /></label>
        <div className="blog-status-filter" role="tablist" aria-label="文章状态">
          {(["all", "draft", "published", "archived"] as const).map((status) => <button type="button" role="tab" aria-selected={filter === status} className={filter === status ? "active" : ""} key={status} onClick={() => setFilter(status)}>{statusLabel(status)}<span>{counts[status]}</span></button>)}
        </div>
        <div className="blog-post-list">
          {loading && posts.length === 0 ? <p className="blog-list-placeholder"><LoaderCircle size={15} className="spin" />读取文章中…</p> : null}
          {!loading && visiblePosts.length === 0 ? <p className="blog-list-placeholder">{search ? "没有匹配文章" : "这里还没有文章"}</p> : null}
          {visiblePosts.map((post) => <button type="button" key={post.id} className={`blog-post-row ${selected?.id === post.id && !isNew ? "active" : ""}`} onClick={() => void selectPost(post)}>
            <span className={`blog-status-dot ${post.status}`} />
            <span className="blog-post-row-copy"><strong>{post.title}</strong><small>{post.date || "未设置日期"} · {post.tags.slice(0, 2).join(" / ") || "无标签"}</small></span>
            <span className={`blog-status-label ${post.status}`}>{statusLabel(post.status)}</span>
          </button>)}
        </div>
        <button className="blog-refresh" type="button" disabled={loading} onClick={() => { if (!hasUnsavedChanges(selected, isNew, savedSnapshot) || window.confirm("刷新会放弃当前未保存更改，继续吗？")) void loadPosts(selected?.id) }}><RefreshCw size={14} />刷新文章</button>
      </aside>

      <section className="blog-editor-surface" aria-label="文章编辑器">
        {!selected ? <div className="blog-editor-empty"><span><Sparkles size={19} /></span><strong>选择一篇文章，或开始新建</strong><p>新建文章默认保存为草稿，不会进入公开博客。</p><button type="button" onClick={startNew}><FilePlus2 size={15} />新建文章</button></div> : <>
          <header className="blog-editor-toolbar">
            <div><span className={`blog-status-label ${selected.status}`}>{statusLabel(selected.status)}</span><span className="blog-editor-source">{isNew ? "尚未保存" : "Obsidian Vault · blog/"}</span></div>
            <button type="button" className="blog-preview-switch" onClick={() => setMobilePreview((current) => !current)}>{mobilePreview ? "返回编辑" : "预览"}</button>
          </header>
          {selected.status === "published" && !isNew ? <p className="blog-public-warning"><Sparkles size={14} />保存更改会立即更新公开版本。</p> : null}
          <div className={editorClass} inert={saving}>
            <div className="blog-form-column">
              <label className="blog-field-title"><span className="sr-only">文章标题</span><input value={selected.title} onChange={(event) => changeSelected({ title: event.target.value })} placeholder="写下文章标题…" maxLength={200} /></label>
              <div className="blog-metadata-fields">
                <label><span>发布日期</span><input required type="date" value={selected.date} onChange={(event) => changeSelected({ date: event.target.value })} /></label>
                <label><span>标签</span><input value={tagsInput} onChange={(event) => { setTagsInput(event.target.value); changeSelected({ tags: event.target.value.split(",").map((tag) => tag.trim()).filter(Boolean) }) }} placeholder="用逗号分隔" /></label>
              </div>
              <label className="blog-body-field"><span className="sr-only">Markdown 正文</span><textarea value={selected.body ?? ""} onChange={(event) => changeSelected({ body: event.target.value })} placeholder="用 Markdown 写作…" spellCheck /></label>
            </div>
            <article className="blog-live-preview prose" aria-label="Markdown 预览"><div className="blog-preview-heading">实时预览</div>{selected.title ? <h1>{selected.title}</h1> : <h1 className="placeholder">文章标题</h1>}{selected.body?.trim() ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{selected.body}</ReactMarkdown> : <p className="placeholder">正文预览会显示在这里。</p>}</article>
          </div>
          {error ? <p className="blog-operation-message error" role="alert">{error}</p> : null}
          {notice ? <p className="blog-operation-message success" role="status"><Check size={14} />{notice}</p> : null}
          <footer className="blog-editor-actions">
            <span>{selected.body?.length ?? 0} 字符</span>
            <div>
              {!isNew && selected.status !== "archived" ? <button type="button" className="blog-secondary-action" disabled={saving} onClick={() => void changeStatus("archived")}><Archive size={14} />归档</button> : null}
              {!isNew && selected.status === "published" ? <button type="button" className="blog-secondary-action" disabled={saving} onClick={() => void changeStatus("draft")}>转为草稿</button> : null}
              {!isNew && selected.status === "archived" ? <button type="button" className="blog-secondary-action" disabled={saving} onClick={() => void changeStatus("draft")}>恢复为草稿</button> : null}
              <button type="button" className="blog-save-action" disabled={saving} onClick={() => void createOrSave()}>{saving ? <LoaderCircle size={14} className="spin" /> : <Check size={14} />}{isNew ? "保存草稿" : selected.status === "published" ? "保存公开更新" : "保存更改"}</button>
              {selected.status !== "published" ? <button type="button" className="blog-publish-action" disabled={saving || (!isNew && !selected.id)} onClick={() => void changeStatus("published")}>{saving ? <LoaderCircle size={14} className="spin" /> : <Send size={14} />}发布</button> : <a className="blog-open-post" href={`${publicBlogUrl}/${encodeURIComponent(selected.slug)}`} target="_blank" rel="noreferrer"><ArrowUpRight size={14} />查看文章</a>}
            </div>
          </footer>
        </>}
      </section>
    </div>
  </main>
}

function statusLabel(status: Filter) {
  return status === "all" ? "全部" : status === "draft" ? "草稿" : status === "published" ? "已发布" : "已归档"
}

function statusNotice(status: BlogStatus) {
  return status === "published" ? "文章已发布到公开博客。" : status === "archived" ? "文章已归档，并从公开索引移除。" : "文章已转为草稿。"
}

function contentSnapshot(post: BlogPost): string {
  return JSON.stringify({ title: post.title, date: post.date, tags: post.tags, body: post.body ?? "" })
}

function hasUnsavedChanges(post: BlogPost | null, isNew: boolean, savedSnapshot: string): boolean {
  if (!post) return false
  if (isNew) return Boolean(post.title.trim() || post.body?.trim() || post.tags.length)
  return contentSnapshot(post) !== savedSnapshot
}
