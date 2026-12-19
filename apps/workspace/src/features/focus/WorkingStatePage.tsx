"use client"

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react"
import { RefreshCw, Save, Sparkles } from "lucide-react"
import Link from "next/link"
import { getRuntimeWorkingState, listRuntimeProjects, runtimeApiErrorMessage, updateRuntimeWorkingState, type RuntimeProject, type RuntimeWorkingState } from "@/features/workspace/runtimeWorkApi"
import { StateBlock } from "@/shared/ui/StateBlock"

interface WorkingStateDraft {
  projectId: string
  topics: string
  questions: string
  reason: string
}

const emptyDraft: WorkingStateDraft = { projectId: "", topics: "", questions: "", reason: "" }

export function WorkingStatePage({ embedded = false }: { embedded?: boolean } = {}) {
  const [workingState, setWorkingState] = useState<RuntimeWorkingState | null>(null)
  const [projects, setProjects] = useState<RuntimeProject[]>([])
  const [draft, setDraft] = useState<WorkingStateDraft>(emptyDraft)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [stateError, setStateError] = useState("")
  const [projectsError, setProjectsError] = useState("")
  const [notice, setNotice] = useState("")

  const load = useCallback(async () => {
    setLoading(true)
    setStateError("")
    setProjectsError("")
    const [stateResult, projectResult] = await Promise.allSettled([getRuntimeWorkingState(), listRuntimeProjects()])
    if (stateResult.status === "fulfilled") {
      setWorkingState(stateResult.value)
      setDraft({
        projectId: stateResult.value.current_project_id ?? "",
        topics: stateResult.value.active_topics.join("，"),
        questions: stateResult.value.current_questions.join("\n"),
        reason: "",
      })
    } else {
      setStateError(runtimeApiErrorMessage(stateResult.reason, "Persona API 暂不可用。启动本地服务后可读取当前工作状态。"))
    }
    if (projectResult.status === "fulfilled") setProjects(projectResult.value)
    else setProjectsError(runtimeApiErrorMessage(projectResult.reason, "运行项目列表暂不可用。"))
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  const activeProjects = useMemo(() => projects.filter(project => project.status === "active" || project.status === "paused"), [projects])
  const hasChanges = Boolean(workingState) && (
    draft.projectId !== (workingState?.current_project_id ?? "") ||
    !sameList(splitList(draft.topics), workingState?.active_topics ?? []) ||
    !sameList(splitList(draft.questions), workingState?.current_questions ?? [])
  )

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!workingState || !hasChanges) return
    setSaving(true)
    setStateError("")
    setNotice("")
    try {
      const nextState = await updateRuntimeWorkingState({
        currentProjectId: draft.projectId || null,
        activeTopics: splitList(draft.topics),
        currentQuestions: splitList(draft.questions),
        reason: draft.reason,
      })
      setWorkingState(nextState)
      setDraft({
        projectId: nextState.current_project_id ?? "",
        topics: nextState.active_topics.join("，"),
        questions: nextState.current_questions.join("\n"),
        reason: "",
      })
      setNotice("工作状态已保存并写入审计记录。Companion 将在后续对话中使用这份私有上下文。")
    } catch (cause) {
      setStateError(runtimeApiErrorMessage(cause, "工作状态保存失败，请检查服务连接后重试。"))
    } finally {
      setSaving(false)
    }
  }

  const currentProject = projects.find(project => project.id === workingState?.current_project_id)

  const content = (
    <>
      {!embedded ? (
        <div className="page-heading compact-page-heading">
          <div><p className="eyebrow">工作区 / 专注</p><h1>专注</h1><p className="heading-subtitle">设置 Companion 当前使用的工作上下文；所有变更通过 Persona API 留下审计记录。</p></div>
          <button className="quiet-button" type="button" onClick={() => void load()} disabled={loading || saving}><RefreshCw size={14} />刷新</button>
        </div>
      ) : null}

      {stateError ? <section className="feature-panel working-state-error"><StateBlock title="当前工作状态暂不可用" message={stateError} tone="error" /><Link className="outline-button" href="/ai/settings">检查服务连接</Link></section> : null}
      {loading && !workingState ? <section className="feature-panel working-state-loading" aria-label="正在读取工作状态"><div /><div /><div /></section> : null}
      {!loading && !stateError && workingState ? <>
        <section className="feature-panel working-state-summary">
          <div className="working-state-summary-icon"><Sparkles size={15} /></div>
          <div>
            <p className="eyebrow">短期专注 · S1</p>
            <h2>{currentProject?.name ?? (workingState.current_project_id ? "所选项目暂不可读取" : "未指定当前项目")}</h2>
            {workingState.state_reason ? <p>{workingState.state_reason}</p> : null}
          </div>
          <div className="working-state-updated">
            <span>最近更新</span>
            <time>{formatDateTime(workingState.updated_at)}</time>
            {embedded ? (
              <button className="quiet-button" type="button" onClick={() => void load()} disabled={loading || saving}>
                <RefreshCw size={12} />刷新
              </button>
            ) : null}
          </div>
        </section>

        {projectsError ? <p className="runtime-notice working-state-warning" role="status">{projectsError}</p> : null}
        <form className="feature-panel working-state-form" onSubmit={event => void handleSave(event)}>
          <div className="working-state-form-heading">
            <div><h2>当前工作上下文</h2></div>
            <span className="working-state-mode">S1</span>
          </div>
          <label className="working-state-field"><span>当前项目</span><select value={draft.projectId} disabled={projectsError !== "" || saving} onChange={event => setDraft(current => ({ ...current, projectId: event.target.value }))}>
            <option value="">不指定项目</option>
            {workingState.current_project_id && !projects.some(project => project.id === workingState.current_project_id) ? <option value={workingState.current_project_id}>当前项目（不可用或已结束）</option> : null}
            {activeProjects.map(project => <option key={project.id} value={project.id}>{project.name}{project.status === "paused" ? "（已暂停）" : ""}</option>)}
          </select></label>
          <label className="working-state-field"><span>当前主题</span><textarea rows={2} maxLength={2000} value={draft.topics} disabled={saving} onChange={event => setDraft(current => ({ ...current, topics: event.target.value }))} placeholder="多个主题用逗号或换行分隔" /></label>
          <label className="working-state-field"><span>当前问题</span><textarea rows={3} maxLength={3000} value={draft.questions} disabled={saving} onChange={event => setDraft(current => ({ ...current, questions: event.target.value }))} placeholder="每行一项" /></label>
          <label className="working-state-field"><span>变更原因（必填）</span><input required maxLength={500} value={draft.reason} disabled={saving} onChange={event => setDraft(current => ({ ...current, reason: event.target.value }))} placeholder="简要说明调整原因" /></label>
          {stateError ? <StateBlock message={stateError} tone="error" compact /> : null}
          {notice ? <p className="runtime-notice" role="status">{notice}</p> : null}
          <footer className="working-state-form-footer">
            <span />
            <button className="compact-button active" type="submit" disabled={saving || !hasChanges || !draft.reason.trim()}><Save size={13} />{saving ? "保存中…" : hasChanges ? "保存专注上下文" : "无待保存更改"}</button>
          </footer>
        </form>
      </> : null}
    </>
  )

  if (embedded) {
    return <div className="memory-focus-embedded">{content}</div>
  }

  return <main className="utility-page workspace-data-page working-state-page">{content}</main>
}

function splitList(value: string): string[] {
  return value.split(/[，,\n]/).map(item => item.trim()).filter(Boolean)
}

function sameList(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function formatDateTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short" })
}
