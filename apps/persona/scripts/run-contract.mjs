import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

// Keep one-off npm tests and the full verification suite on the same boundary.
// The parent removes SQLite files only after the child has closed all handles.
const directory = mkdtempSync(join(tmpdir(), "persona-contract-"))
try {
  const env = { ...process.env }
  for (const key of Object.keys(env)) {
    if (/^(AMAP_|WEIXIN_|TODAY_WEIXIN_|WEREAD_|MAIMEMO_|PROJECT_PROGRESS_|STUDY_PLANNER_|ORCA_SYNC_TOKEN$|PERSONA_|HERMES_|TELEGRAM_|OPENAI_|LLM_|API_HOST$|API_PORT$|OBSIDIAN_|DOTENV_CONFIG_)/i.test(key)) {
      delete env[key]
    }
  }
  env.DOTENV_CONFIG_PATH = join(directory, ".env")
  env.PERSONA_DATA_DIR = directory
  env.LLM_PROVIDER = "mock"
  const result = spawnSync(process.execPath, ["--import", "tsx", ...process.argv.slice(2)], {
    env, stdio: "inherit", windowsHide: true,
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
} finally {
  rmSync(directory, { recursive: true, force: true, maxRetries: 3 })
}
