// Only the single-sheet OOXML subset produced by personal statement exports.
// Nothing is extracted to disk. Relationships, links and scripts are never followed.
type Row = { line: number; cells: string[] };
type Part = { packed: Uint8Array; method: number; size: number; crc: number };

const MiB = 1024 * 1024;
const decoder = new TextDecoder("utf-8", { fatal: true });
class WorkbookError extends Error {}

function check(ok: unknown, message = "XLSX 文件损坏或格式不支持，请选择解压后的原始账单。"): asserts ok {
  if (!ok) throw new WorkbookError(message);
}

// Read the central directory so entries with trailing data descriptors also work.
function directory(bytes: Uint8Array): Map<string, Part> {
  check(bytes.length <= 8 * MiB, "XLSX 文件超过 8 MiB，请缩短导出时段。");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const u16 = (offset: number) => view.getUint16(offset, true);
  const u32 = (offset: number) => view.getUint32(offset, true);
  const end = bytes.length - 22;
  check(end > 0 && u32(0) === 0x04034b50 && u32(end) === 0x06054b50 && u32(end + 4) === 0);
  const count = u16(end + 10);
  const start = u32(end + 16);
  check(count <= 128 && count === u16(end + 8) && start + u32(end + 12) === end);
  const parts = new Map<string, Part>();
  let offset = start;
  let total = 0;
  for (let i = 0; i < count; i++) {
    check(u32(offset) === 0x02014b50);
    const method = u16(offset + 10);
    const crc = u32(offset + 16);
    const length = u32(offset + 20);
    const size = u32(offset + 24);
    const nameLength = u16(offset + 28);
    const local = u32(offset + 42);
    total += size;
    check(total <= 16 * MiB, "XLSX 展开后超过 16 MiB，请缩短导出时段。");
    check((u16(offset + 8) & 1) === 0 && (method === 0 || method === 8));
    check(u32(local) === 0x04034b50 && u16(local + 8) === method && u16(local + 26) === nameLength);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    check(name && !parts.has(name) && name === decoder.decode(bytes.subarray(local + 30, local + 30 + nameLength)));
    check(!/vbaProject\.bin$|^xl\/externalLinks\//i.test(name), "不支持含宏或外部引用的工作簿。");
    const data = local + 30 + nameLength + u16(local + 28);
    check(data + length <= start);
    parts.set(name, { packed: bytes.subarray(data, data + length), method, size, crc });
    offset += 46 + nameLength + u16(offset + 30) + u16(offset + 32);
  }
  check(offset === end);
  return parts;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

async function unpack({ packed, method, size, crc }: Part) {
  let content = packed;
  if (method === 8) {
    // Bound both input per transform and actual output, even with forged ZIP sizes.
    content = new Uint8Array(size);
    let position = 0;
    const input = new ReadableStream<Uint8Array<ArrayBuffer>>({
      pull(controller) {
        if (position >= packed.length) return controller.close();
        controller.enqueue(new Uint8Array(packed.subarray(position, position + 4096)));
        position += 4096;
      },
    });
    let written = 0;
    await input.pipeThrough(new DecompressionStream("deflate-raw")).pipeTo(new WritableStream({
      write(chunk) {
        check(written + chunk.length <= size, "XLSX 实际展开大小异常。");
        content.set(chunk, written);
        written += chunk.length;
      },
    }));
    check(written === size);
  }
  check(content.length === size);
  let sum = -1;
  for (const byte of content) sum = (sum >>> 8) ^ crcTable[(sum ^ byte) & 255];
  check((~sum >>> 0) === crc, "XLSX 校验失败，请重新导出账单。");
  return decoder.decode(content);
}

function tags(node: Element, tag: string) {
  return node.getElementsByTagNameNS("*", tag);
}

async function xml(part: Part | undefined, root: string) {
  check(part);
  const source = (await unpack(part)).replace(/^<\?xml\s[^?]*\?>/, "");
  check(!/<[!?]/.test(source), "不支持含 XML 声明指令或实体定义的账单。");
  // Reject browser-active namespaces (including obfuscated namespace URIs)
  // before the XML reaches the DOM. OOXML does not need HTML or SVG here.
  for (const [, uri] of source.matchAll(/\sxmlns(?::[^\s=]+)?\s*=\s*["']([^"']*)/g)) {
    check(!/&|^http:\/\/www\.w3\.org\/(1999\/xhtml|2000\/svg|1998\/Math\/MathML)/i.test(uri),
      "不支持含网页标记的工作簿。");
  }
  let markup = 0;
  for (let i = 0; i < source.length; i++) {
    if (source[i] === "<") check(++markup <= 900_000, "XLSX 工作表过大，请缩短导出时段。");
  }
  const element = new DOMParser().parseFromString(source, "application/xml").documentElement;
  check(element.localName === root && !tags(element, "parsererror").length);
  check(!tags(element, "f").length && !tags(element, "formula").length, "工作表含公式，请使用未经编辑的原始账单。");
  return element;
}

function richText(element: Element) {
  // Ignore phonetic annotations. Text is returned as data only.
  let result = "";
  for (const node of tags(element, "t")) {
    check(!node.childElementCount);
    if (node.parentElement?.localName !== "rPh") result += node.textContent ?? "";
    check(result.length <= 4096, "XLSX 单元格内容过长。");
  }
  return result;
}

function valueOf(cell: Element, strings: string[], isTime: boolean, epoch: number) {
  const type = cell.getAttribute("t") || "n";
  if (type === "inlineStr") return richText(cell);
  const values = tags(cell, "v");
  check(values.length <= 1 && !values[0]?.childElementCount);
  const value = values[0]?.textContent ?? "";
  if (type === "s") {
    check(/^\d+$/.test(value) && strings[Number(value)] !== undefined);
    return strings[Number(value)];
  }
  check(["n", "str", "d", "b"].includes(type), "XLSX 单元格类型异常，请使用原始账单。");
  if (isTime && type === "d") return value.replace("T", " ");
  if (isTime && type === "n" && /^\d{4,5}(?:\.\d+)?$/.test(value)) {
    // Excel stores wall time as a fraction of a day. Do not apply the host timezone.
    return new Date(epoch + Math.round(Number(value) * 86400) * 1000)
      .toISOString().slice(0, 19).replace("T", " ");
  }
  // In particular, never coerce long transaction identifiers through Number.
  return value;
}

async function readRows(bytes: Uint8Array) {
  const parts = directory(bytes);
  const sheets = [...parts.keys()].filter((name) => /^xl\/worksheets\/[^/]+\.xml$/.test(name));
  check(sheets.length === 1, "请选择只含一张工作表的微信个人对账 XLSX。");
  const workbook = await xml(parts.get("xl/workbook.xml"), "workbook");
  check(tags(workbook, "sheet").length === 1);
  const date1904 = tags(workbook, "workbookPr")[0]?.getAttribute("date1904");
  const epoch = date1904 === "1" || date1904 === "true" ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const shared = parts.get("xl/sharedStrings.xml");
  const strings: string[] = [];
  if (shared) {
    const table = await xml(shared, "sst");
    for (const item of tags(table, "si")) {
      check(item.parentElement === table && strings.length < 160_000);
      strings.push(richText(item));
    }
  }
  const sheet = await xml(parts.get(sheets[0]), "worksheet");
  const data = tags(sheet, "sheetData");
  check(data.length === 1);
  const rows: Row[] = [];
  let previous = 0;
  let count = 0;
  let characters = 0;
  let timeColumn = -1;
  for (const row of tags(sheet, "row")) {
    check(row.parentElement === data[0]);
    const line = Number(row.getAttribute("r") ?? previous + 1);
    check(Number.isInteger(line) && line > previous && line <= 20_000, "XLSX 行号异常或超过 2 万行。");
    previous = line;
    const cells: string[] = [];
    for (const cell of tags(row, "c")) {
      check(cell.parentElement === row);
      const ref = cell.getAttribute("r");
      if (ref) {
        const match = /^([A-Z]{1,3})(\d+)$/.exec(ref);
        check(match && Number(match[2]) === line);
        const index = [...match[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
        check(index >= cells.length && index < 64, "XLSX 列号异常或超过 64 列。");
        while (cells.length < index) cells.push("");
      }
      check(cells.length < 64 && ++count <= 160_000, "XLSX 单元格过多，请缩短导出时段。");
      const text = valueOf(cell, strings, cells.length === timeColumn, epoch);
      characters += text.length;
      check(text.length <= 4096 && characters <= 8 * MiB, "XLSX 单元格内容过长。");
      cells.push(text);
    }
    if (timeColumn < 0) timeColumn = cells.findIndex((s) => s.replace(/\s/g, "") === "交易时间");
    rows.push({ line, cells });
  }
  return rows;
}

export async function readXlsx(bytes: Uint8Array): Promise<Row[]> {
  try {
    return await readRows(bytes);
  } catch (error) {
    if (error instanceof WorkbookError) throw error;
    throw new WorkbookError("XLSX 解析失败，请更新 WebView2 并检查原始文件。");
  }
}
