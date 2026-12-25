import { randomUUID } from "node:crypto"

const english = ["词汇双轨（墨墨联动）", "语法与长难句", "真题阅读与写作"]
const stages = ["基础阶段", "强化刷题", "真题冲刺"]

function studyDefaults(key: string, name: string) {
  if (key === "english1" || (["english", "english_1", "english_one"].includes(key) && name === "英语一")) return english
  if (["math1", "politics", "control_eng"].includes(key) ||
      (["math", "math_1", "math_one"].includes(key) && ["数一", "数学一"].includes(name)) ||
      (["control", "control_engineering"].includes(key) && name === "控制工程") ||
      (key === "political" && name === "政治")) return stages
  return []
}

export function seedSubject(run: (sql: string, params: unknown[]) => unknown, id: string,
    key: string, name: string, initializeState: boolean, initializeOutline = true) {
  const titles = studyDefaults(key, name)
  if (initializeState && titles === stages) run("UPDATE study_subjects SET activation_state='planned' WHERE id=?", [id])
  if (initializeOutline) titles.forEach((title, order) => run(
    "INSERT INTO study_outline_nodes(id,subject_id,title,sort_order,source) VALUES (?,?,?,?,'default')",
    [randomUUID(), id, title, order]))
}
