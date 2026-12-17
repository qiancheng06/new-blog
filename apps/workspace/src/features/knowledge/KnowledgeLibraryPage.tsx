"use client"

import { BookOpen, ChevronRight, ExternalLink, FileText, Pin, RefreshCw, Search } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { type KnowledgeCategory, type KnowledgePage } from "@/shared/data/workspaceData"
import { contentUrl } from "@/shared/data/workspaceSources"
import { useSidebarFavorites } from "@/features/workspace/sidebarFavorites"
import { useWorkspaceSnapshot } from "@/features/workspace/WorkspaceDataProvider"

export function KnowledgeLibraryPage({ initialCategory = "all" }: { initialCategory?: string }) {
  const { categories, loading, errors, refresh } = useWorkspaceSnapshot()
  const [selectedCategory, setSelectedCategory] = useState(initialCategory)
  const [query, setQuery] = useState("")
  const [pinnedOnly, setPinnedOnly] = useState(false)
  const { toggleFavorite, isFavorite, isFull } = useSidebarFavorites()
  useEffect(() => { setQuery(new URLSearchParams(location.search).get("q") ?? "") }, [])
  const allPages = useMemo(() => categories.filter(category => category.category !== "inbox").flatMap(category => category.pages.map(page => ({ category, page }))), [categories])
  const inboxCount = useMemo(() => categories.filter(category => category.category === "inbox").reduce((sum, category) => sum + category.pages.reduce((count, page) => count + (page.count ?? 1), 0), 0), [categories])
  const visiblePages = allPages.filter(({ category, page }) =>
    (selectedCategory === "all" || category.category === selectedCategory)
    && (!pinnedOnly || isFavorite(favoriteId(category,page)))
    && (!query.trim() || `${page.name} ${category.label} ${category.sub ?? ""}`.toLowerCase().includes(query.trim().toLowerCase())))
  const featured = allPages.find(({category,page})=>isFavorite(favoriteId(category,page))) ?? allPages[0]
  const isInbox=initialCategory==="inbox"
  return <main className="knowledge-library-page">
    <div className="page-heading compact-page-heading"><div><p className="eyebrow">工作区 / {isInbox ? "收件箱" : "知识库"}</p><h1>{isInbox ? "收件箱" : "知识库"}</h1><p className="heading-subtitle">{isInbox ? "此处只显示待整理资料数量；收件箱正文有意不发布到内容站。" : "让笔记、资料和上下文随时可用。"}</p></div><a href={contentUrl("/knowledge/")} target="_blank" rel="noopener noreferrer" className="quiet-button"><ExternalLink size={15} aria-hidden="true" />{isInbox ? "打开知识库首页" : "打开内容站"}</a></div>
    {isInbox ? null : <div className="knowledge-toolbar"><label className="inline-search"><Search size={16} aria-hidden="true" /><input aria-label="搜索知识库" value={query} placeholder="搜索笔记和分类…" onChange={event=>setQuery(event.target.value)} /></label><div className="segmented-control"><button type="button" className={!pinnedOnly?"active":""} aria-pressed={!pinnedOnly} onClick={()=>setPinnedOnly(false)}>全部</button><button type="button" className={pinnedOnly?"active":""} aria-pressed={pinnedOnly} onClick={()=>setPinnedOnly(true)}>已固定</button></div><button type="button" className="icon-button" aria-label="刷新知识索引" disabled={loading} onClick={()=>void refresh()}><RefreshCw size={16} aria-hidden="true" /></button></div>}
    {loading ? <p className="demo-state">正在读取知识索引…</p> : errors.knowledge ? <p className="demo-state" role="status">{errors.knowledge}</p> : isInbox ? <section className="inbox-count-card" aria-label="收件箱待整理数量"><span className="eyebrow">Obsidian · 只读数量</span><strong>{inboxCount}</strong><span>篇待整理资料</span><p>收件箱正文不会复制到工作台或公开内容站。</p></section> : <div className="knowledge-layout">
      {featured && !isInbox && <article className="module-card knowledge-feature"><div className="card-topline"><span className="status-label"><span className="status-dot blue" aria-hidden="true" />{isFavorite(favoriteId(featured.category,featured.page))?"固定内容":"笔记入口"}</span><span className="source-count">{featured.category.label}</span></div><div className="knowledge-feature-icon"><BookOpen size={20} aria-hidden="true" /></div><h3>{featured.page.name}</h3><p>把已有资料带回当前工作区，继续整理和推进。</p><div className="card-meta"><span>{featured.category.label}</span></div><a href={contentUrl(featured.page.link || "/knowledge/")} target="_blank" rel="noopener noreferrer" className="module-link">打开笔记<ChevronRight size={15} aria-hidden="true" /></a></article>}
      <section className="knowledge-list" aria-live="polite">
        <div className="list-heading">
          <div>
            <p className="eyebrow">{selectedCategory === "all" ? "内容索引" : categories.find(category => category.category === selectedCategory)?.label}</p>
            <h3 id="knowledge-index-heading">{pinnedOnly ? "固定的笔记" : "笔记与资料"}</h3>
          </div>
          <span className="source-count">{visiblePages.length} / {allPages.length} 篇内容</span>
        </div>
        <div className="knowledge-index-scroll" role="region" aria-labelledby="knowledge-index-heading" tabIndex={0}>
          {visiblePages.length === 0 && <p className="demo-state">没有匹配的内容。</p>}
          {visiblePages.map(({category,page}) => <KnowledgeRow key={favoriteId(category,page)} category={category} page={page} pinned={isFavorite(favoriteId(category,page))} pinDisabled={isFull && !isFavorite(favoriteId(category,page))} onTogglePin={() => toggleFavorite({id:favoriteId(category,page),label:page.name,href:contentUrl(page.link || "/knowledge/"),kind:"knowledge"})} />)}
        </div>
      </section>
    </div>}
    {!isInbox && <div className="knowledge-categories"><div className="list-heading"><div><p className="eyebrow">分类</p><h3>按主题浏览</h3></div><button type="button" className="text-button" onClick={()=>setSelectedCategory("all")}>全部内容<ChevronRight size={14} aria-hidden="true" /></button></div><div className="category-grid">{categories.filter(category => category.category !== "inbox").map(category=><button key={category.category} type="button" className="category-card" aria-pressed={selectedCategory===category.category} onClick={()=>setSelectedCategory(category.category)}><span><BookOpen size={17} aria-hidden="true" /></span><strong>{category.label}</strong><small>{category.pages.length} 篇</small><ChevronRight size={15} aria-hidden="true" /></button>)}</div></div>}
  </main>
}

function KnowledgeRow({category,page,pinned,pinDisabled,onTogglePin}:{category:KnowledgeCategory;page:KnowledgePage;pinned:boolean;pinDisabled:boolean;onTogglePin:()=>void}) {
  const href = contentUrl(page.link || "/knowledge/")

  return (
    <article className="knowledge-row">
      <span className="knowledge-row-icon" aria-hidden="true"><FileText size={15} /></span>
      <div>
        <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${page.name}（新标签页打开）`}>
          <strong>{page.name}</strong>
        </a>
        <span>{category.label}</span>
      </div>
      <button
        className={`pin-button ${pinned ? "active" : ""}`}
        type="button"
        aria-label={pinned ? `取消固定${page.name}` : `固定${page.name}`}
        title={pinDisabled ? "固定入口已满" : pinned ? "取消固定" : "固定到侧栏"}
        aria-pressed={pinned}
        disabled={pinDisabled}
        onClick={onTogglePin}
      >
        <Pin size={15} aria-hidden="true" />
      </button>
      <a className="open-note" href={href} target="_blank" rel="noopener noreferrer" aria-label={`打开${page.name}（新标签页）`}>
        <ChevronRight size={15} aria-hidden="true" />
      </a>
    </article>
  )
}
function favoriteId(category:KnowledgeCategory,page:KnowledgePage) { return `knowledge:${category.category}:${page.link || page.name}` }
