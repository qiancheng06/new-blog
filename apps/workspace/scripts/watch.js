import { watch } from 'fs'
import { exec } from 'child_process'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { config as loadEnv } from 'dotenv'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const REPO_ROOT = join(ROOT, '..', '..')
loadEnv({ path: join(REPO_ROOT, '.env') })
const PROJECTS_DIR = join(ROOT, 'projects')
const VAULT_ROOT = process.env.OBSIDIAN_VAULT_PATH?.trim()
const SYNC_CMD = `node "${join(__dirname, 'sync-projects.js')}"`

let syncing = false
let pending = false

function doSync() {
  if (syncing) { pending = true; return }
  syncing = true
  exec(SYNC_CMD, { cwd: join(ROOT, '..', '..') }, (err, stdout) => {
    if (stdout) console.log(stdout.trim())
    if (err) console.error('sync error:', err.message)
    syncing = false
    if (pending) { pending = false; doSync() }
  })
}

function watchMarkdown(directory, label) {
  try {
    watch(directory, { recursive: true }, (_event, filename) => {
      if (filename?.toLowerCase().endsWith('.md')) doSync()
    })
    console.log('Watching ' + label)
  } catch {
    console.error('Cannot watch ' + label)
  }
}

watchMarkdown(PROJECTS_DIR, 'projects')
if (VAULT_ROOT) {
  for (const folder of ['todo', 'knowledge', 'blog']) watchMarkdown(join(VAULT_ROOT, folder), folder)
} else {
  console.log('No Vault configured. Watching only local project files.')
}
