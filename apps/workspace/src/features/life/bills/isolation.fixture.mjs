import { createElement } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { LocalBillsPanel } from "./LocalBillsPanel"

const host = document.querySelector("main")
const root = createRoot(host)
const a = { paired: true, deviceId: "same-id", apiBaseUrl: "https://fixture.invalid/a/" }
const b = { ...a, apiBaseUrl: "https://fixture.invalid/b/" }
const text = () => host.textContent
const alias = () => host.querySelector("input[placeholder]")
const check = (ok, why) => { if (!ok) throw new Error(why) }
const tick = () => scheduler.postTask(() => {}, { priority: "background" })
async function until(condition, why) {
  for (let i = 0; i < 20000; i++) {
    if (condition()) return
    await tick()
  }
  throw new Error(why)
}
function render(session) {
  window.fixtureSession = session
  flushSync(() => root.render(createElement(LocalBillsPanel)))
}
function click(label) {
  const button = [...host.querySelectorAll("button")].find(el => el.textContent.includes(label))
  check(button && !button.disabled, "missing button " + label)
  flushSync(() => button.click())
}
function select(name, amount, delayed) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(alias(), name)
  flushSync(() => alias().dispatchEvent(new Event("input", { bubbles: true })))
  const input = host.querySelector("[type=file]")
  const file = new File(["交易时间,交易分类,交易对方,商品说明,收/支,金额,交易状态,交易订单号\n" +
    "2026-09-09 12:00:00,购物,合成商店," + name + ",支出," + amount + ",交易成功,12345"], "test.csv")
  let release
  if (delayed) file.arrayBuffer = () => new Promise(resolve => {
    release = async () => resolve(await Blob.prototype.arrayBuffer.call(file))
  })
  const dt = new DataTransfer()
  dt.items.add(file)
  input.files = dt.files
  flushSync(() => input.dispatchEvent(new Event("change", { bubbles: true })))
  return release
}
async function confirm(name, amount) {
  select(name, amount)
  await until(() => text().includes("确认导入"), "preview")
  click("确认导入")
  await until(() => alias() && text().includes(amount), "confirmation")
}

// Hold only the notification of an actual IDB open, then let the previous owner resume.
async function delayOpen(action) {
  const open = indexedDB.open.bind(indexedDB)
  let resume
  indexedDB.open = (...args) => {
    delete indexedDB.open
    const request = open(...args)
    request.addEventListener("success", event => {
      event.stopImmediatePropagation()
      resume = () => request.onsuccess(event)
    })
    return request
  }
  action()
  await until(() => resume, "open request")
  return resume
}

async function run() {
  render(a)
  await until(alias, "initial ledger")
  await confirm("甲账户", "32.50")
  select("甲草稿", "10.00")
  await until(() => text().includes("确认导入"), "second preview")
  render({ ...a, paired: false })
  check(!host.childElementCount, "unpaired access")
  render(b)
  await until(alias, "second pairing")
  check(!alias().value && !/甲|32\.50|撤销|净消费/.test(text()), "other gateway inherited first ledger")
  await confirm("乙账户", "17.00")
  render(a)
  await until(alias, "restore first pairing")
  check(text().includes("32.50") && !text().includes("乙账户") && !alias().value, "wrong restored ledger")
  const release = select("迟到草稿", "99.00", true)
  render(b)
  await until(alias, "switch during parsing")
  await release()
  await tick()
  await tick()
  check(!/迟到草稿|确认导入|甲/.test(text()) && text().includes("17.00"), "late file")
  const resumeRead = await delayOpen(() => render(a))
  render(b)
  await until(alias, "switch during load")
  resumeRead()
  await tick()
  check(!text().includes("甲账户") && text().includes("乙账户"), "late read")
  click("清除")
  const resumeClear = await delayOpen(() => click("确认清除"))
  render(null)
  resumeClear()
  await tick()
  render(b)
  await until(alias, "after late clear")
  check(text().includes("17.00"), "late clear changed a detached ledger")
  click("撤销上次导入")
  await until(() => text().includes("已撤销"), "undo second")
  check(!text().includes("净消费"), "undo restored another pairing")
  render(a)
  await until(alias, "after undo")
  check(text().includes("32.50") && text().includes("撤销上次导入"), "lost first ledger or undo")
  for (const session of [null, { ...a, deviceId: " " }, { ...a, apiBaseUrl: null },
    { ...a, apiBaseUrl: "https://fixture.invalid/a/?x" }, { ...a, apiBaseUrl: "https://user@fixture.invalid/" }]) {
    render(session)
    check(!host.childElementCount, "unknown identity opened ledger")
  }
  const db = await new Promise(resolve => {
    const r = indexedDB.open("today.local-bills")
    r.onsuccess = () => resolve(r.result)
  })
  const legacy = { version: "old", bills: [], previous: [] }
  const write = db.transaction("ledgers", "readwrite")
  write.objectStore("ledgers").put(legacy, "legacy-device")
  await new Promise(resolve => { write.oncomplete = resolve })
  render({ ...a, deviceId: "legacy-device" })
  await until(alias, "same service, new device")
  check(!/甲账户|撤销|净消费/.test(text()), "claimed old string key")
  await confirm("丙账户", "4.25")
  click("清除")
  click("确认清除")
  await until(() => text().includes("已清除"), "clear third")
  const read = db.transaction("ledgers").objectStore("ledgers").get("legacy-device")
  await new Promise(resolve => { read.onsuccess = resolve })
  check(read.result?.version === "old", "destroyed legacy ledger")
  db.close()
}
run().then(() => { document.body.textContent = "PASS" }, e => { document.body.textContent = e.message })
