"use client"

import { useEffect, useRef, useState, type RefObject } from "react"
import { createPortal } from "react-dom"
import { BookOpen, ChevronLeft, FolderTree, Inbox, MessageCircleQuestion, Plus, RefreshCw, Search, X } from "lucide-react"
import { useDesktopSession } from "../workspace/DesktopPairingGate"
import { reviewDate } from "../life/videos/video"
import { failure, knowledge, platforms, sharedUrl, topics, type Card, type Catalog, type Filters } from "./knowledge"
import { ArticleView, ItemForm } from "./Article"
import { Ask, CategoryManager } from "./Tools"
import styles from "./library.module.css"

type Entry = { search?: RefObject<HTMLInputElement | null>; date?: string; videoId?: string }

export function KnowledgeEntry(props: Entry) {
  const { session, isDesktop } = useDesktopSession()
  if (!isDesktop || !session?.paired || !session.deviceId || !session.apiBaseUrl) return null
  return <Launcher key={JSON.stringify([session.apiBaseUrl, session.deviceId, props.date, props.videoId])} {...props} />
}

function Launcher({ search, date, videoId }: Entry) {
  const [start, setStart] = useState<{ q?: string; item?: Card; notice?: string }>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")

  async function launch() {
    if (!videoId) {
      const q = search?.current?.value.trim()
      if (search?.current) search.current.value = ""
      setStart({ q })
      return
    }
    setPending(true)
    setError("")
    try {
      const { item, created } = await knowledge.save({ videoId })
      setStart({ item, notice: created ? "已收录视频，待看安排保持不变。" : "已在知识库，保留原有编辑。" })
    } catch (e) { setError(failure(e)) }
    finally { setPending(false) }
  }

  return <>
    <button type="button" className={search ? styles.trigger : date ? "compact-button" : undefined}
      disabled={pending} title={search ? "输入关键词搜索知识库，粘贴链接收录，留空浏览全部" : undefined} onClick={launch}>
      <BookOpen size={13} aria-hidden />
      {date ? "当日归档" : videoId ? pending ? "收录中…" : error ? "重试收录" : "收进知识库" : "知识库"}
    </button>
    {error && <span role="alert">{error}</span>}
    {start && createPortal(<Library {...start} date={date} close={() => setStart(undefined)} />, document.body)}
  </>
}

type Page = "browse" | "new" | "categories" | "ask" | "edit"

function Library({ q, date, item, notice, close }: {
  q?: string; date?: string; item?: Card; notice?: string; close: () => void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const [initialUrl, setInitialUrl] = useState(() => q && sharedUrl(q) || "")
  const [page, setPage] = useState<Page>(initialUrl ? "new" : "browse")
  const [search, setSearch] = useState(initialUrl ? "" : q ?? "")
  const [filters, setFilters] = useState<Filters>({ ...(q && !initialUrl && { q }), ...(date && { date }) })
  const [unfiled, setUnfiled] = useState(false)
  const [catalog, setCatalog] = useState<Catalog>({ items: [], categories: [] })
  const [selected, setSelected] = useState<Card | undefined>(item)
  const [message, setMessage] = useState(notice ?? "")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const [returnToAsk, setReturnToAsk] = useState(false)
  const categories = topics(catalog.categories)
  const rows = catalog.items.filter(row => !unfiled || !row.categoryId)
  const current = selected ?? rows[0]
  const browsing = page === "browse"
  const filtered = unfiled || Object.keys(filters).length > 0

  useEffect(() => {
    modal.current?.showModal()
  }, [])
  useEffect(() => {
    let live = true
    setLoading(true)
    setError("")
    knowledge.list(filters).then(result => {
      if (live) setCatalog(result)
    }).catch(e => {
      if (live) setError(failure(e))
    }).finally(() => {
      if (live) setLoading(false)
    })
    return () => { live = false }
  }, [filters, version])

  function refresh() {
    setVersion(n => n + 1)
  }
  function filter(next: Filters, inbox = unfiled) {
    setSelected(undefined)
    setMessage("")
    setReturnToAsk(false)
    setUnfiled(inbox)
    setFilters(Object.fromEntries(Object.entries(next).filter(([, value]) => value)))
    setCatalog(last => ({ ...last, items: [] }))
  }
  function reset() {
    setSearch("")
    filter({}, false)
  }
  function show(row: Card, feedback = "") {
    setPage("browse")
    setMessage(feedback)
    setSelected(row)
  }
  function saved(row: Card, feedback: string) {
    if (page === "new") { setInitialUrl(""); reset() }
    show(row, feedback)
    refresh()
  }
  function back() {
    if (page === "new") setInitialUrl("")
    if (page === "edit") setPage("browse")
    else if (browsing && returnToAsk) setPage("ask")
    else {
      if (browsing) setSelected(undefined)
      setPage("browse")
      setMessage("")
      setReturnToAsk(false)
    }
  }

  return <dialog aria-label="个人知识库" ref={modal} className={styles.library} onClose={close}
    onCancel={e => { if (busy || !browsing) { e.preventDefault(); if (!busy) back() } }}
    onKeyDown={e => e.stopPropagation()}>
    <header className={styles.header}>
      <BookOpen size={18} aria-hidden /><strong>知识库</strong>
      {browsing ? <>
        <button type="button" disabled={busy} onClick={() => setPage("ask")}><MessageCircleQuestion size={15} />问资料</button>
        <button type="button" className={styles.primary} disabled={busy} onClick={() => setPage("new")}><Plus size={15} />收录</button>
      </> : <button type="button" disabled={busy} onClick={back}><ChevronLeft size={14} />返回</button>}
      <button type="button" aria-label="关闭知识库" disabled={busy} onClick={() => modal.current?.close()}><X size={16} /></button>
    </header>
    <div className={styles.layout} data-open={!!selected || !browsing}>
      <fieldset className={styles.sidebar} disabled={busy || !browsing}>
        <form className={styles.search} onSubmit={e => { e.preventDefault(); filter({ ...filters, q: search.trim() }) }}>
          <input aria-label="搜索资料" placeholder="搜索标题、正文、批注…" value={search} maxLength={200}
            onChange={e => setSearch(e.target.value)} />
          <button type="submit" aria-label="搜索知识库"><Search size={15} /></button>
        </form>
        <div className={styles.row}>
          <select aria-label="筛选分类" className={styles.grow} value={filters.categoryId ?? ""}
            onChange={e => filter({ ...filters, categoryId: e.target.value }, false)}>
            <option value="">全部分类</option>
            {categories.map(c => <option key={c.id} value={c.id}>{c.path}</option>)}
          </select>
          <button type="button" title="管理分类" aria-label="管理分类" onClick={() => setPage("categories")}><FolderTree size={15} />管理</button>
        </div>
        <div className={styles.row}>
          <button type="button" aria-pressed={unfiled} onClick={() => filter({ ...filters, categoryId: "" }, !unfiled)}><Inbox size={14} />待整理</button>
          <form className={styles.grow} key={filters.tag ?? ""} onSubmit={e => {
            e.preventDefault()
            filter({ ...filters, tag: String(new FormData(e.currentTarget).get("tag")).trim() })
          }}>
            <input name="tag" aria-label="标签筛选" placeholder="# 标签 · 回车筛选" defaultValue={filters.tag} />
          </form>
        </div>
        {filters.date && <small>{filters.date} 学习日 · 上海 03:00 切日</small>}
        <div className={styles.row}>
          <small className={styles.grow}>{loading ? "读取中…" : error ? "读取失败" : rows.length + " 条资料"}</small>
          {filtered && <button type="button" onClick={reset}>清除筛选</button>}
          <button aria-label="刷新资料" disabled={loading} onClick={() => { setSelected(undefined); refresh() }}><RefreshCw size={13} /></button>
        </div>
        {error && <p role="alert">{error} <button onClick={refresh}>重试</button></p>}
        {!loading && !error && !rows.length && <p>{filtered ? "没有匹配的资料。" : "还没有资料。点「收录」粘贴网页，或从待看收进视频。"}</p>}
        <div className={styles.results}>
          {rows.map(row => <button type="button" key={row.id} aria-pressed={current?.id === row.id}
            onClick={() => { setReturnToAsk(false); show(row) }}>
            <small>{platforms[row.source]} · {reviewDate(row.createdAt)} · {categories.find(c => c.id === row.categoryId)?.name ?? "待整理"}</small>
            <strong>{row.title || row.url}</strong>
            <span>{row.summary || row.note || (row.status === "failed" ? "提取失败" : "待补充正文或字幕")}</span>
          </button>)}
        </div>
      </fieldset>
      <section className={styles.detail} key={page === "ask" || returnToAsk ? "ask" : browsing ? page + current?.id : page}>
        {browsing && selected && <button className={returnToAsk ? undefined : styles.back} disabled={busy} onClick={back}>
          <ChevronLeft size={14} />{returnToAsk ? "返回问答" : "资料列表"}</button>}
        {browsing && message && <p role="status">{message}</p>}
        {browsing && (current
          ? <ArticleView key={current.id + ":" + current.revision + ":" + version} card={current} categories={categories}
              items={filtered ? undefined : catalog.items} busy={busy} setBusy={setBusy} show={show}
              edit={row => { setSelected(row); setPage("edit") }}
              tag={tag => filter({ ...filters, tag })}
              saved={saved} removed={() => { setSelected(undefined); setReturnToAsk(false); filter(filters); setMessage("已删除资料。") }} />
          : <div className={styles.blank}><BookOpen size={30} /><strong>个人资料归档</strong><p>选择资料查看摘要与原文</p></div>)}
        {(page === "new" || page === "edit") && <ItemForm initialUrl={initialUrl} item={page === "edit" ? selected : undefined}
          categories={categories} busy={busy} setBusy={setBusy} saved={saved} cancel={back} />}
        {page === "categories" && <CategoryManager categories={categories} busy={busy} setBusy={setBusy} refresh={() => {
          reset(); refresh()
        }} />}
        {(page === "ask" || returnToAsk) && <div hidden={page !== "ask"}>
          <Ask setBusy={setBusy} busy={busy} open={row => { setReturnToAsk(true); show(row) }} />
        </div>}
      </section>
    </div>
  </dialog>
}
