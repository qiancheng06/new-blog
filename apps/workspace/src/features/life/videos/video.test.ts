import assert from "node:assert/strict"
import { test } from "node:test"
import { parseVideoShare, parseVideoUrl } from "./videoLink"
import { reminderIso, reviewDate, savedLink, shanghaiTime, videosOn, type VideoItem } from "./video"

const id = "BV1ab2CD3ef4"
const bili = "https://www.bilibili.com/video/" + id

test("BV, part and timestamp survive cleanup, only the part affects identity", () => {
  const shared = parseVideoShare("【线性代数】 https://m.bilibili.com/video/" + id + "/?spm_id_from=trash&t=19&p=02#share。")
  assert.equal(shared?.url, bili + "?p=2&t=19")
  assert.equal(shared?.key, "bilibili:" + id + ":p2")
  assert.equal(shared?.key, parseVideoShare(id + "?p=2")?.key)
  assert.notEqual(shared?.key, parseVideoShare(id)?.key)
  assert.equal(parseVideoShare(bili + "?p=1")?.key, parseVideoShare(id)?.key)
  assert.notEqual(parseVideoShare(id)?.key, parseVideoShare("BV1Ab2CD3ef4")?.key)
})

test("Douyin share text, modal and mobile URL converge without numeric rounding", () => {
  const number = "1234567890123456789"
  for (const raw of [
    "8.26 复制打开抖音 https://www.douyin.com/video/" + number + "?share=private 口令 xyz:/",
    "https://www.iesdouyin.com/share/video/" + number + "/?utm_source=share",
    "https://www.douyin.com/discover?modal_id=" + number,
  ]) {
    const link = parseVideoShare(raw)
    assert.equal(link?.url, "https://www.douyin.com/video/" + number)
    assert.equal(link?.key, "douyin:" + number)
  }
})

test("short links keep case and exact host, without redirects or tracking", () => {
  for (const host of ["b23.tv", "v.douyin.com"]) {
    const url = "https://" + host + "/Aa_B-c"
    const link = parseVideoShare("复制 " + url.replace(host, host.toUpperCase()) + "/?a=1#private 12/11")
    assert.equal(link?.key, "short:" + url)
    assert.equal(link?.url, url)
    assert.notEqual(link?.key, parseVideoShare(url.toLowerCase())?.key)
    assert.equal(parseVideoUrl(url)?.url, url)
  }
})

test("reject lookalikes, redirects, userinfo, ambiguous and malformed links", () => {
  for (const raw of [
    "https://evil.test/?next=" + bili, "javascript:" + bili, "http://b23.tv/abc",
    "https://b23.tv:443/abc", "https://b23.tv@evil.test/abc", "https://evil.test@b23.tv/abc",
    "https://b23.tv.evil.test/abc", "https://x.b23.tv/abc", "https://b23.tv./abc",
    "https://b23。tv/abc", "https://b23.tv/../abc", "https://b23.tv/%2e%2e/abc",
    "https://b23.tv/a\\b", "https://www.douyin.com/user/123", "https://v.douyin.com/",
    "https://www.bilibili.com/video/BVshort", bili + "?p=0", bili + "?p=1&p=2",
    bili + " https://v.douyin.com/Y", "复制口令，无链接", "https://evil.test/video/" + id,
  ]) assert.equal(parseVideoShare(raw), null, raw)
})

const item: VideoItem = {
  id: "test", videoKey: "bilibili:" + id + ":p1", platform: "bilibili", url: bili,
  status: "pending", purpose: "study", title: "样例", remindAt: "2027-01-01T18:59:00.000Z",
  revision: 1, completedAt: null,
}

test("saved records cannot change the URL destination or video identity", () => {
  assert.equal(savedLink(item)?.url, bili)
  assert.equal(savedLink({ ...item, videoKey: "wrong" }), null)
  assert.equal(savedLink({ ...item, url: "https://evil.test" }), null)
  assert.equal(savedLink({ ...item, platform: "douyin" }), null)
})

test("Shanghai reminder date is distinct from 03:00 completion day", () => {
  const before = "2027-01-01T18:59:00.000Z"
  const after = "2027-01-01T19:00:00.000Z"
  assert.equal(reminderIso("2027-01-02T02:59"), before)
  assert.equal(reminderIso(""), null)
  assert.throws(() => reminderIso("2027-02-29T12:00"))
  assert.equal(shanghaiTime(before), "2027-01-02T02:59")
  assert.equal(reviewDate(before), "2027-01-01")
  assert.equal(reviewDate(after), "2027-01-02")
  const done = { ...item, completedAt: before, status: "done" as const }
  assert.deepEqual(videosOn([item, done], "2027-01-02", false), [item])
  assert.deepEqual(videosOn([item, done], "2027-01-01", true), [done])
  assert.deepEqual(videosOn([item, done], "2027-01-02", true), [])
})
