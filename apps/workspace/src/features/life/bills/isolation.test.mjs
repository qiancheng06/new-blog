import { strict as assert } from "node:assert"
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"
import { build } from "esbuild"

const browser = [
  process.env.BILLS_CHROMIUM,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].find(path => path && existsSync(path))

test("Windows bills stay with the current pairing in a shared IndexedDB profile", { skip: !browser }, async () => {
  // Stub only the native desktop host and its pairing context, never the ledger or React.
  const result = await build({
    entryPoints: [join(import.meta.dirname, "isolation.fixture.mjs")],
    outfile: "fixture.js", bundle: true, write: false, jsx: "automatic",
    define: { "window.location.origin": '"http://tauri.localhost"', "process.env.NODE_ENV": '"production"' },
    plugins: [{
      name: "synthetic-session",
      setup(b) {
        b.onResolve({ filter: /\/DesktopPairingGate$/ }, () => ({ path: "session", namespace: "fixture" }))
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: "export const useDesktopSession = () => ({isDesktop:true,appInfo:{platform:'windows'},session:window.fixtureSession})",
        }))
      },
    }],
  })
  const temp = mkdtempSync(join(tmpdir(), "bills-pairing-"))
  try {
    const html = join(temp, "index.html")
    writeFileSync(join(temp, "fixture.js"), result.outputFiles.find(f => f.path.endsWith(".js")).contents)
    writeFileSync(html, '<!doctype html><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'"><body><main></main><script src="fixture.js"></script>')
    const output = execFileSync(browser, [
      "--headless", "--no-first-run", "--disable-background-networking", "--disable-sync",
      "--host-resolver-rules=MAP * ~NOTFOUND", "--user-data-dir=" + join(temp, "profile"),
      "--virtual-time-budget=30000", "--dump-dom", pathToFileURL(html).href,
    ], { encoding: "utf8", windowsHide: true, timeout: 60000, stdio: ["ignore", "pipe", "ignore"] })
    assert.equal(output.match(/<body>([^<]+)/)?.[1], "PASS")
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
  }
})
