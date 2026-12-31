const time = /^(?:\d{2,}:)?[0-5]\d:[0-5]\d\.\d{3}[ \t]+-->[ \t]+(?:\d{2,}:)?[0-5]\d:[0-5]\d\.\d{3}(?:[ \t].*)?$/

// Accept only timed cue payloads. Ignore identifiers, metadata, comments, styles and regions.
export function subtitles(text: string) {
  const [header, ...blocks] = text.replace(/\r\n?/g, "\n").split(/\n{2,}/)
  if (!/^WEBVTT(?:[ \t]|\n|$)/.test(header)) return ""
  const cues: string[] = []
  for (const block of blocks) {
    const lines = block.split("\n")
    if (/^(?:NOTE|STYLE|REGION)(?:[ \t]|$)/.test(lines[0])) continue
    const start = time.test(lines[0]) ? 1 : lines[1] && time.test(lines[1]) ? 2 : 0
    if (!start) continue
    const cue = lines.slice(start).join(" ").replace(/<[^<>]*>/g, "")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim()
    if (cue) cues.push(cue)
  }
  return cues.join("\n")
}
