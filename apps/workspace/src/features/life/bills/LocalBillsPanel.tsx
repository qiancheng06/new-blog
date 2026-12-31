"use client"

import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { FileUp, LockKeyhole, RotateCcw, Trash2 } from "lucide-react"
import { useDesktopSession } from "../../workspace/DesktopPairingGate"
import { categories, parseBill, type Category, type Preview } from "./parse"
import { planImport, summarize, type Ledger } from "./ledger"
import { ledgerOwner, localLedger, type Owner } from "./storage"
import styles from "./bills.module.css"

const currency = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" })
const money = (cents: number) => currency.format(cents / 100)
const pageSize = 20

export function LocalBillsPanel() {
  const { isDesktop, appInfo, session } = useDesktopSession()
  const base = session?.paired === true ? session.apiBaseUrl : null
  const device = session?.deviceId
  const owner = useMemo(() => ledgerOwner(base, device), [base, device])
  if (!isDesktop || appInfo?.platform !== "windows" || !owner ||
    typeof window === "undefined" || window.location.origin !== "http://tauri.localhost") return null
  return <LocalBills key={JSON.stringify(owner)} owner={owner} />
}

function LocalBills({ owner }: { owner: Owner }) {
  const picker = useRef<HTMLInputElement>(null)
  const lifetime = useRef<AbortSignal | null>(null)
  const [ledger, setLedger] = useState<Ledger>()
  const [reload, setReload] = useState(0)
  const [alias, setAlias] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [clearing, setClearing] = useState(false)
  const [preview, setPreview] = useState<Preview>()
  const [edits, setEdits] = useState(new Map<string, Category>())
  const [page, setPage] = useState(0)
  const [issuesOnly, setIssuesOnly] = useState(false)
  const [showIds, setShowIds] = useState(false)
  const [day, setDay] = useState("")
  const [reviewLimit, setReviewLimit] = useState(pageSize)

  useLayoutEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    lifetime.current = signal
    setError("")
    setLedger(undefined)
    localLedger(owner, signal).then(data => {
      if (!signal.aborted) setLedger(data)
    }).catch(() => {
      if (!signal.aborted) setError("暂时无法读取本机账本，请检查本地存储权限后重试。")
    })
    return () => controller.abort()
  }, [owner, reload])

  const plan = useMemo(() => preview && ledger ? planImport(ledger.bills, preview.rows, edits) : null,
    [ledger, preview, edits])
  const next = useMemo(() => new Map(plan?.bills.map(b => [b.key, b])), [plan])
  const projected = useMemo(() => plan && summarize(plan.bills), [plan])
  const summary = useMemo(() => summarize(ledger?.bills ?? [], day), [ledger, day])
  const accounts = useMemo(() => [...new Set(ledger?.bills.map(b => b.account))], [ledger])
  const rows = useMemo(() => preview?.rows.flatMap((row, i) => {
    const action = plan?.actions[i]
    const review = row.bill && projected?.reviews.get(row.bill.key)
    const problem = Boolean(review || action?.problem)
    return issuesOnly && !problem ? [] : [{ ...row, action: action?.label, review, problem }]
  }) ?? [], [issuesOnly, preview, plan, projected])

  function discard() {
    setPreview(undefined)
    setEdits(new Map())
    setError("")
    setMessage("")
    setPage(0)
    setIssuesOnly(false)
    setShowIds(false)
    setReviewLimit(pageSize)
    setClearing(false)
  }

  async function select(file: File) {
    const signal = lifetime.current
    if (!signal || signal.aborted) return
    discard()
    setBusy(true)
    try {
      const parsed = await parseBill(file, alias)
      if (!signal.aborted) setPreview(parsed)
    } catch (cause) {
      if (signal.aborted) return
      setError(cause instanceof Error && !(cause instanceof DOMException)
        ? cause.message : "文件解析失败，请检查格式或更新 WebView2。")
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }

  async function save(operation: "confirm" | "undo" | "clear") {
    const signal = lifetime.current
    if (!ledger || busy || !signal || signal.aborted) return
    setBusy(true)
    setError("")
    setClearing(false)
    try {
      let to: Ledger | null = null
      let result = "已清除本设备当前配对的账本和撤销记录。"
      if (operation === "confirm") {
        if (!plan || !(plan.added + plan.updated)) return
        to = { version: crypto.randomUUID(), bills: plan.bills, previous: ledger.bills }
        result = "已导入，新增 " + plan.added + " 笔，更新 " + plan.updated + " 笔。"
      } else if (operation === "undo") {
        if (!ledger.previous) return
        to = { version: crypto.randomUUID(), bills: ledger.previous }
        result = "已撤销上次导入，更新的记录也已还原。"
      }
      const saved = await localLedger(owner, signal, { from: ledger.version, to })
      if (signal.aborted) return
      setLedger(saved)
      discard()
      setDay("")
      if (!to) setAlias("")
      setMessage(result)
    } catch {
      if (!signal.aborted) setError("保存失败，账本未改动。请检查磁盘空间，或重新读取最新账本后重试。")
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }

  return (
    <section className={styles.panel} aria-label="本机账单" aria-busy={busy}>
      <header className={styles.row}>
        <h2>消费复盘</h2>
        <span className={styles.badge}><LockKeyhole size={13} /> 仅本机</span>
        {ledger && !preview && !clearing && <>
          {ledger.previous && <button type="button" disabled={busy} onClick={() => void save("undo")}><RotateCcw size={14} />撤销上次导入</button>}
          {!!ledger.bills.length && <button type="button" disabled={busy} onClick={() => setClearing(true)}><Trash2 size={14} />清除</button>}
        </>}
      </header>
      {clearing && <div className={styles.row}>
        <strong>清除当前配对下所有账户和撤销记录？此操作无法撤销。</strong>
        <button type="button" onClick={() => setClearing(false)}>取消</button>
        <button className={styles.danger} type="button" onClick={() => void save("clear")}>确认清除</button>
      </div>}
      {error && <div className={styles.row} role="alert">
        <span className={styles.danger}>{error}</span>
        <button type="button" onClick={() => { discard(); setReload(n => n + 1) }}>重新读取账本</button>
      </div>}
      <div role="status">{busy ? "正在本机处理…" : message}</div>
      {ledger && !clearing && !preview && <>
        <div className={styles.row}>
          <label>本机账户 <input value={alias} maxLength={24} placeholder="如 主号" autoComplete="off" spellCheck={false}
            disabled={busy} onChange={e => setAlias(e.currentTarget.value)} /></label>
          {accounts.map(name => <button key={name} type="button" aria-pressed={alias === name} disabled={busy} onClick={() => setAlias(name)}>{name}</button>)}
          <input hidden ref={picker} type="file" accept=".csv,.xlsx" aria-label="对账文件" disabled={busy || !alias.trim()}
            onChange={e => {
              const file = e.currentTarget.files?.[0]
              e.currentTarget.value = ""
              if (file) void select(file)
            }} />
          <button type="button" className={styles.primary} disabled={busy || !alias.trim()} onClick={() => picker.current?.click()}>
            <FileUp size={15} />选择对账文件
          </button>
        </div>
        <p>在微信或支付宝选择「用于个人对账」，解压后选 CSV 或微信 XLSX，限 8 MiB。每个平台的同一账户请沿用同一别名，勿填实名或手机号。</p>
      </>}
      {preview && plan && projected && <>
        <div className={styles.row}>
          <h3>{preview.platform} · {preview.account}</h3>
          <span>{preview.encoding}　表头第 {preview.header} 行　共 {preview.rows.length} 行</span>
          <button type="button" disabled={busy} onClick={discard}>取消预览</button>
        </div>
        <div className={styles.row}>
          <strong>新增 {plan.added}　更新 {plan.updated}　重复 {plan.duplicates}　跳过 {plan.skipped}</strong>
          <label><input type="checkbox" checked={issuesOnly} onChange={e => { setIssuesOnly(e.target.checked); setPage(0) }} /> 只看异常</label>
          <label><input type="checkbox" checked={showIds} onChange={e => setShowIds(e.target.checked)} /> 显示完整交易号</label>
        </div>
        <div className={styles.scroll}>
          <table>
            <thead><tr><th>行</th><th>交易时间 / 交易号</th><th>交易内容 / 状态</th><th>金额</th><th>分类</th><th>处理</th></tr></thead>
            <tbody>{rows.slice(page * pageSize, (page + 1) * pageSize).map(row => {
              const b = row.bill
              return <tr key={row.line}>
                <td>{row.line}</td>
                <td>{b?.time ?? "—"}<small>{row.id ? showIds ? row.id : "•••• " + row.id.slice(-4) : "无有效交易号"}</small></td>
                <td>{row.label}<small>{row.status || "无状态"}</small></td>
                <td>{b ? money(b.cents) : "—"}{b && <small>{b.cents} 分</small>}</td>
                <td>{b?.kind === "消费" && !row.problem
                  ? <select aria-label={"第 " + row.line + " 行分类"} disabled={busy}
                      value={next.get(b.key)?.category ?? b.category}
                      onChange={e => setEdits(new Map(edits).set(b.key, e.target.value as Category))}>
                      {categories.map(c => <option key={c}>{c}</option>)}
                    </select>
                  : b?.kind ?? "—"}
                  {!!b?.refunded && <small>已退 {money(b.refunded)}</small>}
                </td>
                <td className={row.problem ? styles.danger : ""}>{row.action}{row.review && <small>{row.review}</small>}</td>
              </tr>
            })}</tbody>
          </table>
          {!rows.length && <p>没有异常记录</p>}
        </div>
        <div className={styles.row}>
          {rows.length > pageSize && <>
            <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>上一页</button>
            {page + 1} / {Math.ceil(rows.length / pageSize)}
            <button type="button" disabled={(page + 1) * pageSize >= rows.length} onClick={() => setPage(page + 1)}>下一页</button>
          </>}
          <strong>导入后全部净消费 {money(projected.total)}</strong>
          <button type="button" className={styles.primary} disabled={busy || !plan.added && !plan.updated}
            onClick={() => void save("confirm")}>确认导入 {plan.added + plan.updated} 笔</button>
        </div>
        <p>确认后保存到本机。重复和错误行跳过，待复核记录不计入。仅保留交易号摘要及尾号，不保存原文件、对方或商品描述。</p>
      </>}
      {ledger && !!ledger.bills.length && !preview && !clearing && <>
        <div className={styles.row}>
          <label>学习日 <select value={day} onChange={e => setDay(e.target.value)}>
            <option value="">全部日期</option>
            {summary.days.map(([date, amount]) => <option key={date} value={date}>{date}　{money(amount)}</option>)}
          </select></label>
          <span>上海时间 03:00 切日 · 退款冲减原消费日</span>
        </div>
        <div className={styles.metrics}>
          <div>净消费 · {summary.count} 笔<strong>{money(summary.total)}</strong></div>
          <div>消费原额<strong>{money(summary.gross)}</strong></div>
          <div>已冲减退款<strong>{money(summary.returned)}</strong></div>
        </div>
        {summary.categories.map(([name, value]) => <div className={styles.bar} key={name}>
          {name}<span><i style={{ width: (100 * value / summary.total) + "%" }} /></span>{money(value)}
        </div>)}
        <p>汇总所有本机账户，已排除转账、收入、关闭和手动不计入的交易。</p>
        {!!summary.reviews.size && <details>
          <summary>全部日期待复核 {summary.reviews.size} 笔 · 核对后可重新导入</summary>
          <div className={styles.scroll}>{ledger.bills.filter(b => summary.reviews.has(b.key)).slice(0, reviewLimit).map(b =>
            <p key={b.key}>{b.platform} · {b.account}　{b.time}　尾号 {b.tail}　{money(b.cents)}　{summary.reviews.get(b.key)}</p>
          )}{reviewLimit < summary.reviews.size &&
            <button type="button" onClick={() => setReviewLimit(n => n + pageSize)}>显示更多</button>}</div>
        </details>}
      </>}
    </section>
  )
}
