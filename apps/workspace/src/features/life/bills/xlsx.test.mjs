import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";
import ts from "typescript";

// Independently generate small ZIPs, including stored and deflated XML.
function zip(files, declaredSize) {
  const chunks = [];
  const entries = [];
  let offset = 0;
  for (const [name, xml] of Object.entries(files)) {
    const plain = Buffer.from(xml);
    const deflate = name.includes("worksheets/");
    const data = deflate ? deflateRawSync(plain) : plain;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc32(plain), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(deflate && declaredSize !== undefined ? declaredSize : plain.length, 22);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    local.copy(entry, 6, 4);
    entry.writeUInt32LE(offset, 42);
    entries.push(entry, Buffer.from(name));
    chunks.push(local, Buffer.from(name), data);
    offset += local.length + name.length + data.length;
  }
  const central = Buffer.concat(entries);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length / 2, 8);
  end.writeUInt16LE(entries.length / 2, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, central, end]).toString("base64");
}

const browser = [
  process.env.BILLS_CHROMIUM,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].find((path) => path && existsSync(path));

// Use the actual browser DOMParser and streaming raw inflater in an empty profile.
test("Windows XLSX reader preserves cell identity and fails closed", { skip: !browser }, () => {
  const files = (body, prefix = "") => ({
    "xl/workbook.xml": '<?xml version="1.0"?><workbook><sheets><sheet name="账单"/></sheets></workbook>',
    "xl/sharedStrings.xml": "<sst><si><r><t>交易</t></r><r><t>时间</t></r></si></sst>",
    "xl/worksheets/sheet1.xml": prefix + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      '<row r="17"><c r="A17" t="s"><v>0</v></c><c r="C17" t="inlineStr"><is><t>交易单号</t></is></c></row>' +
      '<row r="18"><c r="A18"><v>45658.125</v></c>' + body + "</row></sheetData></worksheet>",
  });
  const valid = files('<c r="C18" t="inlineStr"><is><t>0012345678901234567890123</t></is></c>');
  const samples = [
    zip(valid),
    zip(files("<c><f>1+1</f><v>2</v></c>")),
    zip(files("", '<!DOCTYPE worksheet [<!ENTITY test "secret">]>')),
    zip(files('<c r="XFD18"><v>2</v></c>')),
    zip(valid, 20 * 1024 * 1024),
    zip(valid, 8),
    zip(files('<c t="s"><v>99</v></c>')),
    zip({ ...valid, "xl/worksheets/sheet2.xml": "<worksheet/>" }),
    zip(files('<img xmlns="http://www.w3.org/1999/xhtml"/>')),
    zip({ ...valid, "xl/externalLinks/externalLink1.xml": "<externalLink/>" }),
    zip(valid),
  ];
  const code = ts.transpileModule(readFileSync(new URL("./xlsx.ts", import.meta.url), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const temp = mkdtempSync(join(resolve(tmpdir()), "persona-bills-xlsx-"));
  try {
    const html = join(temp, "test.html");
    writeFileSync(html, `<!doctype html><meta charset="UTF-8"><body><script>
      const exports = {};
      ${code}
      (async () => {
        const results = [];
        for (const data of ${JSON.stringify(samples)}) {
          try {
            results.push(await exports.readXlsx(Uint8Array.from(atob(data), c => c.charCodeAt(0))));
          } catch (error) { results.push(error.message); }
        }
        document.body.textContent = JSON.stringify(results);
      })();
    </script>`);
    const output = execFileSync(browser, [
      "--headless", "--no-first-run", "--disable-background-networking", "--disable-sync",
      "--host-resolver-rules=MAP * ~NOTFOUND", "--user-data-dir=" + join(temp, "profile"),
      "--virtual-time-budget=5000", "--dump-dom", pathToFileURL(html).href,
    ], { encoding: "utf8", windowsHide: true, timeout: 30000, stdio: ["ignore", "pipe", "ignore"] });
    const rows = JSON.parse(output.match(/<body>(\[.*\])<\/body>/)?.[1] ?? "null");
    assert.ok(rows, "Browser did not complete the XLSX fixture");
    assert.deepEqual(rows[0], [
      { line: 17, cells: ["交易时间", "", "交易单号"] },
      { line: 18, cells: ["2025-01-01 03:00:00", "", "0012345678901234567890123"] },
    ]);
    [/公式/, /实体/, /列号/, /16 MiB/, /展开大小/, /格式/, /一张/, /网页标记/, /外部引用/]
      .forEach((pattern, i) => assert.match(rows[i + 1], pattern));
    assert.deepEqual(rows.at(-1), rows[0]);
  } finally {
    assert.equal(dirname(temp), resolve(tmpdir()));
    rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
});
