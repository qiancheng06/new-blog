import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { existsSync } from "node:fs"
import { resolve, sep } from "node:path"

const { chromium } = createRequire(import.meta.url)(process.env.KB_PLAYWRIGHT || "playwright-core")
const root = resolve(process.argv[2])
const browser = await chromium.launch({ channel: "msedge", args: ["--disable-background-networking"] })
const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 1240, height: 840 } })
page.setDefaultTimeout(5000)
const origin = "https://desktop.invalid"
await page.route("**/*", route => {
  const url = new URL(route.request().url())
  const file = resolve(root, "." + url.pathname + (url.pathname.endsWith("/") ? "index.html" : ""))
  return url.origin === origin && file.startsWith(root + sep) && existsSync(file)
    ? route.fulfill({ path: file }) : route.abort()
})
await page.addInitScript(() => {
  const video = { id: "v1", platform: "bilibili", title: "图解网络分层", videoKey: "bilibili:BV1ab2CD3ef4:p1",
    revision: 1, status: "pending", purpose: "study", url: "https://www.bilibili.com/video/BV1ab2CD3ef4", remindAt: null }
  const first = { id: "a", revision: 1, title: "网络笔记 · 可靠传输", url: "https://docs.example.org/tcp",
    content: "发送方通过确认和重传保证可靠交付。", summary: "确认机制用于跟踪接收进度，丢失的报文段可以重传。",
    note: "复习时画一遍丢包后的时序图。", tags: ["计算机网络", "传输层"], categoryId: "c", status: "ready",
    points: ["确认号指向接收方期待的下一个字节。", "超时后重传尚未确认的数据。"], source: "web", videoId: null,
    createdAt: "2026-12-31T18:10:00Z", updatedAt: "2026-12-31T18:10:00Z", extra: true }
  let items = [first, { ...first, id: "b", title: "抖音 · 从握手到释放", source: "douyin", url: "https://www.douyin.com/video/123",
    summary: "用时序图理解连接的建立与释放。" }]
  let categories = [{ id: "c", name: "专业课", parentId: null }]
  window.calls = []
  window.showSaveFilePicker = async () => ({
    createWritable: async () => ({
      write: async text => { window.markdown = text },
      close: async () => { window.closedFile = true },
    }),
  })
  const reply = (value, status = 200) => ({ status, bodyText: JSON.stringify(value), contentType: "application/json" })
  window.__TAURI__ = { core: { invoke: async (cmd, p = {}) => {
    if (cmd === "desktop_session_status") return { paired: true, apiBaseUrl: "https://fixture.invalid/", deviceId: "test" }
    if (cmd.startsWith("desktop_open_")) { window.calls.push({ cmd, ...p }); return }
    if (cmd !== "desktop_api_request") return null
    if (p.path.endsWith("/life/videos")) return reply({ items: [video] })
    const prefix = "/api/mobile/v1/knowledge/"
    if (!p.path.startsWith(prefix)) return reply({}, 404)
    window.calls.push(p)
    if (window.expired) return reply({}, 401)
    const [kind, id, format] = p.path.slice(prefix.length).split("/")
    const { body, method, query } = p
    if (kind === "ask") return reply({ answer: first.summary, sources: body.question === "未知" ? [] : [{ ...first, quote: first.content }] })
    if (kind === "categories") {
      const category = { ...body, id: id || "new" }
      categories = categories.filter(c => c.id !== id)
      if (method === "DELETE") return reply(null, 204)
      categories.push(category)
      return reply({ category })
    }
    if (kind !== "items") return reply({}, 404)
    if (method === "POST") {
      const existing = items.find(i => i.url === body.url || (body.videoId && i.videoId === body.videoId))
      if (existing) return reply({ item: existing, created: false })
      const item = { ...first, content: "", summary: "", note: "", points: [], status: "link", ...body,
        ...(body.videoId && { source: video.platform, url: video.url, title: video.title }), id: "i" + items.length }
      items.unshift(item)
      return reply({ item, created: true }, 201)
    }
    if (!id) return reply({ categories, items: items.filter(i => !query?.q || i.title.includes(query.q)) })
    const item = items.find(i => i.id === id)
    if (!item) return reply({}, 404)
    if (format === "markdown") return { status: 200, bodyText: "# " + item.title, contentType: "text/markdown; charset=utf-8" }
    if (method === "GET") return reply({ item })
    if (window.conflict) { item.revision++; window.conflict = false }
    if (Number(body?.revision ?? query?.revision) !== item.revision) return reply({}, 409)
    if (method === "DELETE") { items = items.filter(i => i.id !== id); return reply(null, 204) }
    Object.assign(item, body, { revision: item.revision + 1 })
    return reply({ item })
  } } }
})
const click = name => page.getByRole("button", { name, exact: true }).first().click()
const label = name => page.getByLabel(name, { exact: true })
const see = text => page.getByText(text, { exact: false }).first().waitFor()
const last = method => page.evaluate(m => window.calls.filter(c => !m || c.method === m).at(-1), method)
const shot = name => page.screenshot({ path: resolve(root, "../" + name + ".png") })
try {
  await page.goto(origin + "/")
  await click("知识库")
  await see("确认号指向")
  await shot("knowledge-light")
  await click("打开原文")
  assert.equal((await last()).cmd, "desktop_open_knowledge_article")
  await click("导出 Markdown")
  assert.equal(await label("Markdown 文本").inputValue(), "# 网络笔记 · 可靠传输")
  await click("另存为 .md")
  await see("已保存 Markdown")
  assert.deepEqual(await page.evaluate(() => [window.markdown, window.closedFile]), ["# 网络笔记 · 可靠传输", true])
  await click("问资料")
  await label("向知识库提问").fill("未知")
  await click("查找答案")
  await see("未找到匹配")
  await label("向知识库提问").fill("如何保证可靠交付？")
  await click("查找答案")
  await see("原文依据")
  await page.evaluate(() => document.documentElement.dataset.theme = "dark")
  await shot("knowledge-dark")
  await click("网络笔记 · 可靠传输")
  await click("返回问答")
  await see("原文依据")
  await click("返回")
  await click("关闭知识库")
  await label("搜索计划").fill("https://docs.example.org/new")
  await click("知识库")
  await see("收录新资料")
  const url = page.getByPlaceholder("粘贴公开 HTTPS", { exact: false })
  assert.equal(await url.inputValue(), "https://docs.example.org/new")
  for (const bad of ["https://localhost/", "https://127.1/", "https://u@example.org", "javascript:alert(1)", "https://v.douyin.com/a/b"]) {
    await url.fill(bad)
    assert.ok(await page.getByRole("button", { name: "确认收录" }).isDisabled())
  }
  await url.fill("https://docs.example.org/new")
  await label("标题").fill("新资料")
  await click("确认收录")
  await see("已收进知识库")
  assert.equal((await last("POST")).body.extract, undefined)
  await click("提取公开内容")
  assert.equal(await last("PATCH"), undefined)
  await click("允许本次提取")
  await see("已更新资料")
  assert.deepEqual((await last("PATCH")).body, { revision: 1, extract: true })
  await click("补充正文或字幕")
  await label("正文或字幕").fill("正文测试")
  await label("批注").fill("我的草稿")
  await label("标签").fill("甲，乙，甲")
  await page.evaluate(() => window.conflict = true)
  await click("保存修改")
  await see("另一端已修改")
  assert.equal(await label("批注").inputValue(), "我的草稿")
  await page.getByRole("button", { name: /查看最新版/ }).click()
  await click("编辑资料")
  await label("正文或字幕").fill("手动补充资料")
  await label("批注").fill("保留批注")
  await label("标签").fill("甲，乙，甲")
  await click("保存修改")
  await see("保留批注")
  assert.deepEqual((await last("PATCH")).body.tags, ["甲", "乙"])
  await click("收录")
  await url.fill("https://docs.example.org/new")
  await click("确认收录")
  await see("保留原有编辑")
  await see("保留批注")
  await click("删除资料")
  assert.equal(await last("DELETE"), undefined)
  await click("确认删除")
  await see("已删除资料")
  assert.equal((await last("DELETE")).query.revision, "4")
  await click("收录")
  await url.fill("https://docs.example.org/allow")
  await label("允许服务端为此链接提取公开内容").check()
  await click("收录并提取")
  await see("已收进知识库")
  assert.equal((await last("POST")).body.extract, true)
  await click("管理分类")
  await label("分类名称").fill("专题")
  await click("创建分类")
  await see("已保存分类")
  await page.getByRole("combobox", { name: "选择分类" }).selectOption("new")
  await label("分类名称").fill("专题二")
  await click("保存分类")
  await page.locator("select").filter({ hasText: "专题二" }).first().waitFor()
  await page.getByRole("combobox", { name: "选择分类" }).selectOption("new")
  await click("删除分类")
  await click("确认删除")
  await see("已删除分类")
  await click("返回")
  await label("搜索资料").fill("握手")
  await click("搜索知识库")
  await click("打开原视频")
  assert.equal((await last()).cmd, "desktop_open_video_url")
  await click("关闭知识库")
  await click("视频待看")
  await click("全部待看")
  await click("收进知识库")
  await see("已收录视频")
  assert.deepEqual((await last("POST")).body, { videoId: "v1" })
  await click("关闭知识库")
  await click("关闭")
  await page.goto(origin + "/ai/review/")
  await click("当日归档")
  await see("上海 03:00 切日")
  assert.ok(await page.evaluate(() => window.calls.some(c => c.query?.date)))
  await page.evaluate(() => window.expired = true)
  await click("刷新资料")
  await see("连接工作台")
  assert.equal(await label("个人知识库").count(), 0)
  console.log("PASS knowledge desktop export integration")
} catch (e) {
  console.log((await page.locator("body").innerText()).slice(-900))
  throw e
} finally { await browser.close() }
