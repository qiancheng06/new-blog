// Exercise the exact shared-file patch in a disposable source tree, never in the caller's checkout.
import { execFileSync } from "node:child_process"
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { basename, join } from "node:path"

const src = "apps/persona/src"
const dir = src + "/interface/weixin"
const temp = mkdtempSync(".weixin-test-")
try {
  cpSync(src, join(temp, src), { recursive: true })
  const mounted = readFileSync(src + "/main/index.ts", "utf8").includes("mountWeixin(")
  if (!mounted) {
    execFileSync("git", ["apply", "--ignore-space-change", "--directory=" + basename(temp), dir + "/mount.patch"])
  }
  execFileSync(process.execPath, [
    "apps/persona/scripts/run-contract.mjs", join(temp, dir, "contract.ts"), ...process.argv.slice(2),
  ], { stdio: "inherit", windowsHide: true })
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
}
