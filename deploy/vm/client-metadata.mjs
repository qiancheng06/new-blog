import { execFileSync } from "node:child_process"
import { appendFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const env = process.env
const platform = process.argv[2]
const platforms = ["android", "windows"]

function versionCode(version) {
  if (!/^(0|[1-9]\d{0,4})\.(0|[1-9]\d?)\.(0|[1-9]\d?)$/.test(version)) {
    throw new Error("Expected X.Y.Z with minor and patch below 100")
  }
  const [major, minor, patch] = version.split(".").map(Number)
  const code = major * 10000 + minor * 100 + patch
  if (major > 65535 || code <= 2) throw new Error("Version outside supported range")
  return code
}

function tagNotes(tag) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim()
  const ref = "refs/tags/" + tag
  if (git("for-each-ref", ref, "--format=%(objecttype)") === "tag") {
    const notes = git("tag", "-l", "--format=%(contents)", tag)
    if (notes) return notes
  }
  let range = "HEAD"
  try {
    range = git("describe", "--tags", "--abbrev=0", "--match", "v*", "HEAD^") + "..HEAD"
  } catch { /* First release */ }
  return git("log", "--no-merges", "-n", "30", "--pretty=format:- %s", range) || "Release " + tag
}

let version, notes
if (env.GITHUB_EVENT_NAME === "workflow_dispatch") {
  const input = JSON.parse(env.CLIENT_INPUTS)
  if (env.GITHUB_REF !== "refs/heads/master" || !["publish", "rollback"].includes(input.operation)) {
    throw new Error("Client-only operations require master and publish or rollback")
  }
  const selected = platforms.filter(p => input[p + "_version"])
  if (!selected.length) throw new Error("Select at least one platform")
  for (const p of platforms) {
    const changelog = (input[p + "_notes"] || "").trim()
    if (selected.includes(p)) versionCode(input[p + "_version"])
    if (Boolean(changelog) !== (selected.includes(p) && input.operation === "publish") || changelog.length > 2000) {
      throw new Error("Provide 1–2000 characters of notes only for platforms being published: " + p)
    }
  }
  if (platform === "validate") process.exit(0)
  if (input.operation !== "publish" || !selected.includes(platform)) throw new Error("Unexpected build")
  version = input[platform + "_version"]
  notes = input[platform + "_notes"].trim()
} else {
  if (env.GITHUB_EVENT_NAME !== "push" || !env.GITHUB_REF.startsWith("refs/tags/v")) throw new Error("Expected tag push")
  version = env.GITHUB_REF_NAME.slice(1)
  versionCode(version)
  notes = tagNotes(env.GITHUB_REF_NAME)
}

const code = versionCode(version)
notes = notes.replace(/\r\n/g, "\n")
if (notes.length > 2000) notes = notes.slice(0, 1997).replace(/[\uD800-\uDBFF]$/, "") + "..."
writeFileSync(join(env.RUNNER_TEMP, "release-changelog.txt"), notes)
appendFileSync(env.GITHUB_ENV, "APP_VERSION_NAME=" + version + "\nAPP_VERSION_CODE=" + code +
  "\nPUBLISHED_AT=" + new Date().toISOString().replace(/\.\d{3}Z$/, "Z") + "\n")
