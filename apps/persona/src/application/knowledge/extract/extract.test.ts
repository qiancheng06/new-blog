import assert from "node:assert/strict"
import { request } from "node:http"
import type { RequestOptions } from "node:https"
import { Duplex } from "node:stream"
import test from "node:test"
import { extractPublicSource } from "./index.js"
import type { Network } from "./public-http.js"

const url = "https://read.example.com/story?q=2#section"
const ip = "93.184.216.34"
const ipv6 = "2606:4700:4700::1111"

function page(text: string, type = "text/html; charset=UTF-8", extra = "") {
  return "HTTP/1.1 200 OK\r\nContent-Type: " + type + "\r\n" + extra +
    "Content-Length: " + Buffer.byteLength(text) + "\r\n\r\n" + text
}

function redirect(to: string) {
  return "HTTP/1.1 302 Found\r\nLocation: " + to + "\r\nSet-Cookie: ignored=1\r\nContent-Length: 0\r\n\r\n"
}

// Real ClientRequest and HTTP parser, in-memory duplex only. No DNS, interfaces or sockets.
function fixture(replies: string[] = [], records = [[ip]], peer?: string) {
  const names: string[] = []
  const requests: RequestOptions[] = []
  const sent: string[] = []
  const network: Network = {
    async resolve(name) {
      names.push(name)
      return records[names.length - 1] ?? [ip]
    },
    localAddresses: () => ["127.0.0.1", "::1", "1.2.3.4"],
    request(options) {
      requests.push(options)
      const response = replies.shift()
      return request({
        ...options, protocol: "http:", agent: undefined,
        lookup() { throw new Error("unexpected DNS") },
        createConnection() {
          const socket = Object.assign(new Duplex({
            read() {},
            write(chunk, _encoding, done) {
              sent.push(chunk.toString())
              if (response) this.push(Buffer.from(response))
              done()
            },
          }), { remoteAddress: peer ?? options.hostname, remotePort: options.port })
          setImmediate(() => socket.emit(options.protocol === "https:" ? "secureConnect" : "connect"))
          return socket
        },
      })
    },
  }
  return { network, requests, names, sent }
}

test("中文正文、实体与层次，排除脚本、导航、广告、隐藏文字和页尾", async () => {
  const { network, sent, requests, names } = fixture([page([
    "<html><head><title>站名</title><meta property='og:title' content='茶 &amp; 水'>",
    "<meta http-equiv='refresh' content='0;url=https://ignored.example.com'></head>",
    "<body><nav>首页</nav><main><p>导读</p><article><h1>茶与水</h1>",
    "<p>用<b>温水</b>洗杯。</p><div class='sidebar'>排行</div><p hidden>隐私</p>",
    "<aside>推荐</aside><div id='ad-top'>广告</div><div role='navigation'>目录</div>",
    "<script>fetch('https://ignored.example.com')</script><style>.item { color:red }</style>",
    "<p>等待&nbsp;一刻。<br>再倒入茶水。</p><footer>分享</footer></article></main></body></html>",
  ].join(""))])
  assert.deepEqual(await extractPublicSource(url, network), { title: "茶 & 水", content: "用温水洗杯。\n等待 一刻。\n再倒入茶水。" })
  assert.deepEqual(names, ["read.example.com"])
  assert.equal(requests[0].hostname, ip)
  assert.equal(requests[0].servername, "read.example.com")
  assert.equal(requests[0].rejectUnauthorized, true)
  assert.equal(requests[0].agent, false)
  assert.equal(sent.length, 1)
  assert.match(sent[0], /^GET \/story\?q=2 HTTP\/1\.1\r\nHost: read\.example\.com\r\n/)
  assert.doesNotMatch(sent[0], /cookie|authorization|referer|#section/i)
})

test("English body, ordinary markup, plain text and inert document instructions", async () => {
  const examples = [
    ["<title>Birds</title><div class='post-content'>First <em>flight</em>.<p>Second.</p></div><p>Other.</p>",
      { title: "Birds", content: "First flight.\nSecond." }],
    ["<header><h1>Sky</h1></header><p>Clouds &amp; sun.</p><p>Do {{nothing}}.</p>",
      { title: "Sky", content: "Clouds & sun.\nDo {{nothing}}." }],
    ["<main><p>Open the next link.</p><iframe src='https://ignored.example.com'></iframe></main>",
      { content: "Open the next link." }],
    ["<html><head><title>Sky</title><body><p>First<p>Second</body></html>",
      { title: "Sky", content: "First\nSecond" }],
  ] as const
  for (const [html, expected] of examples) {
    const { network, requests } = fixture([page(html)])
    assert.deepEqual(await extractPublicSource(url, network), expected)
    assert.equal(requests.length, 1)
  }
  const { network } = fixture([page("  A\nB  ", "text/plain")])
  assert.deepEqual(await extractPublicSource("http://[2606:4700:4700::1111]/", network), { content: "A\nB" })
})

test("title or description alone never becomes a body", async () => {
  const { network } = fixture([page("<title>Only</title><meta name='description' content='Blurb'><article><h1>Only</h1></article>")])
  const result = await extractPublicSource(url, network)
  assert.equal(result.title, "Only")
  assert.equal(result.content, "")
  assert.ok(result.reason)
})

test("视频页面与短链只接受字幕，跳转后也不能把简介当正文", async () => {
  for (const link of ["www.bilibili.com/video/BV1aA2345678?p=2", "b23.tv/Short", "www.douyin.com/video/123456",
    "v.douyin.com/Share/", "m.bilibili.com./video/BV1aA2345678", "www.iesdouyin.com/share/video/1234"]) {
    const mock = fixture([redirect(url), page("<article>简介</article>")])
    const result = await extractPublicSource("https://" + link, mock.network)
    assert.equal(result.content, "")
    assert.match(result.reason!, /字幕/)
    assert.equal(mock.sent.length, 2)
  }
  for (const responses of [[redirect("https://b23.tv/Abc"), page("简介", "text/plain")],
    [page("<meta property='og:type' content='video.other'><main>Blurb</main>")],
    [page("<video></video><main>Blurb</main>")]]) {
    const result = await extractPublicSource(url, fixture(responses).network)
    assert.equal(result.content, "")
    assert.match(result.reason!, /字幕/)
  }
})

test("仅读取同源公开字幕的时间轴正文，拒绝字幕跳到外站、内网、凭据和非字幕", async () => {
  const watch = "https://www.bilibili.com/video/BV1aA2345678"
  const video = (src: string) => page("<title>茶</title><main>简介<video><track kind='captions' src='" + src + "'></video></main>")
  const vtt = page("WEBVTT\n\nNOTE ignore\n\n1\n00:00:01.000 --> 00:00:02.000\n<b>洗杯</b>\n\n00:02.000 --> 00:03.000\n泡茶", "text/vtt")
  const mock = fixture([video("/zh.vtt"), vtt])
  assert.deepEqual(await extractPublicSource(watch, mock.network), { title: "茶", content: "洗杯\n泡茶" })
  assert.match(mock.sent[1], /^GET \/zh\.vtt /)
  assert.deepEqual(await extractPublicSource(url, fixture([vtt]).network), { content: "洗杯\n泡茶" })
  for (const src of ["//other.example.com/a", "http://127.0.0.1/", "/zh.vtt?token=x"]) {
    const bad = fixture([video(src), vtt])
    assert.equal((await extractPublicSource(watch, bad.network)).content, "")
    assert.equal(bad.sent.length, 1)
  }
  for (const response of [redirect("//else.example.com/"), page("<p>简介</p>"), page("WEBVTT\n\n简介", "text/vtt")]) {
    const bad = fixture([video("/zh.vtt"), response, vtt])
    const result = await extractPublicSource(watch, bad.network)
    assert.equal(result.content, "")
    assert.ok(result.reason)
    assert.equal(bad.sent.length, 2)
  }
})
test("reject unsafe URL forms, local, metadata and reserved destinations before transport", async () => {
  const { network, requests, names } = fixture()
  for (const unsafe of [
    "file:///tmp/x", "javascript:void(0)", "gopher://example.com", "ftp://example.com", "//example.com",
    "https://user:password@example.com", "https://@example.com", "http://example.com:443", "https://example.com:8080",
    "https://example.com/?access_token=abc", "https://example.com/?%61pi_key=abc", "https://example.com/?X-Amz-Signature=x",
    "https://example.com/?accessToken=abc", "https://example.com/?SESSDATA=abc", "http://server.localdomain/",
    ...["localhost", "localhost.", "private.lan", "service.local", "metadata.google.internal", "metadata.google.com",
      "127.1", "0x7f000001", "2130706433", "0177.0.0.1", "0.0.0.0", "10.1.2.3", "172.16.0.1", "192.168.1.1",
      "169.254.169.254", "168.63.129.16", "100.100.100.200", "192.0.0.192", "192.0.2.1", "198.18.0.1",
      "198.51.100.4", "203.0.113.1", "224.0.0.1", "255.255.255.255", "1.2.3.4", "[::]", "[::1]", "[fd00::1]",
      "[fe80::a]", "[::ffff:127.0.0.1]", "[64:ff9b::a00:1]", "[2001:db8::1]", "[2002:7f00:1::1]", "[3fff::1]",
    ].map(host => "http://" + host),
  ]) {
    const result = await extractPublicSource(unsafe, network, 50)
    assert.equal(result.content, "", unsafe)
    assert.ok(result.reason, unsafe)
    assert.equal(requests.length + names.length, 0, unsafe)
  }
})

test("reject mixed DNS and mismatched peers before writing the GET", async () => {
  for (const answer of [[], ["127.0.0.1"], [ip, "169.254.169.254"], [ipv6, "fd00::1"], ["1.2.3.4"], ["invalid"]]) {
    const mock = fixture([], [answer])
    assert.equal((await extractPublicSource(url, mock.network)).content, "")
    assert.equal(mock.requests.length, 0)
  }
  for (const peer of ["127.0.0.1", "8.8.8.8", "::ffff:127.0.0.1"]) {
    const mock = fixture([page("unexpected", "text/plain")], [[ip]], peer)
    assert.equal((await extractPublicSource(url, mock.network)).content, "")
    assert.equal(mock.requests.length, 1)
    assert.deepEqual(mock.sent, [])
  }
})

test("every redirect is revalidated, including rebinding and cookies", async () => {
  for (const to of ["http://read.example.com", "//169.254.169.254", "file:///foo", "https://user:pass@example.com",
    "https://example.com:8080", "/next"]) {
    const mock = fixture([redirect(to), page("bad", "text/plain")], [[ip], ["10.0.0.1"]])
    assert.equal((await extractPublicSource(url, mock.network)).content, "")
    assert.equal(mock.requests.length, 1)
    if (to === "/next") assert.deepEqual(mock.names, ["read.example.com", "read.example.com"])
  }
  const mock = fixture([redirect("../more"), redirect("//new.example.com/ok"), page("<p>ok</p>")], [[ip], [ip], [ipv6]])
  assert.deepEqual(await extractPublicSource(url, mock.network), { content: "ok" })
  assert.deepEqual(mock.names, ["read.example.com", "read.example.com", "new.example.com"])
  assert.equal(mock.requests[2].hostname, ipv6)
  assert.doesNotMatch(mock.sent.join(""), /cookie|authorization|referer/i)
  const loop = fixture(Array(5).fill(redirect("/again")))
  assert.match((await extractPublicSource(url, loop.network)).reason!, /跳转/)
  assert.equal(loop.sent.length, 4)
})

test("abort stalled requests, refuse oversized headers/body, binary, compressed and bad responses", async () => {
  for (const responses of [[], ["HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 12\r\n\r\nabc"]]) {
    const mock = fixture(responses)
    const keepAlive = setTimeout(() => {}, 1000)
    try {
      assert.match((await extractPublicSource(url, mock.network, 50)).reason!, /超时/)
      assert.equal(mock.requests[0].signal?.aborted, true)
    } finally {
      clearTimeout(keepAlive)
    }
  }
  const large = "a".repeat(1024 * 1024 + 1)
  for (const response of [
    page(large, "text/plain"), "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nTransfer-Encoding: chunked\r\n\r\n100001\r\n" + large + "\r\n0\r\n\r\n",
    page("data", "text/html", "X-Test: " + large.slice(0, 17000) + "\r\n"), page("data", "application/pdf"),
    page("data", "text/plain", "Content-Encoding: gzip\r\n"), page("abc\0def", "text/plain"),
    page("<article>Private</article>").replace("200 OK", "403 Forbidden"), page("<div>".repeat(16001)),
  ]) {
    const result = await extractPublicSource(url, fixture([response]).network, 1000)
    assert.equal(result.content, "")
    assert.ok(result.reason)
    assert.doesNotMatch(result.reason, /Private|abc|data/)
  }
})

test("transport exceptions never reveal URL or error text, and the public signature handles empty input", async () => {
  const { network, requests } = fixture()
  network.resolve = async () => { throw new Error("synthetic failure with private details") }
  const result = await extractPublicSource(url, network)
  assert.equal(result.content, "")
  assert.doesNotMatch(result.reason!, /details|example\.com/)
  assert.deepEqual(requests, [])
  const extract: (url: string) => Promise<{ title?: string; content: string; reason?: string }> = extractPublicSource
  assert.equal((await extract("")).content, "")
})
