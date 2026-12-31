import { useState } from "react"
import { failure, knowledge, type Answer, type Card, type topics } from "./knowledge"
import styles from "./library.module.css"

type Operation = { busy: boolean; setBusy: (value: boolean) => void }

export function CategoryManager({ categories, busy, setBusy, refresh }: Operation & {
  categories: ReturnType<typeof topics>; refresh: () => void
}) {
  const [id, setId] = useState("")
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const category = categories.find(c => c.id === id)

  async function change(fields?: FormData) {
    setBusy(true)
    setMessage("")
    setError("")
    try {
      if (fields) {
        const name = String(fields.get("name")).trim()
        if (!name) { setError("请填写分类名称。"); return }
        await knowledge.category(id, name, String(fields.get("parent")) || null)
      } else if (id) await knowledge.removeCategory(id)
      setMessage(fields ? "已保存分类。" : "已删除分类，资料已保留。")
      setId("")
      setConfirm(false)
      refresh()
    } catch (e) { setError(failure(e)) }
    finally { setBusy(false) }
  }
  return <form key={id + message} onSubmit={e => { e.preventDefault(); void change(new FormData(e.currentTarget)) }}>
    <fieldset className={styles.stack} disabled={busy}>
      <h2>管理分类</h2>
      <label>选择分类<select value={id} onChange={e => { setId(e.target.value); setConfirm(false); setError(""); setMessage("") }}>
        <option value="">新建分类</option>
        {categories.map(c => <option value={c.id} key={c.id}>{c.path}</option>)}
      </select></label>
      <label>分类名称<input name="name" required defaultValue={category?.name} /></label>
      <label>上级分类<select name="parent" defaultValue={category?.parentId ?? ""}>
        <option value="">顶层</option>
        {categories.filter(c => c.id !== id && !c.parents.has(id)).map(c => <option value={c.id} key={c.id}>{c.path}</option>)}
      </select></label>
      <div className={styles.row}>
        <button type="submit" className={styles.primary}>{id ? "保存分类" : "创建分类"}</button>
        {id && !confirm && <button type="button" onClick={() => setConfirm(true)}>删除分类</button>}
      </div>
      {confirm && <div className={styles.box}>
        <p>删除「{category?.name}」？其中的资料会保留。</p>
        <div className={styles.row}>
          <button type="button" className={styles.danger} onClick={() => change()}>确认删除</button>
          <button type="button" onClick={() => setConfirm(false)}>取消</button>
        </div>
      </div>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  </form>
}

export function Ask({ busy, setBusy, open }: Operation & { open: (item: Card) => void }) {
  const [question, setQuestion] = useState("")
  const [answer, setAnswer] = useState<Answer>()
  const [error, setError] = useState("")

  async function submit(id?: string) {
    setBusy(true)
    setError("")
    try {
      if (id) open((await knowledge.get(id)).item)
      else {
        setAnswer(undefined)
        setAnswer(await knowledge.ask(question.trim()))
      }
    } catch (e) { setError(failure(e)) }
    finally { setBusy(false) }
  }

  return <form onSubmit={e => { e.preventDefault(); void submit() }}>
    <fieldset className={styles.stack} disabled={busy}>
      <h2>问资料</h2>
      <p>在整个知识库中查找依据，不写入聊天或个人记忆。</p>
      <textarea aria-label="向知识库提问" rows={3} placeholder="想从资料中了解什么？" value={question}
        onChange={e => { setQuestion(e.target.value); setAnswer(undefined) }} />
      <div className={styles.row}>
        <button type="submit" disabled={!question.trim()} className={styles.primary}>{busy ? "查找中…" : "查找答案"}</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {answer && (answer.sources.length ? <>
        <div className={styles.summary}><p>{answer.answer}</p></div>
        <h3>原文依据</h3>
        {answer.sources.map((source, i) => <div className={styles.box} key={i}>
          <p>“{source.quote}”</p>
          <button type="button" className={styles.link} onClick={() => submit(source.id)}>{source.title || source.url}</button>
          <small>{source.url}</small>
        </div>)}
      </> : <p role="status">未找到匹配的原文依据，请换个关键词或补充资料。</p>)}
    </fieldset>
  </form>
}
