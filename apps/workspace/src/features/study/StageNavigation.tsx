import { useEffect, useRef, useState } from "react"
import { Pencil, Trash2 } from "lucide-react"
import { STUDY_STAGE_OPTIONS, type PatchStudyPlanInput, type StudyPlan, type StudyStageItem } from "./studyApi"

type Props = { plan: StudyPlan; saving: boolean; save: (change: PatchStudyPlanInput) => Promise<boolean> }
const defaults = STUDY_STAGE_OPTIONS.map(({ value, label }) => ({ id: value, name: label }))

export function StageNavigation({ plan, saving, save }: Props) {
  const stages = plan.stages ?? defaults
  const current = stages.findIndex(s => s.id === (plan.stageId ?? plan.stage))
  const selected = useRef<HTMLButtonElement>(null)
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    const button = selected.current
    const group = button?.parentElement
    if (button && group && group.scrollWidth > group.clientWidth) {
      group.scrollLeft += button.getBoundingClientRect().left - group.getBoundingClientRect().left
        + (button.clientWidth - group.clientWidth) / 2
    }
  }, [current, stages.length])
  return <div className="study-stages">
    <div role="group" aria-label="备考阶段">
      {stages.map(({ id, name }, i) => {
        const active = i === current
        const status = active ? "当前阶段" : i < current ? "此前阶段" : "后续阶段"
        return <button key={id} type="button" ref={active ? selected : undefined}
          className={`study-stage${i < current ? " past" : ""}`}
          aria-label={`${name}，第 ${i + 1} 阶段，共 ${stages.length} 阶段，${status}`}
          aria-current={active ? "step" : undefined} disabled={saving} title={name}
          onClick={() => {
            if (!active) void save(plan.stages ? { stageId: id } : { stage: defaults[i].id })
          }}>{name}</button>
      })}
    </div>
    {plan.stages && <button type="button" aria-label="编辑备考阶段" title="编辑备考阶段"
      disabled={saving} onClick={() => setEditing(true)}><Pencil size={14} /></button>}
    {editing && plan.stages && <StageEditor initial={plan.stages} automatic={!!plan.autoStage}
      saving={saving} save={save} close={() => setEditing(false)} />}
  </div>
}

function StageEditor({ initial, automatic, saving, save, close }: Omit<Props, "plan"> & {
  initial: StudyStageItem[]; automatic: boolean; close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [rows, setRows] = useState(initial)
  const [auto, setAuto] = useState(automatic)
  const [failed, setFailed] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  const dates = rows.flatMap(row => row.startDate ? [row.startDate] : [])
  const ordered = dates.every((date, i) => !i || date > dates[i - 1])
  function change(index: number, item: StudyStageItem) {
    if (!dates.length && item.startDate) setAuto(true)
    setRows(rows.map((row, i) => i === index ? item : row))
  }
  return <dialog ref={dialog} className="study-stage-editor" aria-label="编辑备考阶段" onCancel={close}>
    <form onSubmit={async event => {
      event.preventDefault()
      if (await save({ stages: rows, autoStage: !!dates.length && auto })) close()
      else setFailed(true)
    }}>
      <strong>编辑备考阶段</strong>
      <span>开始日期可留空。手动切换会暂停按日期定位。</span>
      <section>
        {rows.map((row, i) => <div key={row.id}>
          <input aria-label={`阶段 ${i + 1}`} value={row.name} maxLength={24} required
            onChange={e => change(i, { ...row, name: e.target.value })} />
          <input type="date" aria-label={`开始日期 ${i + 1}`} min="1900-01-01" max="9998-12-31"
            value={row.startDate ?? ""} onChange={e => change(i, { ...row, startDate: e.target.value || undefined })} />
          <button type="button" aria-label={`删除阶段 ${i + 1}`} disabled={rows.length === 1}
            onClick={() => setRows(rows.filter(s => s.id !== row.id))}><Trash2 size={14} /></button>
        </div>)}
      </section>
      <label><input type="checkbox" checked={!!dates.length && auto} disabled={!dates.length}
        onChange={e => setAuto(e.target.checked)} /> 按日期定位</label>
      {!ordered && <span role="alert">请按先后顺序填写日期</span>}
      {failed && <span role="alert">保存失败，请刷新后重试</span>}
      <footer>
        <button type="button" disabled={rows.length >= 24}
          onClick={() => setRows([...rows, { id: crypto.randomUUID(), name: "" }])}>＋ 添加阶段</button>
        <button type="button" onClick={close}>取消</button>
        <button type="submit" disabled={saving || !ordered || rows.some(row => !row.name.trim())}>保存</button>
      </footer>
    </form>
  </dialog>
}
