import { useEffect, useState } from "react"
import { Copy, Download, ExternalLink, FileText, PencilLine, Trash2 } from "lucide-react"
import { reviewDate } from "../life/videos/video"
import { failure, knowledge, KnowledgeError, openSource, platforms, sharedUrl, topics, type Card } from "./knowledge"
import styles from "./library.module.css"

type Shared = {
  categories: ReturnType<typeof topics>
  busy: boolean
  setBusy: (value: boolean) => void
  saved: (card: Card, message: string) => void
}

export function ItemForm({ initialUrl, item, categories, busy, setBusy, saved, cancel }: Shared & { initialUrl: string; item?: Card; cancel: () => void }) {
  const [url, setUrl] = useState(initialUrl)
  const [extract, setExtract] = useState(false)
  const [content, setContent] = useState(item?.content ?? "")
  const [error, setError] = useState("")
  const [latest, setLatest] = useState<Card>()
  const address = sharedUrl(url)

  async function submit(data: FormData) {
    const title = String(data.get("title")).trim()
    const note = String(data.get("note"))
    const tags = [...new Set(String(data.get("tags")).split(/[,，\n]/).map(s => s.trim()).filter(Boolean))]
    const categoryId = String(data.get("category")) || null
    const fields = { ...(title && { title }), note, tags, categoryId }
    setBusy(true)
    setError("")
    try {
      if (item) {
        const { item: updated } = await knowledge.edit(item, { ...fields, ...(item.content !== content && { content }) })
        saved(updated, "已保存修改。")
      } else if (address) {
        const result = await knowledge.save({ ...fields, url: address, ...(content.trim() && { content }), ...(extract && { extract: true }) })
        saved(result.item, result.created ? "已收进知识库。" : "这条资料已收录，保留原有编辑。")
      }
    } catch (e) {
      if (item && e instanceof KnowledgeError && e.status === 409) {
        try {
          setLatest((await knowledge.get(item.id)).item)
          setError("另一端已修改，未覆盖。请复制要保留的草稿，再查看最新版。")
        } catch (readError) { setError(failure(readError)) }
      } else setError(failure(e))
    } finally { setBusy(false) }
  }

  return <form onSubmit={e => { e.preventDefault(); void submit(new FormData(e.currentTarget)) }}>
    <fieldset className={styles.stack} disabled={busy}>
      <h2>{item ? "编辑资料" : "收录新资料"}</h2>
      {!item && <>
        <label>网页或视频<input required autoComplete="off" spellCheck={false} placeholder="粘贴公开 HTTPS 网页、B站或抖音分享"
          value={url} onChange={e => { setUrl(e.target.value); setExtract(false) }} /></label>
        {url && <small>{address ?? "请检查地址，仅支持公开 HTTPS 网页和官方视频链接。"}</small>}
        <label className={styles.row}><input type="checkbox" checked={extract} disabled={!address || !!content.trim()}
          onChange={e => setExtract(e.target.checked)} />允许服务端为此链接提取公开内容</label>
        <small>默认只保存链接和你填写的内容。请勿粘贴带有登录凭据的地址。</small>
      </>}
      <label>标题<input name="title" required={!!item} placeholder="可选，留空使用来源标题" defaultValue={item?.title} /></label>
      <label>分类<select name="category" defaultValue={item?.categoryId ?? ""}>
        <option value="">待整理</option>
        {categories.map(c => <option value={c.id} key={c.id}>{c.path}</option>)}
      </select></label>
      <label>标签<input name="tags" placeholder="多个标签用逗号分隔" defaultValue={item?.tags.join("，")} /></label>
      <label>批注<textarea name="note" rows={3} placeholder="记录想法、时间点或用途…" defaultValue={item?.note} /></label>
      <label>正文或字幕<textarea rows={item ? 9 : 5} placeholder="粘贴后保存，供生成摘要和要点" value={content}
        onChange={e => { setContent(e.target.value); setExtract(false) }} /></label>
      {error && <p role="alert">{error}</p>}
      {latest && <button type="button" onClick={() => saved(latest, "已载入最新版，请核对后编辑。")}>查看最新版 · {latest.title}</button>}
      <div className={styles.row}>
        <button type="submit" className={styles.primary} disabled={!!latest || (!item && !address)}>
          {busy ? "保存中…" : item ? "保存修改" : extract ? "收录并提取" : "确认收录"}
        </button>
        <button type="button" onClick={cancel}>取消</button>
      </div>
    </fieldset>
  </form>
}

export function ArticleView({ card, categories, busy, setBusy, items, edit, tag, show, saved, removed }: Shared & {
  card: Card; items?: Card[]; edit: (item: Card) => void; tag: (value: string) => void
  show: (item: Card) => void; removed: () => void
}) {
  const [item, setItem] = useState(card)
  const [related, setRelated] = useState<Card[]>([])
  const [error, setError] = useState("")
  const [confirm, setConfirm] = useState<"delete" | "extract">()
  const [markdown, setMarkdown] = useState("")
  const [retry, setRetry] = useState(0)
  const [stale, setStale] = useState(true)
  useEffect(() => {
    let live = true
    setStale(true)
    setError("")
    knowledge.get(card.id).then(result => {
      if (live) { setItem(result.item); setStale(false) }
    }).catch(e => {
      if (live) { setStale(true); setError(failure(e)) }
    })
    return () => { live = false }
  }, [card.id, retry])

  useEffect(() => {
    let live = true
    if (items || (!item.categoryId && !item.tags.length)) return
    knowledge.list({}).then(result => { if (live) setRelated(result.items) }).catch(() => { if (live) setRelated([]) })
    return () => { live = false }
  }, [items, item])

  const matches = (items ?? related).filter(row => row.id !== item.id &&
    ((item.categoryId && row.categoryId === item.categoryId) || item.tags.some(t => row.tags.includes(t)))).slice(0, 5)

  async function act(action: "delete" | "extract" | "export" | "open") {
    setBusy(true)
    setError("")
    setConfirm(undefined)
    try {
      if (action === "delete") {
        await knowledge.remove(item)
        removed()
      } else if (action === "extract") {
        const result = await knowledge.edit(item, { extract: true })
        saved(result.item, result.item.status === "failed" ? "未能提取，请手动补充内容。" : "已更新资料。")
      } else if (action === "export") {
        setMarkdown(await knowledge.markdown(item.id))
      } else await openSource(item)
    } catch (e) {
      if (e instanceof KnowledgeError && e.status === 409) {
        try { saved((await knowledge.get(item.id)).item, "另一端已修改，已重新读取。请核对后操作。") }
        catch (readError) { setStale(true); setError(failure(readError)) }
      } else setError(action === "open" ? "无法安全打开，请检查原始地址和桌面版本。" : failure(e))
    } finally { setBusy(false) }
  }

  return <fieldset disabled={busy} className={styles.stack}>
    <div className={styles.row}>
      <small>{platforms[item.source]}　/　{categories.find(c => c.id === item.categoryId)?.path ?? "待整理"}</small>
      <small>{reviewDate(item.createdAt)} 归档</small>
    </div>
    <h2>{item.title || item.url}</h2>
    <div className={styles.source}>
      <span dir="ltr">{item.url}</span>
      <button type="button" disabled={stale} onClick={() => act("open")}><ExternalLink size={13} />{item.source === "web" ? "打开原文" : "打开原视频"}</button>
    </div>
    {item.tags.length > 0 && <div className={styles.row}>{item.tags.map(t => <button className={styles.tag} key={t} onClick={() => tag(t)}># {t}</button>)}</div>}
    {error && <p role="alert">{error} {stale && <button onClick={() => setRetry(n => n + 1)}>重试</button>}</p>}
    <div className={styles.row}>
      <button type="button" disabled={stale} onClick={() => edit(item)}><PencilLine size={14} />编辑资料</button>
      <button type="button" disabled={stale} onClick={() => act("export")}><Download size={14} />导出 Markdown</button>
      <button type="button" disabled={stale} aria-label="删除资料" onClick={() => setConfirm("delete")}><Trash2 size={14} /></button>
    </div>
    {confirm && <div className={styles.box}>
      <p>{confirm === "delete" ? "删除这条资料及批注？此操作无法撤销。" : "允许服务端从上方链接提取公开内容，生成摘要与要点？"}</p>
      <div className={styles.row}>
        <button className={confirm === "delete" ? styles.danger : styles.primary} onClick={() => act(confirm)}>
          {confirm === "delete" ? "确认删除" : "允许本次提取"}
        </button>
        <button onClick={() => setConfirm(undefined)}>取消</button>
      </div>
    </div>}
    {markdown && <Markdown text={markdown} close={() => setMarkdown("")} />}
    {!item.content && !confirm && <div className={styles.box}>
      <p>{item.status === "failed" ? "公开内容提取失败，已保留链接。" : "已保存链接，补充内容后即可查看摘要。"}</p>
      <div className={styles.row}>
        <button disabled={stale} className={styles.primary} onClick={() => edit(item)}>补充正文或字幕</button>
        <button disabled={stale} onClick={() => setConfirm("extract")}>{item.status === "failed" ? "重试提取" : "提取公开内容"}</button>
      </div>
    </div>}
    {item.summary && <div className={styles.summary}><h3>摘要</h3><p>{item.summary}</p></div>}
    {!!item.points.length && <div><h3>要点</h3><ol>{item.points.map((point, i) => <li key={i}>{point}</li>)}</ol></div>}
    {!!item.note && <div><h3>批注</h3><p>{item.note}</p></div>}
    {item.content && <details><summary><FileText size={14} />{item.source === "web" ? "查看正文" : "查看字幕 / 正文"}</summary><p>{item.content}</p></details>}
    {!!matches.length && <div><h3>相关资料</h3>{matches.map(row =>
      <button className={styles.link} key={row.id} onClick={() => show(row)}>{platforms[row.source]} · {row.title || row.url}</button>)}</div>}
  </fieldset>
}

type SavePicker = (options: { suggestedName: string }) => Promise<FileSystemFileHandle>

function Markdown({ text, close }: { text: string; close: () => void }) {
  const [message, setMessage] = useState("")
  const picker = (window as Window & { showSaveFilePicker?: SavePicker }).showSaveFilePicker
  async function save() {
    if (!picker) return
    try {
      const file = await picker.call(window, { suggestedName: "Today.md" })
      const stream = await file.createWritable()
      await stream.write(text)
      await stream.close()
      setMessage("已保存 Markdown。")
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) setMessage("无法保存，请复制下方内容。")
    }
  }
  return <div className={styles.box}>
    <textarea aria-label="Markdown 文本" readOnly rows={7} value={text} onFocus={e => e.target.select()} />
    <div className={styles.row}>
      {picker && <button type="button" onClick={save}>另存为 .md</button>}
      <button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(text); setMessage("已复制。") }
        catch { setMessage("请选中文本手动复制。") }
      }}><Copy size={13} />复制 Markdown</button>
      <button type="button" onClick={close}>收起</button>
    </div>
    {message && <p role="status">{message}</p>}
  </div>
}
