"use client"

import { useEffect, useRef, useState } from "react"
import { Check, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react"
import { useDesktopSession } from "@/features/workspace/DesktopPairingGate"
import { flattenStudyOutlineNodes, type StudyOutlineResponse, type StudySubject } from "../studyApi"
import { matchesFilter, mistakeKey, readMistakes, validDay, writeMistake, type Mistake, type ReviewFilter } from "./mistakes"
import styles from "./review.module.css"

interface Props {
  subject: StudySubject | null
  outline: StudyOutlineResponse | null
  todayKey: string
}

const filters = [
  { value: "pending", label: "待复习", empty: "没有待复习的错题。" },
  { value: "due", label: "已到期", empty: "今天没有到期的错题。" },
  { value: "mastered", label: "已掌握", empty: "完成复习后，错题会移到这里。" },
] as const

export function StudyMistakeReviewPanel({ subject, outline, todayKey }: Props) {
  const session = useDesktopSession()
  const storageKey = mistakeKey(subject, session)
  if (!subject || !storageKey || !validDay(todayKey)) {
    return <div className="study-no-active-note" role="status">
      {!subject ? "请先选择科目。" : "工作区、科目或学习日信息不完整，暂时无法访问本机错题。"}
    </div>
  }

  const nodes = outline?.subjectId === subject.id ? outline.nodes.filter(node => node.subjectId === subject.id) : []
  const topics = new Map(flattenStudyOutlineNodes(nodes)
    .filter(node => node.subjectId === subject.id)
    .map(node => [node.id, node.parentTitle ? `${node.parentTitle} / ${node.title}` : node.title]))

  return <ReviewList key={storageKey} storageKey={storageKey} subjectName={subject.name} topics={topics}
    today={todayKey} isDesktop={session.isDesktop} />
}

interface ListProps {
  storageKey: string
  subjectName: string
  topics: Map<string, string>
  today: string
  isDesktop: boolean
}

function ReviewList({ storageKey, subjectName, topics, today, isDesktop }: ListProps) {
  const [items, setItems] = useState<Mistake[] | null>(null)
  const [filter, setFilter] = useState<ReviewFilter>("pending")
  const [query, setQuery] = useState("")
  const [editing, setEditing] = useState<Mistake | "new" | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")

  useEffect(() => {
    function load(event?: StorageEvent) {
      if (event?.key && event.key !== storageKey) return
      try {
        setItems(readMistakes(window.localStorage, storageKey))
        setError("")
      } catch {
        setError("无法读取本机错题，未覆盖记录。请检查存储权限或数据格式后刷新。")
      }
    }
    load()
    window.addEventListener("storage", load)
    return () => window.removeEventListener("storage", load)
  }, [storageKey])

  async function save(previous: Mistake | null, next: Mistake | null) {
    setBusy(true)
    setError("")
    setNotice("")
    try {
      const write = () => writeMistake(window.localStorage, storageKey, previous, next)
      const updated = navigator.locks ? await navigator.locks.request(storageKey, write) : write()
      if (!updated) {
        setError("这道错题已在其他窗口更改或删除，未保存。请核对最新内容。")
        setItems(readMistakes(window.localStorage, storageKey))
        return
      }
      setItems(updated)
      if (editing) {
        setEditing(null)
        setQuery("")
        if (next) setFilter(next.masteredOn ? "mastered" : "pending")
        setNotice(next ? "已保存到本机。" : "已删除错题。")
      } else {
        setNotice(next?.masteredOn ? "已移至「已掌握」，可在那里恢复待复习。" : "已恢复至「待复习」。")
      }
    } catch {
      setError("未能保存到本机，请检查存储权限、剩余空间或数据格式后重试。")
    } finally {
      setBusy(false)
    }
  }

  function edit(item: Mistake | "new" | null) {
    setEditing(item)
    setError("")
    setNotice("")
  }

  const all = items ?? []
  const initial = editing === "new" ? null : editing
  const search = query.trim().toLowerCase()
  const visible = all.filter(item => matchesFilter(item, filter, today)
    && (!search || [item.question, item.correction, item.nodeId && topics.get(item.nodeId)]
      .some(value => value?.toLowerCase().includes(search))))
    .sort((a, b) => a.masteredOn && b.masteredOn
      ? b.masteredOn.localeCompare(a.masteredOn)
      : a.reviewDate.localeCompare(b.reviewDate))

  return <section className="study-outline-panel" aria-label="错题与复习">
    <div className="study-outline-head">
      <div className="study-outline-head-left">
        <h2>{subjectName} · 错题与复习</h2>
        <span className="study-outline-counts" title="清除本地数据后无法找回。">
          {isDesktop ? "仅存本机，重新配对后不共享" : "仅保存在本机，不同步"}
        </span>
      </div>
      <button type="button" className="study-btn-primary" disabled={!items || busy} onClick={() => edit("new")}>
        <Plus size={13} aria-hidden="true" />记错题
      </button>
    </div>
    {items && <div className="study-outline-head">
      <div role="group" aria-label="复习状态" className="study-activation-pills">
        {filters.map(({ value, label }) => <button key={value} type="button" aria-pressed={filter === value}
          className={`study-activation-pill${filter === value ? " active" : ""}`}
          onClick={() => { setFilter(value); setNotice("") }}>
          {label} {all.filter(item => matchesFilter(item, value, today)).length}
        </button>)}
      </div>
      <input className={styles.search} type="search" aria-label="搜索错题" placeholder="搜索题目、订正或知识点"
        value={query} onChange={event => setQuery(event.target.value)} />
    </div>}
    {!editing && error && <p className="study-banner error" role="alert">{error}</p>}
    {notice && <span className="study-outline-counts" role="status">{notice}</span>}
    {items && !visible.length && <div className="study-outline-empty">
      {!all.length ? "还没有错题，点「记错题」录入第一道。" : search ? "当前筛选下没有匹配的错题。" : filters.find(f => f.value === filter)?.empty}
    </div>}
    {visible.map(item => <article className={styles.item} key={item.id}>
      <div className={styles.content}>
        <strong>{item.question}</strong>
        <div className={styles.meta}>
          {item.masteredOn ? <span className={styles.done}>{item.masteredOn} 已掌握</span> :
            <span className={item.reviewDate <= today ? styles.due : undefined}>
              {item.reviewDate} {item.reviewDate < today ? "已逾期" : item.reviewDate === today ? "今日复习" : "复习"}
            </span>}
          {item.nodeId && <span>{topics.get(item.nodeId) ?? "原知识点暂不可用"}</span>}
        </div>
        <details>
          <summary>错因或订正</summary>
          <div>{item.correction}</div>
        </details>
      </div>
      <div className="study-inline-form-actions">
        <button type="button" className="study-btn-quiet" disabled={busy}
          onClick={() => void save(item, { ...item, masteredOn: item.masteredOn ? null : today })}>
          {item.masteredOn ? <><RotateCcw size={12} />恢复待复习</> : <><Check size={12} />完成复习</>}
        </button>
        <button type="button" className="study-icon-btn" disabled={busy} aria-label="编辑错题" title="编辑错题或调整复习日期"
          onClick={() => edit(item)}><Pencil size={12} /></button>
      </div>
    </article>)}
    {editing && <Editor initial={initial} topics={topics} today={today}
      error={error} busy={busy} close={() => edit(null)} save={next => void save(initial, next)} />}
  </section>
}

interface EditorProps {
  initial: Mistake | null
  topics: Map<string, string>
  today: string
  error: string
  busy: boolean
  close: () => void
  save: (next: Mistake | null) => void
}

function Editor({ initial, topics, today, error, busy, close, save }: EditorProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [question, setQuestion] = useState(initial?.question ?? "")
  const [correction, setCorrection] = useState(initial?.correction ?? "")
  const [nodeId, setNodeId] = useState(initial?.nodeId ?? "")
  const [reviewDate, setReviewDate] = useState(initial?.reviewDate ?? today)
  const [deleting, setDeleting] = useState(false)
  const rescheduled = initial?.masteredOn && initial.reviewDate !== reviewDate
  const canSave = !busy && !deleting && !!question.trim() && !!correction.trim() && validDay(reviewDate)
  const title = initial ? "编辑错题" : "记错题"

  useEffect(() => { dialog.current?.showModal() }, [])

  return <dialog className={styles.editor} ref={dialog} aria-label={title}
    onCancel={event => { if (busy) event.preventDefault(); else close() }}>
    <form className="study-block-form" onSubmit={event => {
      event.preventDefault()
      if (!canSave) return
      save({
        id: initial?.id ?? crypto.getRandomValues(new Uint32Array(4)).join("-"),
        question: question.trim(),
        correction: correction.trim(),
        nodeId: nodeId || null,
        reviewDate,
        masteredOn: rescheduled ? null : initial?.masteredOn ?? null,
      })
    }}>
      <strong>{title}</strong>
      <label>题目或出处
        <textarea required rows={2} value={question} onChange={e => setQuestion(e.target.value)} />
      </label>
      <label>错因或订正
        <textarea required rows={3} value={correction} onChange={e => setCorrection(e.target.value)} />
      </label>
      <div className={styles.fields}>
        <label>关联知识点（可选）
          <select value={nodeId} onChange={e => setNodeId(e.target.value)} disabled={!topics.size && !nodeId}>
            <option value="">{topics.size || nodeId ? "不关联" : "暂无可用知识点"}</option>
            {nodeId && !topics.has(nodeId) && <option value={nodeId}>原知识点暂不可用</option>}
            {Array.from(topics, ([id, name]) => <option value={id} key={id}>{name}</option>)}
          </select>
        </label>
        <label>复习日期
          <input required type="date" max="9999-12-31" value={reviewDate} onChange={e => setReviewDate(e.target.value)} />
        </label>
      </div>
      {rescheduled && <span className="study-outline-counts">更改日期后将恢复为待复习。</span>}
      {error && <p className="study-form-error" role="alert">{error}</p>}
      {deleting ? <div className="study-inline-form-actions">
        <span className={styles.leading}>删除后无法找回。</span>
        <button type="button" className="study-btn-quiet" disabled={busy} onClick={() => setDeleting(false)}>返回</button>
        <button type="button" className="study-btn-warn" disabled={busy} onClick={() => save(null)}>确认删除</button>
      </div> : <div className="study-inline-form-actions">
        {initial && <button type="button" className={`study-action-chip is-danger ${styles.leading}`} disabled={busy} onClick={() => setDeleting(true)}>
          <Trash2 size={12} />删除
        </button>}
        <button type="button" className="study-btn-quiet" disabled={busy} onClick={close}>取消</button>
        <button type="submit" className="study-btn-primary" disabled={!canSave}>保存</button>
      </div>}
    </form>
  </dialog>
}
