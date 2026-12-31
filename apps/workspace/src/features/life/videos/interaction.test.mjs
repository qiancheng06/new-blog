// Run from the repository root with playwright-core installed in a scratch directory.
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { build } from "esbuild"

const { chromium } = createRequire(import.meta.url)(process.env.VIDEO_PLAYWRIGHT || "playwright-core")
const base = import.meta.dirname
const bundle = await build({
  stdin: {
    contents: `
      import { createRoot } from "react-dom/client"
      import { VideoInbox } from "./index"
      const root = createRoot(document.querySelector("main"))
      const records = []
      const calls = window.calls = { saved: [], opened: [], patched: [], lists: 0, changed: 0 }
      window.addEventListener("persona-runtime-work-change", () => calls.changed++)
      const api = {
        async list() {
          calls.lists++
          if (calls.lists === 1) throw Error("offline")
          if (window.stale) return new Promise(resolve => window.release = () => resolve([]))
          return [...records]
        },
        async save(draft) {
          calls.saved.push(draft)
          if (records.length) return { item: records[0], created: false }
          records.push({ ...draft, id: "fixture", videoKey: "bilibili:BV1ab2CD3ef4:p2",
            revision: 1, status: "pending", completedAt: null })
          throw Error("lost response")
        },
        async update(id, revision, patch) {
          calls.patched.push([id, revision, patch])
          if (calls.patched.length === 1) {
            records[0] = { ...records[0], title: "矩阵乘法 · 第二讲", revision: 2 }
            throw { status: 409 }
          }
          if (records[0].revision !== revision) throw Error("wrong revision")
          const completedAt = patch.status === "done" ? "2030-01-01T18:59:00.000Z" : null
          return records[0] = { ...records[0], ...patch, revision: revision + 1, completedAt }
        },
        async openExternal(url) {
          calls.opened.push(url)
          if (calls.opened.length === 1) throw Error("blocked")
        },
      }
      window.show = (date, reviewOnly = false) => root.render(
        <VideoInbox api={api} date={date} reviewOnly={reviewOnly} />
      )
      window.show("2030-01-01")
    `,
    loader: "tsx", resolveDir: base,
  },
  bundle: true, write: false, jsx: "automatic", outdir: "memory",
  define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_PERSONA_API_BASE": '""' },
})
const browser = await chromium.launch({ channel: "msedge", headless: true, args: ["--disable-background-networking"] })
try {
  const page = await browser.newPage({ offline: true, timezoneId: "America/New_York", viewport: { width: 500, height: 860 } })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on("pageerror", e => errors.push(e.message))
  page.on("request", request => errors.push(request.url()))
  await page.setContent('<html lang="zh-CN"><body><main style="width:440px;margin:24px"></main></body></html>')
  for (const file of ["globals.css", "workspace-theme.css"]) {
    await page.addStyleTag({ content: await readFile(resolve(base, "../../../../app", file), "utf8") })
  }
  for (const file of bundle.outputFiles) {
    if (file.path.endsWith(".css")) await page.addStyleTag({ content: file.text })
    else await page.addScriptTag({ content: file.text })
  }
  const field = name => page.getByLabel(name, { exact: true })
  const click = name => page.getByRole("button", { name, exact: true }).click()
  const see = text => page.getByText(text, { exact: false }).first().waitFor()
  const calls = () => page.evaluate(() => window.calls)
  const show = async (date, reviewOnly = false) => {
    await page.evaluate(([day, mode]) => window.show(day, mode), [date, reviewOnly])
    await see(date)
  }
  await see("读取失败")
  await click("刷新视频")
  await see("当天没有安排")
  const paste = field("粘贴视频")
  await paste.fill("https://b23.tv.evil.test/abc")
  await see("官方 HTTPS")
  const url = "https://www.bilibili.com/video/BV1ab2CD3ef4?p=2&t=19"
  await paste.fill("【分享】 " + url + "&spm_id_from=private")
  await see(url)
  await field("视频名称").fill("矩阵乘法")
  await field("用途").selectOption("leisure")
  await click("设置提醒")
  await field("提醒时间（上海）").fill("2020-01-01T13:30")
  await click("保存待看")
  await see("请选择未来")
  assert.equal((await calls()).saved.length, 0)
  await field("提醒时间（上海）").fill("2030-01-01T20:30")
  await click("保存待看")
  await see("未能确认")
  assert.equal(await field("视频名称").inputValue(), "矩阵乘法")
  await click("保存待看")
  await see("保留原来的安排")
  assert.deepEqual((await calls()).saved, Array(2).fill({
    platform: "bilibili", purpose: "leisure", title: "矩阵乘法", url, remindAt: "2030-01-01T12:30:00.000Z",
  }))
  await click("取消粘贴")
  await click("打开原视频")
  await see("无法直接打开")
  assert.equal(await field("原视频地址").inputValue(), url)
  await click("打开原视频")
  assert.deepEqual((await calls()).opened, [url, url])
  assert.equal((await calls()).patched.length, 0)
  await click("完成")
  await see("另一端已修改")
  await see("矩阵乘法 · 第二讲")
  assert.equal((await calls()).patched.length, 1)
  await click("修改 / 延后")
  await field("用途").selectOption("study")
  await field("提醒时间（上海）").fill("2030-01-02T02:59")
  await click("保存更改")
  await see("已安排")
  await click("当日")
  await see("当天没有安排")
  await show("2030-01-02")
  await see("矩阵乘法 · 第二讲")
  await paste.fill("8.2 复制打开抖音 https://v.douyin.com/Demo9/ 9w:/")
  await field("视频名称").fill("周末散步路线")
  await field("用途").selectOption("leisure")
  await click("设置提醒")
  await field("提醒时间（上海）").fill("2030-01-02T16:00")
  assert.deepEqual((await calls()).patched[1], ["fixture", 2, {
    title: "矩阵乘法 · 第二讲", purpose: "study", remindAt: "2030-01-01T18:59:00.000Z",
  }])
  if (process.env.VIDEO_PREVIEW) {
    for (const theme of ["light", "dark"]) {
      await page.evaluate(t => document.documentElement.dataset.theme = t, theme)
      await page.locator("main").screenshot({ path: resolve(process.env.VIDEO_PREVIEW, theme + ".png"), animations: "disabled" })
    }
  }
  await page.locator("main").evaluate(el => el.style.width = "295px")
  assert(await page.locator("section").evaluate(el => el.scrollWidth <= el.clientWidth))
  await click("取消粘贴")
  await click("完成")
  await see("已完成")
  await paste.fill("BV1ab2CD3ef4?p=2")
  await see("已保存 · 已完成")
  assert.equal(await page.getByRole("button", { name: "保存待看" }).count(), 0)
  await click("取消粘贴")
  await click("回顾")
  await see("这个学习日还没有")
  await show("2030-01-01", true)
  await see("矩阵乘法 · 第二讲")
  await click("安排复看")
  await click("确认复看")
  await see("已加入待看")
  assert.deepEqual((await calls()).patched[3][2], { title: "矩阵乘法 · 第二讲", purpose: "study", remindAt: null, status: "pending" })
  assert.equal((await calls()).changed, 3)
  await page.evaluate(() => { window.stale = true })
  await show("2030-01-03")
  await page.waitForFunction(() => !!window.release)
  await page.evaluate(() => { window.stale = false })
  await show("2030-01-04")
  await click("全部待看")
  await see("矩阵乘法 · 第二讲")
  await page.evaluate(() => window.release())
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await see("矩阵乘法 · 第二讲")
  assert.deepEqual(errors, [])
  console.log("PASS Edge offline: preview, retry, duplicate, 409, open, defer, date race, completion, review, replay", await calls())
} finally {
  await browser.close()
}
