const MAX_FIELD = 4096

function decodeCsv(bytes: Uint8Array) {
  const utf8Bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  // GB18030 covers the GBK exports. A BOM explicitly claims UTF-8, so a
  // damaged UTF-8 file must not be silently reinterpreted as another encoding.
  for (const encoding of utf8Bom ? ["UTF-8"] : ["UTF-8", "GB18030"]) {
    try {
      const text = new TextDecoder(encoding, { fatal: true }).decode(bytes)
      if (!text.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) break
      return { text, encoding }
    } catch {
      // Do not surface the decoder's exception or any file contents.
    }
  }
  throw new Error("CSV 为空、含异常字符或编码无效，请使用 UTF-8 或 GBK / GB18030 导出文件。")
}

export function readCsv(bytes: Uint8Array) {
  const { text, encoding } = decodeCsv(bytes)
  const rows: { line: number; cells: string[] }[] = []
  let line = 1
  let count = 0
  let i = 0

  while (i < text.length) {
    if (rows.length >= 50_000) throw new Error("CSV 超过 50,000 行，请缩短导出日期范围。")
    const row = { line, cells: [] as string[] }
    const tooLong = () => new Error("CSV 第 " + row.line + " 行单元格超过 4096 字符。")
    while (true) {
      if (row.cells.length >= 64 || ++count > 800_000) {
        throw new Error("CSV 超过 64 列或 800,000 个单元格，请检查导出格式和日期范围。")
      }
      const start = i
      while (text[i] === " " || text[i] === "\t") i++
      // Free-form export notes can contain literal quotes. Only a quote at
      // the beginning of a field opens a CSV string.
      let value: string
      if (text[i] === '"') {
        const content = ++i
        while (i < text.length) {
          if (text[i] === '"') {
            if (text[i + 1] !== '"') break
            i++
          } else if (text[i] === "\n" || (text[i] === "\r" && text[i + 1] !== "\n")) {
            line++
          }
          i++
        }
        if (i === text.length) throw new Error("CSV 第 " + row.line + " 行引号未闭合。")
        if (i - content > 2 * MAX_FIELD) throw tooLong() // Even if every quote is doubled.
        value = text.slice(content, i++).replace(/""/g, '"')
        while (text[i] === " " || text[i] === "\t") i++
        if (i < text.length && !",\r\n".includes(text[i])) {
          throw new Error("CSV 第 " + row.line + " 行引号后存在异常字符。")
        }
      } else {
        while (i < text.length && !",\r\n".includes(text[i])) i++
        value = text.slice(start, i)
      }
      if (value.length > MAX_FIELD) throw tooLong()
      row.cells.push(value)
      if (text[i] !== ",") break
      i++
    }
    rows.push(row)
    if (text[i] === "\r") i++
    if (text[i] === "\n") i++
    line++
  }
  return { encoding, rows }
}
